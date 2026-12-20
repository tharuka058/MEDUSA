import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api, useAuth } from "../auth/session";
import { QuickRecordForm } from "../incidents/QuickRecordForm";

type Case = { id: string; title: string; case_code: string; storage_mode: string };
type Incident = { id: string; title: string; incident_type: string; platform: string | null };
type Page<T> = { items: T[]; pagination: { next_cursor: string | null } };
type DashboardSummary = {
  cases: number; incidents: number; reviewed_findings: number; evidence_metadata: number;
  pending_relationships: number; observed_concerns: number; recovery_actions: number;
  privacy_actions: number; privacy_total: number; academy_completed: number; academy_total: number;
};

function message(error: unknown) {
  return error instanceof Error ? error.message : "Unable to complete the request.";
}

export function CaseDashboard() {
  const { user } = useAuth();
  const [cases, setCases] = useState<Case[]>([]);
  const [selected, setSelected] = useState<Case | null>(null);
  const [caseCursor, setCaseCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [summaryError, setSummaryError] = useState(false);
  const [caseLoadError, setCaseLoadError] = useState(false);
  const [caseReload, setCaseReload] = useState(0);
  const [saved, setSaved] = useState("");
  const [incidentReload, setIncidentReload] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    api<DashboardSummary>("/dashboard", { signal: request.signal })
      .then((result) => { if (!request.signal.aborted) { setSummary(result); setSummaryError(false); } })
      .catch(() => { if (!request.signal.aborted) { setSummaryError(true); setSummary(null); } });
    return () => request.abort();
  }, [revision]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setCaseLoadError(false);
    setNotice("");
    api<Page<Case>>("/cases", { signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      setCases(result.items);
      setCaseCursor(result.pagination.next_cursor);
      setSelected(result.items[0] ?? null);
    }).catch((error) => {
      if (!controller.signal.aborted) {
        setCaseLoadError(true);
        setNotice(message(error));
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [caseReload]);

  async function createCase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const title = String(new FormData(form).get("title")).trim();
    setSaved("");
    if (!title) {
      setNotice("Enter a short title for your case.");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      const item = await api<Case>("/cases", { method: "POST", body: JSON.stringify({ title }) });
      setCases((previous) => [item, ...previous]);
      setSelected(item);
      setSaved("Case saved. You can add what happened when you are ready.");
      setRevision((current) => current + 1);
      form.reset();
    } catch (error) {
      setNotice(message(error));
    } finally {
      setBusy(false);
    }
  }

  async function loadMoreCases() {
    setBusy(true);
    try {
      const result = await api<Page<Case>>(`/cases?cursor=${caseCursor}`);
      setCases((previous) => [...previous, ...result.items.filter((item) => !previous.some((row) => row.id === item.id))]);
      setCaseCursor(result.pagination.next_cursor);
    } catch (error) {
      setNotice(message(error));
    } finally {
      setBusy(false);
    }
  }

  const totals = <section className="panel phase-panel" aria-label="Account activity">
      <h2>Your progress</h2>
      {summaryError ? <p role="alert">Your totals could not be loaded. Your cases are still saved. Try refreshing the page later.</p> : !summary ? <p role="status">Loading your progress…</p> :
        <dl className="dashboard-totals">{[
          ["Recorded cases", summary.cases], ["Recorded incidents", summary.incidents],
          ["Reviewed findings", summary.reviewed_findings], ["Evidence details saved to your account", summary.evidence_metadata],
          ["Suggested links to review", summary.pending_relationships], ["Recorded concerns", summary.observed_concerns],
          ["Recovery actions completed", summary.recovery_actions], ["Privacy checklist", `${summary.privacy_actions} of ${summary.privacy_total}`],
          ["Lessons completed", `${summary.academy_completed} of ${summary.academy_total}`],
        ].map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>}
    </section>;

  return <div className="page">
    <header className="phase-heading"><span className="page-eyebrow">Your dashboard</span><h1>Welcome, <span data-user-content>{user?.display_alias}</span></h1>
      <p>Take things one step at a time. You can stop and come back whenever you need.</p></header>
    <QuickRecordForm cases={cases} loading={loading} caseLoadError={caseLoadError} disabled={busy}
      onBusyChange={setBusy} onSaved={(item) => {
        setCases((previous) => [item.case, ...previous.filter((entry) => entry.id !== item.case.id)]);
        setSelected(item.case);
        setIncidentReload((current) => current + 1);
        setRevision((current) => current + 1);
      }} />
    <nav className="next-steps" aria-label="What would you like to do?">
      <h2>What would you like to do?</h2>
      <ul>
        <li><Link to="/app/detection"><strong>Check a message</strong><span>See if a message shows signs of harassment.</span></Link></li>
        <li><Link to="/app/vault"><strong>Save evidence</strong><span>Keep screenshots and files locked on this device.</span></Link></li>
        <li><Link to="/app/module/account-monitor"><strong>Make my accounts safer</strong><span>Go through a short privacy checklist.</span></Link></li>
        <li><Link to="/app/recovery"><strong>Get support</strong><span>Find help and plan your next steps.</span></Link></li>
      </ul>
    </nav>
    <div className="phase-workspace">
      <section className="panel phase-panel" id="cases">
        <h2>Your cases</h2>
        <p>A case keeps information about one situation together. Use a short title and leave out identifying details if you prefer.</p>
        <details className="case-create-details"><summary>Create a case separately</summary>
        <form className="phase-form" onSubmit={createCase}>
          <label>Case title<input name="title" required maxLength={160} placeholder="For example: Messages from a stranger" /></label>
          <button className={cases.length || selected ? "soft-button" : "button"} disabled={busy || loading || caseLoadError}>{busy ? "Saving…" : "Create case"}</button>
        </form>
        </details>
        {loading && <p role="status">Loading cases…</p>}
        {notice && <p className="phase-error" role="alert">{notice}</p>}
        {caseLoadError && <button className="soft-button" onClick={() => setCaseReload((current) => current + 1)}>Try again</button>}
        {saved && <p role="status">{saved}</p>}
        {!loading && cases.length === 0 && !notice && <p className="empty-state">Your saved situations will appear here after you record what happened.</p>}
        <ul className="phase-list">{cases.map((item) => <li key={item.id}>
          <button className="soft-button" aria-pressed={selected?.id === item.id} onClick={() => setSelected(item)}><span data-user-content>{item.title}</span></button>
        </li>)}</ul>
        {caseCursor && <button className="soft-button" disabled={busy} onClick={() => void loadMoreCases()}>Load more cases</button>}
      </section>
      {selected ? <IncidentPanel key={`${selected.id}:${incidentReload}`} item={selected} onChanged={() => setRevision((current) => current + 1)} />
        : !loading && cases.length > 0 && <section className="panel phase-panel"><h2>Choose a case</h2><p>Select a case on the left to add what happened.</p></section>}
    </div>
    {totals}
  </div>;
}

function IncidentPanel({ item, onChanged }: { item: Case; onChanged: () => void }) {
  const path = `/cases/${item.id}/incidents`;
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    api<Page<Incident>>(path, { signal: controller.signal }).then((result) => {
      setIncidents(result.items);
      setCursor(result.pagination.next_cursor);
    }).catch((error) => {
      if (!controller.signal.aborted) setNotice(message(error));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [path]);

  async function addIncident(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const payload = {
      title: String(data.get("title")).trim(),
      incident_type: data.get("type"),
      platform: String(data.get("platform")).trim() || null,
      occurred_at: data.get("occurred_at") ? new Date(String(data.get("occurred_at"))).toISOString() : null,
    };
    setBusy(true);
    setNotice("");
    try {
      const incident = await api<Incident>(path, { method: "POST", body: JSON.stringify(payload) });
      setIncidents((previous) => [incident, ...previous]);
      onChanged();
      form.reset();
    } catch (error) {
      setNotice(message(error));
    } finally {
      setBusy(false);
    }
  }

  async function loadMore() {
    setBusy(true);
    try {
      const result = await api<Page<Incident>>(`${path}?cursor=${cursor}`);
      setIncidents((previous) => [...previous, ...result.items.filter((item) => !previous.some((row) => row.id === item.id))]);
      setCursor(result.pagination.next_cursor);
    } catch (error) {
      setNotice(message(error));
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel phase-panel">
    <span className="page-eyebrow">Selected case</span>
    <h2 data-user-content>{item.title}</h2>
    <p>Add each thing that happened as its own incident. Short titles are fine. Leave the date blank if you are unsure.</p>
    <form className="phase-form" onSubmit={addIncident}>
      <label>Incident title<input name="title" required maxLength={180} /></label>
      <label>Incident type<select name="type">
        <option value="harassment">Harassment</option><option value="impersonation">Impersonation</option>
        <option value="threat">Threat</option><option value="blackmail">Blackmail</option><option value="coercion">Coercion</option>
        <option value="doxxing">Doxxing</option><option value="unwanted_contact">Unwanted contact</option><option value="other">Other</option>
      </select></label>
      <label>Platform (optional)<input name="platform" maxLength={64} /></label>
      <label>Date and time (optional)<input name="occurred_at" type="datetime-local" /></label>
      <button className="button" disabled={busy || loading}>{busy ? "Saving…" : "Add incident"}</button>
    </form>
    <h3>Saved incidents</h3>
    <div className="vault-row">
      <Link className="soft-button" to={`/app/attack-chain?case=${item.id}`}>See connections</Link>
      <Link className="soft-button" to={`/app/reports?case=${item.id}`}>Make a report for this case</Link>
    </div>
    {notice && <p role="alert" className="phase-error">{notice}</p>}
    {loading ? <p role="status">Loading incidents…</p> : !incidents.length && !notice && <p className="empty-state">No incidents yet. Use the form above to add the first one.</p>}
    <ul className="phase-list">{incidents.map((incident) => <li key={incident.id}>
      <strong data-user-content>{incident.title}</strong><small>{incident.incident_type.replace(/_/g, " ")}{incident.platform && ` · ${incident.platform}`}</small>
    </li>)}</ul>
    {cursor && <button className="soft-button" disabled={busy} onClick={() => void loadMore()}>Load more incidents</button>}
  </section>;
}
