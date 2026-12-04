import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api, useAuth } from "../auth/session";

type Case = { id: string; title: string; case_code: string };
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

  useEffect(() => {
    const request = new AbortController();
    api<DashboardSummary>("/dashboard", { signal: request.signal })
      .then((result) => { if (!request.signal.aborted) { setSummary(result); setSummaryError(false); } })
      .catch(() => { if (!request.signal.aborted) { setSummaryError(true); setSummary(null); } });
    return () => request.abort();
  }, [revision]);

  useEffect(() => {
    const controller = new AbortController();
    api<Page<Case>>("/cases", { signal: controller.signal }).then((result) => {
      setCases(result.items);
      setCaseCursor(result.pagination.next_cursor);
      setSelected(result.items[0] ?? null);
    }).catch((error) => {
      if (!controller.signal.aborted) setNotice(message(error));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, []);

  async function createCase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const title = String(new FormData(form).get("title")).trim();
    setBusy(true);
    setNotice("");
    try {
      const item = await api<Case>("/cases", { method: "POST", body: JSON.stringify({ title }) });
      setCases((previous) => [item, ...previous]);
      setSelected(item);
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

  return <div className="page">
    <header className="phase-heading"><span className="page-eyebrow">Your dashboard</span><h1>Welcome, {user?.display_alias}</h1></header>
    <section className="panel phase-panel" aria-label="Account activity">
      <h2>Your activity and progress</h2>
      {summaryError ? <p role="alert">Account totals could not be loaded.</p> : !summary ? <p role="status">Loading account totals…</p> :
        <dl className="dashboard-totals">{[
          ["Recorded cases", summary.cases], ["Recorded incidents", summary.incidents],
          ["Reviewed findings", summary.reviewed_findings], ["Synced evidence references", summary.evidence_metadata],
          ["Pending relationship reviews", summary.pending_relationships], ["Recorded concerns", summary.observed_concerns],
          ["Recovery actions completed", summary.recovery_actions], ["Privacy audit", `${summary.privacy_actions} of ${summary.privacy_total}`],
          ["Academy lessons completed", `${summary.academy_completed} of ${summary.academy_total}`],
        ].map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>}
      <div className="vault-row"><Link to="/app/module/account-monitor">Open privacy audit</Link>
        <Link to="/app/module/learning-hub">Open Cyber Safety Academy</Link>
        <Link to="/app/module/exposure-response">Open Exposure Response</Link></div>
    </section>
    <div className="phase-workspace">
      <section className="panel phase-panel">
        <h2>Your cases</h2>
        <p>Case and incident details are saved to your account.</p>
        <form className="phase-form" onSubmit={createCase}>
          <label>Case title<input name="title" required maxLength={160} /></label>
          <button className="button" disabled={busy || loading}>Create case</button>
        </form>
        {loading && <p role="status">Loading cases…</p>}
        {notice && <p className="phase-error" role="alert">{notice}</p>}
        {!loading && cases.length === 0 && !notice && <p>Start by creating a case.</p>}
        <ul className="phase-list">{cases.map((item) => <li key={item.id}>
          <button className="soft-button" aria-pressed={selected?.id === item.id} onClick={() => setSelected(item)}><span data-user-content>{item.title}</span></button>
        </li>)}</ul>
        {caseCursor && <button className="soft-button" disabled={busy} onClick={() => void loadMoreCases()}>Load more cases</button>}
      </section>
      {selected && <IncidentPanel key={selected.id} item={selected} onChanged={() => setRevision((current) => current + 1)} />}
    </div>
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
    <span className="page-eyebrow">{item.case_code}</span>
    <h2 data-user-content>{item.title}</h2>
    <form className="phase-form" onSubmit={addIncident}>
      <label>Incident title<input name="title" required maxLength={180} /></label>
      <label>Incident type<select name="type">
        <option value="harassment">Harassment</option><option value="impersonation">Impersonation</option>
        <option value="threat">Threat</option><option value="blackmail">Blackmail</option><option value="coercion">Coercion</option>
        <option value="doxxing">Doxxing</option><option value="unwanted_contact">Unwanted contact</option><option value="other">Other</option>
      </select></label>
      <label>Platform (optional)<input name="platform" maxLength={64} /></label>
      <label>Date and time (optional)<input name="occurred_at" type="datetime-local" /></label>
      <button className="button" disabled={busy || loading}>Add incident</button>
    </form>
    <h3>Saved incidents</h3>
    <Link className="soft-button" to={`/app/attack-chain?case=${item.id}`}>Open case graph</Link>
    <Link className="soft-button" to={`/app/reports?case=${item.id}`}>Prepare a report</Link>
    {notice && <p role="alert" className="phase-error">{notice}</p>}
    {loading ? <p role="status">Loading incidents…</p> : !incidents.length && !notice && <p>No incidents recorded.</p>}
    <ul className="phase-list">{incidents.map((incident) => <li key={incident.id}>
      <strong data-user-content>{incident.title}</strong><small>{incident.incident_type.replace(/_/g, " ")}{incident.platform && ` · ${incident.platform}`}</small>
    </li>)}</ul>
    {cursor && <button className="soft-button" disabled={busy} onClick={() => void loadMore()}>Load more incidents</button>}
  </section>;
}
