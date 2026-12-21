import { useEffect, useState, type FormEvent } from "react";
import { Link, NavLink } from "react-router";
import { api } from "../auth/session";
import { getChoices, type CaseChoice, type IncidentChoice } from "../vault/evidence";
import { ProfileWorkspace } from "./ProfileWorkspace";
import { PhotoWorkspace, type VaultAccess } from "./PhotoWorkspace";

type Mode = "image" | "profile" | "conversation";
type Preview = { model_version: string; provider: string; findings: { category: string; messages: number[]; explanation: string }[];
  review_token: string };
type Decision = { category: string; status: "accepted" | "edited" | "rejected"; replacement_category?: string };
const corrections = ["pressure_after_refusal", "private_photo_request", "secrecy_request", "isolation_cue",
  "emotional_pressure", "threat_or_blackmail"];
const words = (value: string) => value.replace(/_/g, " ");
const post = (value: unknown) => ({ method: "POST", body: JSON.stringify(value) });
export function AdvancedWorkspace({ mode, vault }: { mode: Mode; vault?: VaultAccess }) {
  if (mode === "image") return <PhotoWorkspace vault={vault} />;
  if (mode === "profile") return <ProfileWorkspace />;
  return <ConversationWorkspace />;
}

function ConversationWorkspace() {
  const [cases, setCases] = useState<CaseChoice[] | null>(null);
  const [caseId, selectCase] = useState("");
  const [incidents, setIncidents] = useState<IncidentChoice[]>([]);
  const [incidentId, selectIncident] = useState("");
  const [alert, setAlert] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [savedId, setSavedId] = useState("");
  const endpoint = `/cases/${caseId}/advanced-detection`;
  useEffect(() => {
    const request = new AbortController();
    getChoices<CaseChoice>("/cases", request.signal).then(setCases)
      .catch(() => { if (!request.signal.aborted) setAlert("Cases could not be loaded."); });
    return () => request.abort();
  }, []);
  useEffect(() => {
    setIncidents([]); selectIncident("");
    if (!caseId) return;
    const request = new AbortController();
    getChoices<IncidentChoice>(`/cases/${caseId}/incidents`, request.signal).then(setIncidents)
      .catch(() => { if (!request.signal.aborted) setAlert("Incidents could not be loaded."); });
    return () => request.abort();
  }, [caseId]);
  function reset() { setPreview(null); setSavedId(""); setConfirmed(false); setStatus(""); setAlert(""); }
  async function analyze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    reset(); setBusy(true);
    const form = event.currentTarget;
    const fields = new FormData(form);
    const approved = fields.has("approved");
    const value = (key: string) => String(fields.get(key) ?? "").trim();
    try {
      if (!caseId || !approved) throw new Error("Select a case and approve the specified processing first.");
      const data = { language: value("language"), messages: value("messages").split(/\r?\n/).filter((line) => line.trim()).map((line) => {
        const parts = /^\s*([AB]):\s*(.+)$/i.exec(line);
        if (!parts) throw new Error("Start each message with A: or B: on its own line.");
        return { speaker: parts[1].toUpperCase(), text: parts[2] };
      }) };
      const receipt = await api<{ id: string }>("/consent", { ...post({
        case_id: caseId, scope: "ai_text_analysis",
        purpose: "Run approved advanced detection rules on the MEDUSA backend.",
        provider_disclosed: "medusa_pattern_rules", policy_version: "advanced-detection-v1", granted: true,
      }) });
      const result = await api<Preview>(`${endpoint}/conversation`, post({ ...data, consent_receipt_id: receipt.id, approved: true }));
      setPreview(result);
      setDecisions(result.findings.map((item) => ({ category: item.category, status: "rejected" })));
      form.reset();
    } catch (error) { setAlert(error instanceof Error ? error.message : "Analysis could not be completed."); }
    finally { setBusy(false); }
  }
  async function save() {
    if (!preview || !incidentId || !confirmed) return;
    setBusy(true); setAlert("");
    try {
      const result = await api<{ id: string }>(`${endpoint}/reviews`, {
        ...post({ review_token: preview.review_token, incident_id: incidentId, decisions }),
      });
      setSavedId(result.id); setStatus("Review saved to the case graph.");
    } catch (error) { setAlert(error instanceof Error ? error.message : "Review could not be saved."); }
    finally { setBusy(false); }
  }
  return <section className="panel phase-panel reporting-workspace">
    <h1>Check a conversation</h1>
    <nav className="sub-nav" aria-label="Other checks">
      <NavLink to="/app/module/deepfake-scan">Photo</NavLink>
      <NavLink to="/app/module/impersonation-watch">Profile</NavLink>
      <NavLink to="/app/module/conversation-patterns">Conversation</NavLink>
    </nav>
      <p>Experimental rules highlight observable patterns. Review context before acting. Findings cannot establish identity, age, motives or criminal conduct. Sinhala, Tamil, Singlish, Tanglish and mixed-language phrase coverage is experimental.</p>
    <label>Analysis case<select value={caseId} disabled={busy} onChange={(event) => { selectCase(event.target.value); reset(); }}>
      <option value="">Choose a case</option>{cases?.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
    </select></label>
    {cases?.length === 0 && <p><Link to="/app">Create a case</Link> to use this workspace.</p>}
    <form className="phase-form" onSubmit={analyze} onChange={reset}>
      <fieldset disabled={busy}>
        <legend>Provide messages in order</legend>
          <label>Language<select name="language" defaultValue="mixed">
            {Object.entries({ mixed: "Mixed", en: "English", si: "Sinhala", ta: "Tamil", singlish: "Singlish", tanglish: "Tanglish" })
              .map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label>Conversation messages<textarea name="messages" required maxLength={12000} placeholder={"A: First message\nB: Reply"} /></label>
          <p>Use one message per line with A: or B: for the speaker. Leave names out of the excerpt.</p>
        <label><input name="approved" type="checkbox" required />I approve processing only these supplied observations on this MEDUSA backend.</label>
      </fieldset>
      <button className="button" disabled={busy || !caseId}>
        {busy ? "Processing…" : "Analyze"}</button>
    </form>
    {alert && <p role="alert">{alert}</p>}{status && <p role="status">{status}</p>}
    {preview && <section aria-label="Analysis findings">
      <h2>Review findings</h2><p>{preview.model_version}</p>
      {!preview.findings.length && <p>No supported indicators were found in this input. The analysis may miss relevant patterns.</p>}
      {preview.findings.map((item, index) => <div key={item.category}>
        <p>{item.explanation}{item.messages.length > 0 && ` Messages ${item.messages.join(", ")}.`}</p>
        <label>Review {words(item.category)}<select disabled={busy || !!savedId} value={decisions[index].status} onChange={(event) => {
          const next = event.target.value as Decision["status"];
          setConfirmed(false);
          setDecisions(decisions.map((row, i) => i === index ? { category: row.category, status: next } : row));
        }}><option value="rejected">Reject</option><option value="accepted">Accept</option><option value="edited">Correct category</option></select></label>
        {decisions[index].status === "edited" && <label>Correct category for {words(item.category)}<select disabled={busy || !!savedId}
          value={decisions[index].replacement_category ?? ""} onChange={(event) => {
            setConfirmed(false);
            setDecisions(decisions.map((row, i) => i === index ? { ...row, replacement_category: event.target.value } : row));
          }}><option value="">Choose category</option>{corrections.filter((key) => key !== item.category)
            .map((key) => <option key={key} value={key}>{words(key)}</option>)}</select></label>}
      </div>)}
      {!!preview.findings.length && <>
        <label>Link incident<select disabled={busy || !!savedId} value={incidentId}
          onChange={(event) => { selectIncident(event.target.value); setConfirmed(false); }}>
          <option value="">Choose an incident</option>{incidents.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
        <label><input type="checkbox" disabled={busy || !!savedId} checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
          Save these review decisions to the selected incident</label>
        <button className="button" disabled={busy || !!savedId || !incidentId || !confirmed ||
          decisions.some((decision) => decision.status === "edited" && !decision.replacement_category)} onClick={save}>Save reviewed findings</button>
        {savedId && <Link to={`/app/attack-chain?case=${caseId}`}>Open case graph</Link>}
      </>}
    </section>}
  </section>;
}
