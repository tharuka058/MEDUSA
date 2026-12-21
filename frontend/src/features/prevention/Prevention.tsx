import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api } from "../auth/session";
import { getChoices, type CaseChoice } from "../vault/evidence";
import { VAULT_LOCK_EVENT } from "../vault/privacy";
export { Firewall } from "./SharingCheck";
import { useConfirm } from "../shared/ConfirmDialog";

const json = (method: string, data: unknown) => ({ method, body: JSON.stringify(data) });
const failure = (error: unknown) => error instanceof Error ? error.message : "Unable to complete the request.";

type AuditState = "" | "reviewed" | "concern" | "done";
type AuditData = { actions: Record<string, AuditState>; checklist: Record<string, string>;
  guides: { platform: string; source_url: string; instructions: string; verified_on: string }[] };

export function PrivacyAudit() {
  const [value, setValue] = useState<AuditData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const current = useRef<AbortController | null>(null);
  useEffect(() => {
    const request = new AbortController();
    current.current = request;
    const clear = () => { request.abort(); setValue(null); setError(""); setStatus(""); setBusy(false); };
    window.addEventListener(VAULT_LOCK_EVENT, clear);
    api<AuditData>("/prevention/audit", { signal: request.signal }).then(setValue)
      .catch((problem) => { if (!request.signal.aborted) setError(failure(problem)); });
    return () => { request.abort(); window.removeEventListener(VAULT_LOCK_EVENT, clear); current.current = null; };
  }, []);
  async function save(event: FormEvent) {
    event.preventDefault();
    const signal = current.current?.signal;
    if (!value || !signal || signal.aborted) return;
    setBusy(true); setError(""); setStatus("");
    try {
      await api("/prevention/audit", { ...json("PATCH", { actions: Object.fromEntries(Object.entries(value.actions).filter(([, state]) => state)) }), signal });
      if (!signal.aborted) setStatus("Privacy audit saved.");
    } catch (problem) { if (!signal.aborted) setError(failure(problem)); }
    finally { if (!signal.aborted) setBusy(false); }
  }
  return <div className="page reporting-workspace"><h1>Privacy checklist</h1>
    <p>Use this checklist to note what you see on your phone and accounts. MEDUSA cannot scan your device, your settings, spyware or trackers.</p>
    <p>Someone may notice if you change a shared account, remove a device or stop sharing your location. If that could put you at risk, use a safer device or talk to someone you trust first.</p>
    {!value && !error && <p role="status">Loading checklist…</p>}
    {error && <p role="alert">{error}</p>}
    {value && <><form className="panel phase-panel phase-form" onSubmit={save}>
      <h2>My audit checklist</h2>
      <p>{Object.values(value.actions).filter((state) => state === "done").length} of {Object.keys(value.checklist).length} actions completed</p>
      {Object.entries(value.checklist).map(([id, label]) => <label key={id}>{label}
        <select value={value.actions[id] ?? ""} disabled={busy} onChange={(event) => {
          setStatus(""); setValue({ ...value, actions: { ...value.actions, [id]: event.target.value as AuditState } });
        }}><option value="">Not reviewed</option><option value="reviewed">Reviewed</option>
          <option value="concern">Concern I observed</option><option value="done">Action completed</option></select></label>)}
      <button className="button" disabled={busy}>Save privacy audit</button>
      {status && <p role="status">{status}</p>}
    </form><section className="recovery-grid" aria-label="Official platform guides">{value.guides.map((guide) =>
      <article className="panel phase-panel" key={guide.platform}><h2>{guide.platform}</h2><p>{guide.instructions}</p>
        <small>Source checked {guide.verified_on}</small>
        <a href={guide.source_url} target="_blank" rel="noreferrer">Official guide (opens in a new tab)</a></article>)}</section></>}
  </div>;
}

type Exposure = { id: string; url: string; location_label: string; reporting_status: string; removal_status: string;
  evidence_id: string | null; evidence_available: boolean };
type Evidence = { id: string; evidence_code: string };

export function ExposureResponse() {
  const [confirmDialog, ask] = useConfirm();
  const [cases, setCases] = useState<CaseChoice[] | null>(null);
  const [caseId, setCase] = useState("");
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const [records, setRecords] = useState<Exposure[] | null>(null);
  const [editing, setEditing] = useState<Exposure | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const session = useRef(new AbortController());
  const endpoint = `/cases/${caseId}/exposure`;
  useEffect(() => {
    session.current = new AbortController();
    const request = new AbortController();
    const clear = () => {
      session.current.abort(); setCase(""); setRecords(null); setEditing(null); setEvidence([]); setError(""); setStatus("");
      setBusy(false); session.current = new AbortController();
    };
    window.addEventListener(VAULT_LOCK_EVENT, clear);
    getChoices<CaseChoice>("/cases", request.signal).then(setCases)
      .catch((problem) => { if (!request.signal.aborted) setError(failure(problem)); });
    return () => { request.abort(); session.current.abort(); window.removeEventListener(VAULT_LOCK_EVENT, clear); };
  }, []);
  useEffect(() => {
    if (!caseId) return;
    const controller = new AbortController();
    Promise.all([api<{ items: Exposure[] }>(endpoint, { signal: controller.signal }),
      getChoices<Evidence>(`/cases/${caseId}/evidence`, controller.signal)])
      .then(([result, options]) => { if (!controller.signal.aborted) { setRecords(result.items); setEvidence(options); } })
      .catch((problem) => { if (!controller.signal.aborted) setError(failure(problem)); });
    return () => controller.abort();
  }, [caseId, endpoint]);
  async function save(event: FormEvent<HTMLFormElement>) {
    const signal = session.current.signal;
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setError(""); setStatus(""); setBusy(true);
    try {
      const row = await api<Exposure>(editing ? `${endpoint}/${editing.id}` : endpoint, {
        ...json(editing ? "PATCH" : "POST", {
          url: values.get("url"), location_label: values.get("location"), approved: values.has("approved"),
          evidence_id: values.get("evidence") || null, reporting_status: values.get("report"), removal_status: values.get("removal"),
        }), signal,
      });
      if (!signal.aborted) {
        setRecords((previous) => [row, ...(previous ?? []).filter((entry) => entry.id !== row.id)]);
        setEditing(null); form.reset(); setStatus("Exposure record saved.");
      }
    } catch (problem) { if (!signal.aborted) setError(failure(problem)); }
    finally { if (!signal.aborted) setBusy(false); }
  }
  function remove(row: Exposure) {
    ask({ title: "Remove this record?", description: "This record of where your details appeared will be removed from your case.",
      confirmLabel: "Remove record", onConfirm: () => void removeConfirmed(row) });
  }
  async function removeConfirmed(row: Exposure) {
    const signal = session.current.signal;
    setError(""); setBusy(true);
    try {
      await api(`${endpoint}/${row.id}`, { method: "DELETE", signal });
      if (!signal.aborted) {
        setRecords((previous) => previous?.filter((item) => item.id !== row.id) ?? []);
        setEditing(null); setStatus("Exposure record removed.");
      }
    } catch (problem) { if (!signal.aborted) setError(failure(problem)); }
    finally { if (!signal.aborted) setBusy(false); }
  }
  return <div className="page reporting-workspace">{confirmDialog}<h1>If your details leak</h1>
    <p>Keep track of places where your private details or images appear. MEDUSA does not open these links, search for copies or contact platforms.</p>
    <p><Link to="/app/module/legal-resources">How to ask for removal</Link></p>
    <label>Exposure case<select value={caseId} disabled={busy} onChange={(event) => {
      setCase(event.target.value); setRecords(null); setEditing(null); setEvidence([]); setError(""); setStatus("");
    }}><option value="">Select a case</option>{cases?.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
    {cases?.length === 0 && <p><Link to="/app">Create a case</Link> to track reported locations.</p>}
    {caseId && <Link to={`/app/reports?case=${caseId}&template=private_disclosure`}>Prepare a takedown draft</Link>}
    {caseId && !records && !error && <p role="status">Loading records…</p>}
    {records && <><ul className="phase-list">{records.map((row) => <li key={row.id} className="panel phase-panel">
      <strong>{row.location_label}</strong><span className="inspection-preview">{row.url}</span>
      <small>{row.reporting_status.replace(/_/g, " ")} · {row.removal_status.replace(/_/g, " ")}</small>
      {row.evidence_id && <small>{row.evidence_available ? "Evidence reference available" : "Evidence reference removed or unavailable"}</small>}
      <button className="soft-button" disabled={busy} onClick={() => { setEditing(row); setStatus(""); }}>Edit record</button>
      <button className="soft-button" disabled={busy} onClick={() => void remove(row)}>Remove record</button>
    </li>)}</ul>
    {!records.length && <p>No reported locations saved.</p>}
    <form className="panel phase-panel phase-form" key={editing?.id ?? "new"} onSubmit={save}>
      <h2>{editing ? "Edit exposure record" : "Record a known location"}</h2>
      <label>Known content URL<input name="url" type="url" required maxLength={2083} defaultValue={editing?.url} /></label>
      <label>Location label<input name="location" required maxLength={100} defaultValue={editing?.location_label} /></label>
      <label>Evidence reference<select name="evidence" defaultValue={editing?.evidence_available ? editing.evidence_id ?? "" : ""}>
        <option value="">No synced reference</option>{evidence.map((item) => <option key={item.id} value={item.id}>{item.evidence_code}</option>)}
      </select></label>
      <label>Manual reporting status<select name="report" defaultValue={editing?.reporting_status ?? "not_reported"}>
        <option value="not_reported">Not reported</option><option value="request_sent">Request sent</option><option value="follow_up">Follow up</option>
      </select></label>
      <label>Observed removal status<select name="removal" defaultValue={editing?.removal_status ?? "unknown"}>
        <option value="unknown">Unknown</option><option value="still_visible">Still visible</option><option value="reported_removed">Reported removed</option>
      </select></label>
      <p>Remove sign-in tokens and unnecessary identifying details from the URL before saving.</p>
      <label><input name="approved" type="checkbox" required />Save this URL and tracking details to my case</label>
      <button className="button" disabled={busy}>Save exposure record</button>
      {editing && <button className="soft-button" type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel edit</button>}
    </form></>}
    {status && <p role="status">{status}</p>}{error && <p role="alert">{error}</p>}
  </div>;
}
