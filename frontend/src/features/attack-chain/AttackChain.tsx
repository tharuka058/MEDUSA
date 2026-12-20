import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { api } from "../auth/session";
import { getChoices, type CaseChoice } from "../vault/evidence";
import { TimelineGraph, words, type Incident, type Entity, type Relationship } from "./Graph";
import { useConfirm } from "../shared/ConfirmDialog";

type Concern = {
  id: string; title: string; description: string; incident_ids: string[]; analysis_ids: string[]; evidence_ids: string[];
  suggestion: string; limitations: string; review_status: string; alert_status: string; correction?: string;
};
type GraphData = {
  incidents: Incident[]; entities: Entity[]; relationships: Relationship[]; concerns: Concern[];
  evidence: { id: string; evidence_code: string; modality: string }[];
  analysis: { ran_at?: string; added_relationships?: number; rule_version?: string; limited?: boolean };
};

function json(data: unknown, method = "POST"): RequestInit {
  return { method, body: JSON.stringify(data) };
}

export function AttackChainWorkspace() {
  const [confirmDialog, ask] = useConfirm();
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const [cases, setCases] = useState<CaseChoice[]>([]);
  const [caseId, setCaseId] = useState("");
  const [graph, setGraph] = useState<GraphData | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<{ type: "incident" | "edge"; id: string } | null>(null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [from, setFrom] = useState("");
  const [through, setThrough] = useState("");
  const [state, setState] = useState("");
  const [showEntities, setShowEntities] = useState(true);
  const [display, setDisplay] = useState<"graph" | "timeline">(() =>
    window.matchMedia("(max-width: 640px)").matches ? "timeline" : "graph");
  const operations = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getChoices<CaseChoice>("/cases", controller.signal).then((rows) => {
      if (!controller.signal.aborted) {
        setCases(rows);
        const preferred = params.get("case");
        if (!rows.length) setLoading(false);
        setCaseId((current) => rows.find((row) => row.id === preferred)?.id ??
          rows.find((row) => row.id === current)?.id ?? rows[0]?.id ?? "");
      }
    }).catch(() => { if (!controller.signal.aborted) { setError("Cases could not be loaded."); setLoading(false); } });
    return () => controller.abort();
  }, [params]);

  const base = `/cases/${caseId}`;
  useEffect(() => {
    const controller = new AbortController();
    operations.current = controller;
    setGraph(null);
    setSelected(null);
    setBusy(false);
    if (caseId) {
      setLoading(true);
      api<GraphData>(`${base}/graph`, { signal: controller.signal }).then((data) => {
        if (controller.signal.aborted) return;
        setGraph(data);
        const focus = params.get("incident");
        if (focus && params.get("case") === caseId && data.incidents.some((row) => row.id === focus)) {
          setSelected({ type: "incident", id: focus });
        }
      }).catch((failure) => { if (!controller.signal.aborted) setError(failure.message); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }
    return () => controller.abort();
  }, [base, caseId]);

  useEffect(() => {
    if (graph && hash === "#safety-alerts") document.getElementById("safety-alerts")?.scrollIntoView();
  }, [hash, graph]);

  async function act(path: string, init: RequestInit, success: string, cleanup?: () => void) {
    const signal = operations.current?.signal;
    if (!signal || signal.aborted) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(path, { ...init, signal });
      const next = await api<GraphData>(`${base}/graph`, { signal });
      if (signal.aborted) return;
      setGraph(next);
      setNotice(success);
      cleanup?.();
    } catch (failure) {
      if (!signal.aborted) setError(failure instanceof Error ? failure.message : "The action could not be completed.");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  const ordered = useMemo(() => [...(graph?.incidents ?? [])].sort((a, b) =>
    (a.occurred_at ?? "9999").localeCompare(b.occurred_at ?? "9999") || a.id.localeCompare(b.id)), [graph]);
  const matching = ordered.filter((item) => {
    const date = item.occurred_at?.slice(0, 10) ?? "";
    const query = search.trim().toLowerCase();
    return (!category || item.incident_type === category || item.reviewed_findings.some((finding) => finding.category === category)) &&
      (!from || date && date >= from) && (!through || date && date <= through) &&
      [item.title, item.platform ?? "", words(item.incident_type)].some((value) => value.toLowerCase().includes(query));
  });
  const ids = new Set(matching.map((row) => row.id));
  const edges = (graph?.relationships ?? []).filter((edge) => ids.has(edge.source_incident_id) && ids.has(edge.target_incident_id) &&
    (!state || state === edge.confirmation_state));
  const incident = selected?.type === "incident" ? ordered.find((row) => row.id === selected.id) : null;
  const edge = selected?.type === "edge" ? graph?.relationships.find((row) => row.id === selected.id) : null;
  const title = (id: string) => ordered.find((row) => row.id === id)?.title ?? "Unavailable incident";
  const evidenceLabel = (id: string) => graph?.evidence.find((row) => row.id === id)?.evidence_code ?? "Unavailable metadata";
  const categoryOptions = [...new Set(ordered.flatMap((row) => [row.incident_type, ...row.reviewed_findings.map((item) => item.category)]))].sort();

  function formData(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    return { form: event.currentTarget, data: Object.fromEntries(new FormData(event.currentTarget)) };
  }

  return <div className="page attack-workspace">
    {confirmDialog}
    <header className="phase-heading"><span className="page-eyebrow">Your case</span><h1>Connect incidents</h1>
      <p>See how the incidents you recorded may be linked. A suggested link is only a possibility. It does not prove who sent something.</p>
    </header>
    <div className="vault-row"><label>Graph case<select value={caseId} disabled={busy}
      onChange={(event) => { setCaseId(event.target.value); setNotice(""); setError(""); }}>
      <option value="">Select a case</option>{cases.map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}</select></label>
      <button className="button" disabled={!caseId || !graph || busy} onClick={() => void act(`${base}/attack-chain`, { method: "POST" }, "Case analysis updated.")}>
        Run attack-chain analysis
      </button>
    </div>
    {(loading || busy) && <p role="status">{busy ? "Updating case…" : "Loading case graph…"}</p>}
    {notice && <p role="status">{notice}</p>}{error && <p role="alert" className="phase-error">{error}</p>}
    {!loading && !caseId && <p><Link to="/app">Create a case and add incidents to get started.</Link></p>}
    {graph && <>
      <p>{graph.analysis.ran_at ? `Last run: ${new Date(graph.analysis.ran_at).toLocaleString()}. Added ${graph.analysis.added_relationships} suggestions.` :
        "Run analysis to generate relationship and safety suggestions."}</p>
      {graph.analysis.limited && <p>Some new suggestions were omitted because this case reached the graph limit.</p>}
      <section className="panel phase-panel chain-filters" aria-label="Graph filters">
        <div className="vault-row">
          <label>Search incidents<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
          <label>Category<select value={category} onChange={(event) => setCategory(event.target.value)}><option value="">All categories</option>
            {categoryOptions.map((value) => <option key={value} value={value}>{words(value)}</option>)}</select></label>
          <label>From date<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
          <label>Through date<input type="date" value={through} onChange={(event) => setThrough(event.target.value)} /></label>
          <label>Review status<select value={state} onChange={(event) => setState(event.target.value)}>
            <option value="">All states</option><option value="suggested">Suggested</option>
            <option value="confirmed">Confirmed</option><option value="rejected">Rejected</option></select></label>
          <label><input type="checkbox" checked={showEntities} onChange={(event) => setShowEntities(event.target.checked)} /> Show identifier observations</label>
        </div>
        <div className="vault-row">
          <button className="soft-button" aria-pressed={display === "graph"} onClick={() => setDisplay("graph")}>Graph view</button>
          <button className="soft-button" aria-pressed={display === "timeline"} onClick={() => setDisplay("timeline")}>Timeline view</button>
        </div>
        <p>Large nodes are incidents. Small nodes are reported identifier observations. Dashed edges are suggestions, solid edges are confirmed, and dotted relationship edges are rejected.</p>
        {!matching.length && <p>{ordered.length ? "No incidents match these filters." : "This case does not have any incidents yet."}</p>}
        {display === "graph" && !!matching.length && <TimelineGraph incidents={matching} relationships={edges}
          entities={showEntities ? graph.entities : []} selectIncident={(id) => setSelected({ type: "incident", id })}
          selectRelationship={(id) => setSelected({ type: "edge", id })} />}
        {display === "timeline" && <ol aria-label="Incident timeline">{matching.map((item) => <li key={item.id}>
          <button className="soft-button" onClick={() => setSelected({ type: "incident", id: item.id })}>{item.title}</button>
          <small> {item.occurred_at ? new Date(item.occurred_at).toLocaleString() : "Time unknown"} · {words(item.incident_type)}</small>
        </li>)}</ol>}
      </section>
      <div className="phase-workspace">
        <section className="panel phase-panel" aria-label="Relationships">
          <h2>Relationships</h2>
          {!edges.length && <p>No relationships match the current filters.</p>}
          <ul className="phase-list">{edges.map((item) => <li key={item.id}>
            <button className="soft-button" onClick={() => setSelected({ type: "edge", id: item.id })}>
              {title(item.source_incident_id)} ↔ {title(item.target_incident_id)}
            </button>
            <small>{words(item.relationship_type)} · {words(item.provenance_source)} · {item.confirmation_state}</small>
          </li>)}</ul>
          {ordered.length >= 2 && <form className="phase-form" onSubmit={(event) => {
            const { form, data } = formData(event);
            void act(`${base}/relationships`, json(data), "Manual relationship saved.", () => form.reset());
          }}>
            <h3>Connect incidents manually</h3>
            <label>First incident<select name="source_incident_id" required><option value="">Select</option>{ordered.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
            <label>Second incident<select name="target_incident_id" required><option value="">Select</option>{ordered.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
            <label>Relationship description<textarea name="explanation" required maxLength={1000} /></label>
            <button className="button" disabled={busy}>Connect incidents</button>
          </form>}
        </section>
        <section className="panel phase-panel" aria-label="Graph details">
          <h2>Graph details</h2>
          {!incident && !edge && <p>Select an incident or relationship for supporting records and review options.</p>}
          {incident && <div key={incident.id}>
            <h3>{incident.title}</h3>
            <p>{words(incident.incident_type)} · {incident.platform || "Channel unknown"}</p>
            <p>Evidence metadata: {incident.evidence_ids.map(evidenceLabel).join(", ") || "None linked"}</p>
            <p>Reviewed findings: {incident.reviewed_findings.map((item) => words(item.category)).join(", ") || "None linked"}</p>
            <ul className="phase-list">{graph.entities.filter((item) => item.incident_id === incident.id).map((item) => <li key={item.id}>
              {item.display_label}{item.platform && ` · ${item.platform}`} <button className="soft-button" disabled={busy} onClick={() => ask({ title: "Remove this identifier?",
                description: "The name, handle or number will be removed from this incident. The incident itself stays.", confirmLabel: "Remove identifier",
                onConfirm: () => void act(`${base}/entities/${item.id}`, { method: "DELETE" }, "Identifier observation removed.") })}>Remove identifier</button>
            </li>)}</ul>
            <form className="phase-form" onSubmit={(event) => {
              const { form, data } = formData(event);
              void act(`${base}/entities`, json({ ...data, platform: data.platform || null, incident_id: incident.id }),
                "Identifier observation saved.", () => form.reset());
            }}>
              <h3>Add a user-supplied identifier</h3>
              <label>Identifier type<select name="entity_type"><option value="handle">Handle</option><option value="account_id">Account ID</option>
                <option value="phone">Phone</option><option value="email">Email</option><option value="url">URL</option></select></label>
              <label>Reported identifier<input name="identifier" required maxLength={512} autoComplete="off" /></label>
              <label>Identifier platform<input name="platform" maxLength={64} placeholder={incident.platform ?? "For handle or account ID"} /></label>
              <button className="button" disabled={busy}>Save identifier</button>
            </form>
          </div>}
          {edge && <div key={edge.id}>
            <h3>{title(edge.source_incident_id)} ↔ {title(edge.target_incident_id)}</h3>
            <p>{words(edge.provenance_source)} · {edge.confirmation_state}{edge.rule_version ? ` · ${edge.rule_version}` : ""}</p>
            <p>{edge.limitations}</p>
            {edge.stale_support && <p>Some original supporting records are unavailable. Review this relationship again if needed.</p>}
            <p>Supporting records: {(edge.supporting_records.rule_cues ?? []).map(words).join(", ") || "User review"}.
              {edge.supporting_records.entity_ids?.length ? ` Identifier observations: ${edge.supporting_records.entity_ids.map((id) => {
                const observation = graph.entities.find((item) => item.id === id);
                return observation ? `${observation.display_label} (${title(observation.incident_id ?? "")})` : "Unavailable";
              }).join(", ")}.` : ""}
              {edge.supporting_records.evidence_ids?.length ? ` Evidence: ${edge.supporting_records.evidence_ids.map(evidenceLabel).join(", ")}.` : ""}
              {edge.supporting_records.analysis_ids?.length ? ` Reviewed analyses: ${edge.supporting_records.analysis_ids.map((id) =>
                id.slice(0, 8)).join(", ")}.` : ""}</p>
            <form className="phase-form" onSubmit={(event) => {
              const { data } = formData(event);
              void act(`${base}/relationships/${edge.id}`, json(data, "PATCH"), "Description saved.");
            }}><label>Edit relationship description<textarea name="explanation" defaultValue={edge.explanation} required maxLength={1000} /></label>
              <button className="soft-button" disabled={busy}>Save description</button></form>
            <div className="vault-row">
              <button className="button" disabled={busy} onClick={() => void act(`${base}/relationships/${edge.id}`, json({ confirmation_state: "confirmed" }, "PATCH"), "Relationship confirmed.")}>Confirm relationship</button>
              <button className="soft-button" disabled={busy} onClick={() => void act(`${base}/relationships/${edge.id}`, json({ confirmation_state: "rejected" }, "PATCH"), "Relationship rejected.")}>Reject relationship</button>
              <button className="soft-button" disabled={busy} onClick={() => ask({ title: "Remove this link?",
                description: "The link between these two incidents will be removed. Both incidents stay in your case.", confirmLabel: "Remove link",
                onConfirm: () => void act(`${base}/relationships/${edge.id}`, { method: "DELETE" }, "Relationship removed.", () => setSelected(null)) })}>Remove relationship</button>
            </div>
          </div>}
        </section>
      </div>
      <section className="panel phase-panel" aria-label="Observed concerns">
        <h2>Observed concerns</h2>
        <p>These are recorded patterns. Missing indicators do not establish safety.</p>
        {!graph.concerns.length && <p>No concern suggestions available from the current records.</p>}
        {graph.concerns.map((item) => <article className="analysis-finding" key={item.id}>
          <h3>{item.title}</h3><p>{item.description}</p>
          <p>Supporting incidents: {item.incident_ids.map(title).join(", ")}.</p>
          {!!item.evidence_ids.length && <p>Evidence: {item.evidence_ids.map(evidenceLabel).join(", ")}.</p>}
          {!!item.analysis_ids.length && <p>Reviewed analysis records: {item.analysis_ids.length}.</p>}
          <p>Review: {item.review_status}{item.correction ? ` · ${item.correction}` : ""}</p>
          <form className="phase-form" onSubmit={(event) => {
            const { form, data } = formData(event);
            void act(`${base}/concerns/${item.id}`, json({ status: "corrected", correction: data.correction }, "PATCH"), "Concern correction saved.", () => form.reset());
          }}><label>Correct concern<input name="correction" required maxLength={500} /></label>
            <div className="vault-row"><button className="soft-button" disabled={busy}>Save correction</button>
              <button type="button" className="soft-button" disabled={busy} onClick={() =>
                void act(`${base}/concerns/${item.id}`, json({ status: "confirmed" }, "PATCH"), "Concern confirmed.")}>Confirm concern</button>
              <button type="button" className="soft-button" disabled={busy} onClick={() =>
                void act(`${base}/concerns/${item.id}`, json({ status: "dismissed" }, "PATCH"), "Concern dismissed.")}>Dismiss concern</button></div>
          </form>
        </article>)}
      </section>
      <section className="panel phase-panel" id="safety-alerts" aria-label="In-app safety alerts">
        <h2>Safety alerts</h2>
        <p>These in-app suggestions are based on your recorded case. MEDUSA does not monitor external accounts or send alerts to anyone else.</p>
        {!graph.concerns.some((item) => item.review_status !== "dismissed" && item.alert_status !== "dismissed") && <p>No active safety suggestions.</p>}
        {graph.concerns.filter((item) => item.review_status !== "dismissed" && item.alert_status !== "dismissed").map((item) => <article className="analysis-finding" key={item.id}>
          <h3>A safety suggestion is available</h3><p>{item.suggestion}</p><p>Status: {item.alert_status}</p>
          <div className="vault-row">{(["reviewed", "acknowledged", "dismissed"] as const).map((status, index) => <button className="soft-button"
            disabled={busy || item.alert_status === status} key={status} onClick={() => void act(
              `${base}/safety-alerts/${item.id}`, json({ status }, "PATCH"), "Safety alert updated.")}>
            {["Mark reviewed", "Acknowledge alert", "Dismiss alert"][index]}
          </button>)}</div>
        </article>)}
      </section>
    </>}
  </div>;
}
