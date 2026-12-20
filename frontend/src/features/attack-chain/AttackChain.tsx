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

const steps = ["Choose a situation", "Review incidents", "Connect incidents", "Review connections", "Safety and support"] as const;

export function AttackChainWorkspace() {
  const [confirmDialog, ask] = useConfirm();
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const [step, setStep] = useState(0);
  const stepHeading = useRef<HTMLHeadingElement>(null);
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
  const [display, setDisplay] = useState<"graph" | "timeline">("timeline");
  const [addingIncident, setAddingIncident] = useState(false);
  const [manualSource, setManualSource] = useState("");
  const [manualTarget, setManualTarget] = useState("");
  const operations = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getChoices<CaseChoice>("/cases", controller.signal).then((rows) => {
      if (!controller.signal.aborted) {
        setCases(rows);
        const preferred = params.get("case");
        if (!rows.length) setLoading(false);
        const directCase = rows.find((row) => row.id === preferred);
        setCaseId((current) => directCase?.id ??
          rows.find((row) => row.id === current)?.id ?? (rows.length === 1 ? rows[0].id : ""));
        if (hash === "#safety-alerts") setStep(directCase || rows.length === 1 ? 4 : 0);
        else setStep(directCase ? 3 : 0);
      }
    }).catch(() => { if (!controller.signal.aborted) { setError("Cases could not be loaded."); setLoading(false); } });
    return () => controller.abort();
  }, [params, hash]);

  const base = `/cases/${caseId}`;
  const focusedIncident = params.get("incident");
  const preferredCase = params.get("case");
  useEffect(() => {
    const controller = new AbortController();
    operations.current = controller;
    setGraph(null);
    setSelected(null);
    setManualSource("");
    setManualTarget("");
    setSearch("");
    setCategory("");
    setFrom("");
    setThrough("");
    setState("");
    setBusy(false);
    if (caseId) {
      setLoading(true);
      api<GraphData>(`${base}/graph`, { signal: controller.signal }).then((data) => {
        if (controller.signal.aborted) return;
        setGraph(data);
        if (focusedIncident && preferredCase === caseId && data.incidents.some((row) => row.id === focusedIncident)) {
          setSelected({ type: "incident", id: focusedIncident });
        }
      }).catch((failure) => { if (!controller.signal.aborted) setError(failure.message); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    } else setLoading(false);
    return () => controller.abort();
  }, [base, caseId, focusedIncident, preferredCase]);

  function goToStep(next: number) {
    setStep(next);
    setNotice("");
    setError("");
    setAddingIncident(false);
  }

  useEffect(() => {
    stepHeading.current?.focus({ preventScroll: true });
    if (step > 0) stepHeading.current?.scrollIntoView({ block: "start" });
  }, [step]);

  async function act(path: string, init: RequestInit, success: string, cleanup?: (next: GraphData) => void) {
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
      cleanup?.(next);
    } catch (failure) {
      if (!signal.aborted) setError(failure instanceof Error ? failure.message : "The action could not be completed.");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  const ordered = useMemo(() => [...(graph?.incidents ?? [])].sort((a, b) =>
    (a.occurred_at ?? a.created_at ?? "9999").localeCompare(b.occurred_at ?? b.created_at ?? "9999") || a.id.localeCompare(b.id)), [graph]);
  const firstChoice = manualSource || (ordered.length === 2 ? ordered[0].id : "");
  const secondChoice = manualTarget || (ordered.length === 2
    ? ordered.find((item) => item.id !== firstChoice)?.id ?? "" : "");
  const existingConnection = graph?.relationships.find((row) =>
    (row.source_incident_id === firstChoice && row.target_incident_id === secondChoice) ||
    (row.source_incident_id === secondChoice && row.target_incident_id === firstChoice));
  function reviewConnection(id: string) {
    setSelected({ type: "edge", id });
    goToStep(3);
  }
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
    <header className="phase-heading"><h1>Connect incidents</h1>
      <p>Keep related events together to understand what has been happening.</p>
    </header>
    <div className="chain-progress" aria-label="Progress">
      <p>Step {step + 1} of {steps.length}</p>
      <progress value={step + 1} max={steps.length} aria-label="Connect incidents progress" />
      <h2 ref={stepHeading} tabIndex={-1}>{steps[step]}</h2>
      {step > 0 && <p className="chain-current-situation" data-user-content>{cases.find((item) => item.id === caseId)?.title}</p>}
    </div>
    {step === 0 && <section className="panel phase-panel chain-situation">
      <p>A situation (case) groups events that may be related. Choose one below.</p>
      <label>Choose a situation<select value={caseId} disabled={busy || loading}
      onChange={(event) => {
        setCaseId(event.target.value);
        setManualSource("");
        setManualTarget("");
        setAddingIncident(false);
        setNotice("");
        setError("");
      }}>
      <option value="">Select a situation</option>{cases.map((item) => <option data-user-content value={item.id} key={item.id}>{item.title}</option>)}</select></label>
      {graph && <p className="chain-situation-count"><strong>{ordered.length}</strong> <span>{ordered.length === 1 ? "incident in this situation" : "incidents in this situation"}</span></p>}
      <button className="button" disabled={!graph || busy || loading} onClick={() => goToStep(hash === "#safety-alerts" ? 4 : 1)}>
        {hash === "#safety-alerts" ? "View safety alerts" : "Continue to incidents"}
      </button>
    </section>}
    {(loading || busy) && <p role="status">{busy ? "Updating case…" : "Loading case graph…"}</p>}
    {notice && <p role="status">{notice}</p>}{error && <p role="alert" className="phase-error">{error}</p>}
    {step > 0 && !graph && !loading && <button className="soft-button" onClick={() => goToStep(0)}>Choose another situation</button>}
    {!loading && !caseId && <p>{cases.length ? "Choose one of your saved situations to see its incidents." : <Link to="/app/module/incident-log">Record incidents to get started.</Link>}</p>}
    {graph && step === 1 && <section className="panel phase-panel chain-situation" aria-label="Review incidents">
      <p>Check what you have recorded. You can add another event to this situation.</p>
      <p className="chain-situation-count"><strong>{ordered.length}</strong> {ordered.length === 1 ? "incident in this situation" : "incidents in this situation"}</p>
      {ordered.length > 0 && <ul className="chain-record-list">{ordered.map((item) => <li key={item.id} data-user-content>{item.title}</li>)}</ul>}
        {(ordered.length < 2 || addingIncident) ? <form className="phase-form chain-add-incident" onSubmit={(event) => {
          const { form, data } = formData(event);
          const title = String(data.title).trim();
          if (!title) { setError("Enter a short description."); return; }
          void act(`${base}/incidents`, json({ title, incident_type: data.incident_type }), "Incident added to this situation.", () => {
            form.reset();
            setAddingIncident(false);
          });
        }}>
          <label>What happened next?<input name="title" required maxLength={180} placeholder="For example: The same account messaged me again" disabled={busy} /></label>
          <details><summary>Add category (optional)</summary>
            <label>What kind of incident?<select name="incident_type" defaultValue="other" disabled={busy}>
              <option value="other">Not sure yet</option><option value="unwanted_contact">Unwanted contact</option>
              <option value="threat">Threats</option><option value="blackmail">Blackmail</option>
              <option value="coercion">Pressure or coercion</option><option value="harassment">Harassment</option>
              <option value="impersonation">Fake profile or impersonation</option><option value="doxxing">Sharing private information</option>
            </select></label>
          </details>
          <button className="button" disabled={busy}>Add incident to this situation</button>
          {ordered.length >= 2 && <button className="soft-button" type="button" disabled={busy} onClick={() => setAddingIncident(false)}>Cancel</button>}
        </form> : <button className="soft-button" disabled={busy} onClick={() => setAddingIncident(true)}>Add another incident to this situation</button>}
      {ordered.length < 2 && <p>You need two incidents to connect them. You can still review existing safety suggestions.</p>}
      <div className="vault-row chain-step-actions">
        <button className="soft-button" disabled={busy} onClick={() => goToStep(0)}>Back</button>
        <button className="button" disabled={busy || ordered.length < 2 || addingIncident} onClick={() => goToStep(2)}>Continue to connect</button>
        {ordered.length < 2 && <button className="soft-button" disabled={busy} onClick={() => goToStep(4)}>Review safety and support</button>}
      </div>
    </section>}
    {graph && step === 2 && <>
      <section className="panel phase-panel chain-manual-connect" aria-label="Connect two incidents">
        <h2>Connect two incidents</h2>
        {ordered.length >= 2 ? <>
          <p>Choose two events you believe are related, then explain what they have in common.</p>
          <form className="phase-form" onSubmit={(event) => {
            const { form, data } = formData(event);
            if (existingConnection) { reviewConnection(existingConnection.id); return; }
            if (data.source_incident_id === data.target_incident_id) {
              setError("Choose two different incidents.");
              return;
            }
            void act(`${base}/relationships`, json(data), "Connection saved. You can review or remove it later.", (next) => {
              form.reset();
              const saved = next.relationships.find((row) =>
                (row.source_incident_id === firstChoice && row.target_incident_id === secondChoice) ||
                (row.source_incident_id === secondChoice && row.target_incident_id === firstChoice));
              if (saved) setSelected({ type: "edge", id: saved.id });
              setStep(3);
            });
          }}>
            <label>First incident<select name="source_incident_id" value={firstChoice} required disabled={busy}
              onChange={(event) => setManualSource(event.target.value)}>
              <option value="">Choose the first incident</option>
              {ordered.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select></label>
            <label>Second incident<select name="target_incident_id" value={secondChoice} required disabled={busy}
              onChange={(event) => setManualTarget(event.target.value)}>
              <option value="">Choose the second incident</option>
              {ordered.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select></label>
            {existingConnection ? <>
              <p className="chain-situation-count">These incidents already have a connection.</p>
              <button className="button" type="button" disabled={busy} onClick={() => reviewConnection(existingConnection.id)}>View connection details</button>
            </> : <>
              <label>Why might these be connected?<textarea name="explanation" required maxLength={1000}
                placeholder="For example: Both messages came from the same account." disabled={busy} /></label>
              {firstChoice && firstChoice === secondChoice && <p role="alert">Choose two different incidents.</p>}
              <button className="button" disabled={busy || !firstChoice || !secondChoice || firstChoice === secondChoice}>
                Save connection
              </button>
            </>}
          </form>
        </> : <p>To connect events, first record at least two incidents in this situation.</p>}
        <div className="vault-row">
          <button className="soft-button" disabled={ordered.length < 2 || busy} onClick={() => void act(`${base}/attack-chain`, { method: "POST" }, "Possible links updated.", () => setStep(3))}>Suggest possible links</button>
        </div>
        <p className="chain-situation-hint">Connections are your observations or suggestions. They do not establish who sent a message.</p>
        <div className="vault-row chain-step-actions">
          <button className="soft-button" disabled={busy} onClick={() => goToStep(1)}>Back</button>
          <button className="soft-button" disabled={busy} onClick={() => goToStep(3)}>Continue to review</button>
        </div>
      </section>
    </>}
    {graph && step === 3 && <>
      <p>{graph.analysis.ran_at ? `Possible links last checked ${new Date(graph.analysis.ran_at).toLocaleString()}. ${graph.analysis.added_relationships} new suggestions.` :
        "You can ask MEDUSA to suggest possible links. Review each suggestion yourself."}</p>
      {graph.analysis.limited && <p>Some suggestions are not shown because this case has many connections.</p>}
      <section className="panel phase-panel chain-filters" aria-label="Graph filters">
        <details className="chain-advanced-filters">
          <summary>Filter incidents</summary>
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
        </details>
        <div className="vault-row">
          <button className="soft-button" aria-pressed={display === "graph"} onClick={() => setDisplay("graph")}>Graph view</button>
          <button className="soft-button" aria-pressed={display === "timeline"} onClick={() => setDisplay("timeline")}>Timeline view</button>
        </div>
        {display === "graph" && <p>Each node is an incident or identifier observation. Dashed lines are suggestions; solid lines are confirmed connections.</p>}
        {display === "timeline" && <p>Choose an incident below to see its details.</p>}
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
          {!edges.length && <p>{search || category || from || through || state
            ? "No connections match the current filters." : "No connections yet. Go back to connect incidents."}</p>}
          <ul className="phase-list">{edges.map((item) => <li key={item.id}>
            <button className="soft-button" onClick={() => setSelected({ type: "edge", id: item.id })}>
              {title(item.source_incident_id)} ↔ {title(item.target_incident_id)}
            </button>
            <small>{words(item.relationship_type)} · {words(item.provenance_source)} · {item.confirmation_state}</small>
          </li>)}</ul>
        </section>
        <section className="panel phase-panel" id="connection-details" aria-label="Graph details">
          <h2>Graph details</h2>
          {!incident && !edge && <p>Choose an incident or connection to see its details.</p>}
          {incident && <div key={incident.id}>
            <h3>{incident.title}</h3>
            <p>{words(incident.incident_type)} · {incident.platform || "Channel unknown"}</p>
            <p>Evidence metadata: {incident.evidence_ids.map(evidenceLabel).join(", ") || "None linked"}</p>
            <p>Reviewed findings: {incident.reviewed_findings.map((item) => words(item.category)).join(", ") || "None linked"}</p>
            <ul className="phase-list">{graph.entities.filter((item) => item.incident_id === incident.id).map((item) => <li key={item.id}>
              {item.display_label}{item.platform && ` · ${item.platform}`} <button className="soft-button" disabled={busy} onClick={() => ask({ title: "Remove this account detail?",
                description: "This detail will be removed from the incident. The incident itself stays.", confirmLabel: "Remove detail",
                onConfirm: () => void act(`${base}/entities/${item.id}`, { method: "DELETE" }, "Account detail removed.") })}>Remove detail</button>
            </li>)}</ul>
            <form className="phase-form" onSubmit={(event) => {
              const { form, data } = formData(event);
              void act(`${base}/entities`, json({ ...data, platform: data.platform || null, incident_id: incident.id }),
                "Account detail saved.", () => form.reset());
            }}>
              <h3>Add an account detail (optional)</h3>
              <p>If you noticed the same username or account detail in this incident, you can note it here. This does not verify who owns it. Use fictional information for practice.</p>
              <label>What kind of detail?<select name="entity_type"><option value="handle">Username or handle</option><option value="account_id">Account number or ID</option>
                <option value="phone">Phone number</option><option value="email">Email address</option><option value="url">Profile or web link</option></select></label>
              <label>What detail did you see?<input name="identifier" required maxLength={512} autoComplete="off" placeholder="@fictional_test_01" /></label>
              <label>Where did you see it?<input name="platform" maxLength={64} placeholder={incident.platform ?? "For example, Fictional chat"} /></label>
              <button className="button" disabled={busy}>Save detail</button>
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
      <div className="vault-row chain-step-actions">
        <button className="soft-button" disabled={busy} onClick={() => goToStep(ordered.length >= 2 ? 2 : 1)}>Back</button>
        <button className="button" disabled={busy} onClick={() => goToStep(4)}>Continue to safety and support</button>
      </div>
    </>}
    {graph && step === 4 && <>
      <section className="panel phase-panel" aria-label="Observed concerns">
        <h2>Observed concerns</h2>
        <p>These are recorded patterns. Missing indicators do not establish safety.</p>
        {!graph.concerns.length && <div className="chain-situation-count">
          <p>{graph.analysis.ran_at ? "No concern suggestions available from the current records." : "Concern check has not been run for this situation yet."}</p>
          <p>MEDUSA uses the categories you record and findings you review to suggest concerns. Add or correct details if they describe what happened.</p>
          <div className="vault-row">
            <button className="button" disabled={busy || !ordered.length} onClick={() => void act(`${base}/attack-chain`, { method: "POST" }, "Possible links updated.")}>Check recorded concerns</button>
            <Link className="soft-button" to="/app/module/incident-log" state={{ caseId, filterCase: true }}>Review incident details</Link>
          </div>
        </div>}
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
        {!graph.concerns.some((item) => item.review_status !== "dismissed" && item.alert_status !== "dismissed") && <p>No active safety suggestions. Check recorded concerns above, or open support if you are worried.</p>}
        <Link className="soft-button" to={`/app/recovery?case=${caseId}`}>Get support and plan next steps</Link>
        {graph.concerns.filter((item) => item.review_status !== "dismissed" && item.alert_status !== "dismissed").map((item) => <article className="analysis-finding" key={item.id}>
          <h3>A safety suggestion is available</h3><p>{item.suggestion}</p><p>Status: {item.alert_status}</p>
          <div className="vault-row">{(["reviewed", "acknowledged", "dismissed"] as const).map((status, index) => <button className="soft-button"
            disabled={busy || item.alert_status === status} key={status} onClick={() => void act(
              `${base}/safety-alerts/${item.id}`, json({ status }, "PATCH"), "Safety alert updated.")}>
            {["Mark reviewed", "Acknowledge alert", "Dismiss alert"][index]}
          </button>)}</div>
        </article>)}
      </section>
      <div className="vault-row chain-step-actions">
        <button className="soft-button" disabled={busy} onClick={() => goToStep(ordered.length >= 2 ? 3 : 1)}>Back</button>
        <Link className="button" to="/app">Finish and return to dashboard</Link>
      </div>
    </>}
  </div>;
}
