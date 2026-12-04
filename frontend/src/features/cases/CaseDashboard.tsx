import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api, useAuth } from "../auth/session";

type Case = { id: string; title: string; case_code: string };
type Incident = { id: string; title: string; incident_type: string; platform: string | null };
type Page<T> = { items: T[]; pagination: { next_cursor: string | null } };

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
          <button className="soft-button" aria-pressed={selected?.id === item.id} onClick={() => setSelected(item)}>{item.title}</button>
        </li>)}</ul>
        {caseCursor && <button className="soft-button" disabled={busy} onClick={() => void loadMoreCases()}>Load more cases</button>}
      </section>
      {selected && <IncidentPanel key={selected.id} item={selected} />}
    </div>
    <p className="phase-demo-note">AI Detection, Attack Chain, Evidence Vault, Recovery Centre, and the other protection modules are demonstrations.</p>
  </div>;
}

function IncidentPanel({ item }: { item: Case }) {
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
    <h2>{item.title}</h2>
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
      <strong>{incident.title}</strong><small>{incident.incident_type.replace(/_/g, " ")}{incident.platform && ` · ${incident.platform}`}</small>
    </li>)}</ul>
    {cursor && <button className="soft-button" disabled={busy} onClick={() => void loadMore()}>Load more incidents</button>}
  </section>;
}
