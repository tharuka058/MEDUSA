import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api } from "../auth/session";
import { getChoices, type CaseChoice } from "../vault/evidence";

type ReviewStatus = "open" | "reviewed" | "included_in_report";
type LogItem = {
  id: string; case_id: string; case_title: string; case_code: string; title: string; incident_type: string;
  platform: string | null; occurred_at: string | null; timeline_at: string; created_at: string; dated: boolean;
  review_status: ReviewStatus; linked_evidence: number; relationships: { confirmed: number; suggested: number };
};
type LogPage = { items: LogItem[]; incident_types: string[]; pagination: { next_cursor: string | null } };
type Filters = { caseId: string; category: string; review: string; from: string; to: string; order: "newest" | "oldest" };

const EMPTY: Filters = { caseId: "", category: "", review: "", from: "", to: "", order: "newest" };
const REVIEW_LABELS: Record<ReviewStatus, string> = {
  open: "Open", reviewed: "Reviewed", included_in_report: "Included in a report",
};

function label(value: string) {
  return value.replace(/[_-]+/g, " ").replace(/^./, (first) => first.toUpperCase());
}

/** Local calendar dates are converted to an inclusive UTC instant range. */
export function logQuery(filters: Filters, cursor?: string | null) {
  const query = new URLSearchParams({ order: filters.order, limit: "25" });
  if (filters.caseId) query.set("case_id", filters.caseId);
  if (filters.category) query.set("incident_type", filters.category);
  if (filters.review) query.set("review_status", filters.review);
  if (filters.from) query.set("occurred_from", new Date(`${filters.from}T00:00:00`).toISOString());
  if (filters.to) query.set("occurred_to", new Date(`${filters.to}T23:59:59.999`).toISOString());
  if (cursor) query.set("cursor", cursor);
  return `/incidents?${query}`;
}

export function IncidentLog() {
  const [cases, setCases] = useState<CaseChoice[]>([]);
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [items, setItems] = useState<LogItem[]>([]);
  const [types, setTypes] = useState<string[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const invalidRange = Boolean(filters.from && filters.to && filters.from > filters.to);

  useEffect(() => {
    const controller = new AbortController();
    getChoices<CaseChoice>("/cases", controller.signal).then((rows) => {
      if (!controller.signal.aborted) setCases(rows);
    }).catch(() => { if (!controller.signal.aborted) setError("Cases could not be loaded."); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (invalidRange) { setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api<LogPage>(logQuery(filters), { signal: controller.signal }).then((page) => {
      if (controller.signal.aborted) return;
      setItems(page.items);
      setTypes(page.incident_types);
      setCursor(page.pagination.next_cursor);
    }).catch(() => {
      if (!controller.signal.aborted) { setItems([]); setCursor(null); setError("The incident log could not be loaded."); }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [filters, invalidRange]);

  function update<K extends keyof Filters>(key: K, value: Filters[K]) {
    setNotice("");
    setFilters((current) => ({ ...current, [key]: value }));
  }

  async function loadMore() {
    setBusy(true);
    try {
      const page = await api<LogPage>(logQuery(filters, cursor));
      setItems((current) => [...current, ...page.items.filter((row) => !current.some((item) => item.id === row.id))]);
      setCursor(page.pagination.next_cursor);
    } catch {
      setError("More incidents could not be loaded.");
    } finally {
      setBusy(false);
    }
  }

  async function setReview(item: LogItem, review_status: ReviewStatus) {
    setBusy(true);
    setNotice("");
    try {
      await api(`/cases/${item.case_id}/incidents/${item.id}`, { method: "PATCH", body: JSON.stringify({ review_status }) });
      setItems((current) => filters.review && filters.review !== review_status
        ? current.filter((row) => row.id !== item.id)
        : current.map((row) => row.id === item.id ? { ...row, review_status } : row));
      setNotice("Review state saved.");
    } catch {
      setError("The review state could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  const filtered = Object.entries(filters).some(([key, value]) => key !== "order" && value);

  return <div className="page">
    <header className="phase-heading">
      <span className="page-eyebrow">Protection suite</span>
      <h1>Incident Log</h1>
      <p>A private timeline of the incidents you recorded across your cases. Only your account can see it.</p>
    </header>
    <section className="panel phase-panel incident-log-filters" aria-label="Incident log filters">
      <h2>Filter incidents</h2>
      <div className="incident-log-filter-grid">
        <label>Case<select value={filters.caseId} onChange={(event) => update("caseId", event.target.value)}>
          <option value="">All cases</option>
          {cases.map((row) => <option key={row.id} value={row.id} data-user-content>{row.title}</option>)}
        </select></label>
        <label>Category<select value={filters.category} onChange={(event) => update("category", event.target.value)}>
          <option value="">All categories</option>
          {(filters.category && !types.includes(filters.category) ? [filters.category, ...types] : types)
            .map((value) => <option key={value} value={value}>{label(value)}</option>)}
        </select></label>
        <label>Review state<select value={filters.review} onChange={(event) => update("review", event.target.value)}>
          <option value="">All review states</option>
          {(Object.keys(REVIEW_LABELS) as ReviewStatus[]).map((value) => <option key={value} value={value}>{REVIEW_LABELS[value]}</option>)}
        </select></label>
        <label>From date<input type="date" value={filters.from} onChange={(event) => update("from", event.target.value)} /></label>
        <label>To date<input type="date" value={filters.to} onChange={(event) => update("to", event.target.value)} /></label>
        <label>Order<select value={filters.order} onChange={(event) => update("order", event.target.value as Filters["order"])}>
          <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
        </select></label>
      </div>
      {filtered && <button className="soft-button" onClick={() => setFilters(EMPTY)}>Clear filters</button>}
      {invalidRange && <p className="phase-error" role="alert">The start date must be on or before the end date.</p>}
      <p className="incident-log-hint">Incidents without a recorded date are placed by the time they were saved.</p>
    </section>
    {error && <p className="phase-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <section className="panel phase-panel" aria-label="Incident timeline" aria-busy={loading}>
      <h2>Timeline</h2>
      {loading ? <p role="status">Loading incidents…</p> : !items.length && !error && !invalidRange &&
        <p>{filtered ? "No incidents match these filters." : "No incidents recorded yet."}</p>}
      {!loading && !items.length && !filtered && !error && <Link className="soft-button" to="/app">Record an incident from your dashboard</Link>}
      <ol className="incident-log-list">{items.map((item) => <li key={item.id} className="incident-log-item">
        <div className="incident-log-time">
          <time dateTime={item.timeline_at}>{new Date(item.timeline_at).toLocaleString()}</time>
          {!item.dated && <small>Date not recorded · placed by saved time</small>}
        </div>
        <div className="incident-log-body">
          <h3 data-user-content>{item.title}</h3>
          <p className="incident-log-meta">
            <span className="incident-log-tag">{label(item.incident_type)}</span>
            {item.platform && <span data-user-content>{item.platform}</span>}
            <span><span>Case</span>: <span data-user-content>{item.case_title}</span></span>
          </p>
          <dl className="incident-log-counts">
            <div><dt>Synced evidence references</dt><dd>{item.linked_evidence}</dd></div>
            <div><dt>Confirmed relationships</dt><dd>{item.relationships.confirmed}</dd></div>
            <div><dt>Suggested relationships</dt><dd>{item.relationships.suggested}</dd></div>
          </dl>
          <div className="vault-row">
            <label className="incident-log-review">Review state<select value={item.review_status} disabled={busy}
              onChange={(event) => void setReview(item, event.target.value as ReviewStatus)}>
              {(Object.keys(REVIEW_LABELS) as ReviewStatus[]).map((value) => <option key={value} value={value}>{REVIEW_LABELS[value]}</option>)}
            </select></label>
            <Link className="soft-button" to={`/app/attack-chain?case=${item.case_id}&incident=${item.id}`}>Open in Attack Chain</Link>
            <Link className="soft-button" to={`/app/vault?incident=${item.id}`}>Open linked vault evidence</Link>
          </div>
        </div>
      </li>)}</ol>
      {cursor && <button className="soft-button" disabled={busy} onClick={() => void loadMore()}>Load more incidents</button>}
      <p className="incident-log-hint">Vault evidence stays encrypted on this device. Unlock the vault to see items you linked to an incident.</p>
    </section>
  </div>;
}
