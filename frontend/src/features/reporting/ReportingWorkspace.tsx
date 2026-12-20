import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal, flushSync } from "react-dom";
import { Link, useSearchParams } from "react-router";
import { api } from "../auth/session";
import { getChoices, type CaseChoice } from "../vault/evidence";
import { download } from "../vault/files";
import { sha256 } from "../vault/crypto";
import { useConfirm } from "../shared/ConfirmDialog";

export type LocalAttachment = { id: string; caseId: string | null; title: string; mime: string; hash: string;
  capturedAt: string; size: number; open: () => Promise<Blob> };
type Incident = { id: string; title: string; incident_type: string; occurred_at: string | null };
type Metadata = { id: string; evidence_code: string; modality: string };
type Selection = { template: string; incident_ids: string[]; evidence_ids: string[]; include_titles: boolean;
  include_findings: boolean; include_relationships: boolean };
type Report = { id: string; destination_type: string; status: string; selected_incident_ids: string[];
  selected_evidence_ids: string[]; draft_options: Partial<Selection> };
type Draft = { title: string; statement_prompt: string; generated_at: string; case_summary: string; limitations: string;
  incidents: { id: string; title: string | null; type: string; occurred_at: string | null; timestamp_source: string }[];
  evidence: { id: string; code: string; captured_at: string | null; sha256: string; modality: string }[];
  findings: { id: string; incident_id: string; categories: string[] }[];
  relationships: { id: string; source_incident_id: string; target_incident_id: string; type: string }[] };
type Preview = { draft: Draft; snapshot_digest: string };
type Included = { id: string; mime: string; sha256: string; captured_at: string; bytes_base64: string };

const templates = {
  general: "General cyber harassment", social_harassment: "Social media harassment", impersonation: "Fake profile or impersonation",
  threats: "Threatening messages", blackmail: "Blackmail or coercion", private_disclosure: "Sharing private information without consent",
};
const blank = (): Selection => ({ template: "general", incident_ids: [], evidence_ids: [],
  include_titles: false, include_findings: false, include_relationships: false });
function json(data: unknown, method = "POST"): RequestInit { return { method, body: JSON.stringify(data) }; }

async function base64(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let index = 0; index < bytes.length; index += 8192) binary += String.fromCharCode(...bytes.subarray(index, index + 8192));
  bytes.fill(0);
  return btoa(binary);
}

function DossierPreview({ draft, title, statement, attachments = [], images = {} }: {
  draft: Draft; title: string; statement: string; attachments?: Included[]; images?: Record<string, string>;
}) {
  const label = (id: string) => {
    const index = draft.incidents.findIndex((row) => row.id === id);
    return `Incident ${index + 1}`;
  };
  return <article className="dossier-content">
    <h1>{title || draft.title}</h1><p>{draft.case_summary}</p><p>Draft generated {new Date(draft.generated_at).toLocaleString()}</p>
    <h2>Incident chronology</h2><ol>{draft.incidents.map((item) =>
      <li key={item.id}>{item.title || item.type.replace(/_/g, " ")} · {item.occurred_at ? new Date(item.occurred_at).toLocaleString() : "Time unknown"} · {item.timestamp_source.replace(/_/g, " ")}</li>)}</ol>
    {!!draft.findings.length && <><h2>User-reviewed findings</h2><ul>{draft.findings.map((item) =>
      <li key={item.id}>{label(item.incident_id)} · {item.categories.map((name) => name.replace(/_/g, " ")).join(", ")}</li>)}</ul></>}
    {!!draft.relationships.length && <><h2>User-confirmed relationships</h2><ul>{draft.relationships.map((item) =>
      <li key={item.id}>{label(item.source_incident_id)} ↔ {label(item.target_incident_id)} · {item.type.replace(/_/g, " ")}</li>)}</ul></>}
    {!!statement && <><h2>User-provided statement</h2><p className="dossier-statement">{statement}</p></>}
    {(!!draft.evidence.length || !!attachments.length) && <><h2>Evidence references</h2><ul>
      {draft.evidence.map((item) => <li key={item.id}>{item.code} · {item.modality} · {item.captured_at || "Capture time unknown"}<br/><code>{item.sha256}</code></li>)}
      {attachments.map((item, index) => <li key={item.id}>Device attachment {index + 1} · {item.mime} · {item.captured_at}
        <br/><code>{item.sha256}</code>{images[item.id] && <img src={images[item.id]} alt={`Device evidence ${index + 1}`} />}</li>)}
    </ul></>}
    <h2>Limitations</h2><p>{draft.limitations}</p>
  </article>;
}

export function ReportingWorkspace({ local = [], vaultSignal, initialCase, onClose }: {
  local?: LocalAttachment[]; vaultSignal?: AbortSignal; initialCase?: string; onClose?: () => void;
}) {
  const [confirmDialog, ask] = useConfirm();
  const [params] = useSearchParams();
  const [caseId, setCaseId] = useState("");
  const [cases, setCases] = useState<CaseChoice[]>([]);
  const [records, setRecords] = useState<{ incidents: Incident[]; evidence: Metadata[]; reports: Report[] } | null>(null);
  const [selection, setSelection] = useState<Selection>(blank);
  const [reportId, setReportId] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [title, setTitle] = useState("");
  const [statement, setStatement] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [selectedLocal, setSelectedLocal] = useState<string[]>([]);
  const [sensitive, setSensitive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [print, setPrint] = useState<{ attachments: Included[]; images: Record<string, string> } | null>(null);
  const signal = useRef<AbortSignal | undefined>(undefined);
  const printBytes = useRef<string[]>([]);
  function clearPrint() {
    for (const url of printBytes.current) URL.revokeObjectURL(url);
    printBytes.current = [];
    setPrint(null);
  }

  useEffect(() => {
    const controller = new AbortController();
    const lock = () => { controller.abort(); clearPrint(); setPreview(null); setTitle(""); setStatement(""); };
    vaultSignal?.addEventListener("abort", lock, { once: true });
    signal.current = controller.signal;
    getChoices<CaseChoice>("/cases", controller.signal).then((rows) => {
      if (!controller.signal.aborted) {
        setCases(rows);
        setCaseId(rows.find((row) => row.id === (initialCase || params.get("case")))?.id ?? rows[0]?.id ?? "");
      }
    }).catch(() => { if (!controller.signal.aborted) setError("Cases could not be loaded."); });
    window.addEventListener("afterprint", clearPrint);
    return () => {
      controller.abort();
      for (const url of printBytes.current) URL.revokeObjectURL(url);
      window.removeEventListener("afterprint", clearPrint);
      vaultSignal?.removeEventListener("abort", lock);
    };
  }, []);

  const endpoint = `/cases/${caseId}/reports`;
  useEffect(() => {
    setRecords(null);
    setSelection(params.get("template") === "private_disclosure" ? { ...blank(), template: "private_disclosure" } : blank());
    setReportId(null);
    setPreview(null);
    setStatement("");
    setTitle("");
    setSelectedLocal([]);
    setSensitive(false);
    setConfirmed(false);
    if (!caseId) return;
    const controller = new AbortController();
    const abort = () => controller.abort();
    vaultSignal?.addEventListener("abort", abort, { once: true });
    Promise.all([
      getChoices<Incident>(`/cases/${caseId}/incidents`, controller.signal),
      getChoices<Metadata>(`/cases/${caseId}/evidence`, controller.signal),
      getChoices<Report>(endpoint, controller.signal),
    ]).then(([incidents, evidence, reports]) => {
      if (!controller.signal.aborted) setRecords({ incidents, evidence, reports });
    }).catch(() => { if (!controller.signal.aborted) setError("Case records could not be loaded."); });
    return () => { controller.abort(); vaultSignal?.removeEventListener("abort", abort); };
  }, [caseId]);

  async function operate(work: (signal: AbortSignal) => Promise<void>) {
    const current = signal.current;
    if (!current || current.aborted) return;
    setBusy(true); setError(""); setStatus("");
    try { await work(current); }
    catch (failure) { if (!current.aborted) setError(failure instanceof Error ? failure.message : "Unable to complete the request."); }
    finally { if (!current.aborted) setBusy(false); }
  }

  function change(next: Selection) {
    setSelection(next); setPreview(null); setConfirmed(false);
  }

  function openReport(report: Report) {
    setReportId(report.id);
    change({ ...blank(), ...report.draft_options, template: report.destination_type,
      incident_ids: report.selected_incident_ids, evidence_ids: report.selected_evidence_ids });
    setTitle(""); setStatement(""); setSelectedLocal([]); setSensitive(false);
  }

  function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selection.incident_ids.length) { setError("Select at least one incident."); return; }
    void operate(async (current) => {
      const report = await api<Report>(reportId ? `${endpoint}/${reportId}` : endpoint,
        { ...json(selection, reportId ? "PATCH" : "POST"), signal: current });
      current.throwIfAborted();
      setReportId(report.id);
      const next = await api<Preview>(`${endpoint}/${report.id}/draft`, { signal: current });
      current.throwIfAborted();
      setPreview(next); setConfirmed(false);
      setRecords((existing) => existing && ({ ...existing, reports: [report, ...existing.reports.filter((row) => row.id !== report.id)] }));
    });
  }

  function exportReport(format: "json" | "pdf") {
    if (!preview || !reportId || !confirmed || (selectedLocal.length && !sensitive)) return;
    void operate(async (current) => {
      const chosen = selectedLocal.map((id) => local.find((item) => item.id === id && item.caseId === caseId));
      if (chosen.some((item) => !item)) throw new Error("A local attachment is unavailable. Reopen the vault or remove it.");
      if (chosen.reduce((total, item) => total + (item?.size ?? 0), 0) > 12 * 1024 * 1024) {
        throw new Error("Local attachments are limited to 12 MiB per export.");
      }
      const attachments: Included[] = [];
      const rasters: { id: string; blob: Blob }[] = [];
      for (const item of chosen) {
        if (!item) continue;
        const blob = await item.open();
        current.throwIfAborted();
        if (format === "json") attachments.push({ id: item.id, mime: item.mime, sha256: item.hash,
          captured_at: item.capturedAt, bytes_base64: await base64(blob) });
        else if (item.mime === "image/png" || item.mime === "image/jpeg") {
          rasters.push({ id: item.id, blob });
          attachments.push({ id: item.id, mime: item.mime, sha256: item.hash, captured_at: item.capturedAt, bytes_base64: "" });
        } else throw new Error("PDF can include local PNG and JPEG previews. Use JSON for other original attachments.");
      }
      const manifest = JSON.stringify({
        ...preview.draft, title: title.trim() || preview.draft.title, statement,
        local_attachments: attachments, export_format: format, exported_at: new Date().toISOString(),
      }, null, 2);
      const bytes = new TextEncoder().encode(manifest);
      const review = { snapshot_digest: preview.snapshot_digest, limitations_acknowledged: true };
      await api(`${endpoint}/${reportId}/review`, { ...json(review), signal: current });
      await api(`${endpoint}/${reportId}/export`, { ...json({ ...review, manifest_sha256: await sha256(bytes) }), signal: current });
      current.throwIfAborted();
      if (format === "json") download(new Blob([bytes], { type: "application/json" }), "medusa-dossier.json");
      else {
        const images = Object.fromEntries(rasters.map(({ id, blob }) => {
          const url = URL.createObjectURL(blob);
          printBytes.current.push(url);
          return [id, url];
        }));
        flushSync(() => setPrint({ attachments, images }));
        try {
          await Promise.all([...document.querySelectorAll<HTMLImageElement>(".dossier-print img")].map((image) => image.decode()));
          current.throwIfAborted();
          window.print();
        } catch (failure) {
          clearPrint();
          throw failure;
        }
      }
      setSensitive(false);
      setConfirmed(false);
      setStatus(format === "json" ? "Dossier downloaded." : "Print preview opened. Choose Save as PDF to keep a copy.");
    });
  }

  const caseAttachments = local.filter((row) => row.caseId === caseId);
  return <section className="panel phase-panel reporting-workspace">
    {confirmDialog}
    <header className="vault-row"><h1>Prepare a report</h1>{onClose && <button className="soft-button" onClick={onClose}>Close report workspace</button>}</header>
    <p>Gather your evidence into a private report and choose what to include. MEDUSA never sends a report for you.</p>
    <p><Link to="/app/module/legal-resources">Where and how to report</Link></p>
    <label>Report case<select value={caseId} disabled={busy} onChange={(event) => setCaseId(event.target.value)}>
      <option value="">Select a case</option>{cases.map((row) => <option value={row.id} key={row.id}>{row.title}</option>)}</select></label>
    {caseId && !records && !error && <p role="status">Loading case records…</p>}
    {error && <p role="alert">{error}</p>}{status && <p role="status">{status}</p>}
    {records && <>
      <div className="vault-row">
        <button className="soft-button" disabled={busy} onClick={() => { setReportId(null); change(blank()); setTitle(""); setStatement(""); setSelectedLocal([]); setSensitive(false); }}>New report</button>
        {records.reports.map((row) => <button className="soft-button" disabled={busy} key={row.id} onClick={() => openReport(row)}>
          {templates[row.destination_type as keyof typeof templates] ?? row.destination_type} · {row.status.replace(/_/g, " ")} · {row.id.slice(0, 8)}
        </button>)}
        {reportId && <button className="soft-button" disabled={busy} onClick={() => ask({ title: "Delete this saved report?",
          description: "The saved report choices will be deleted. Your evidence and incidents are not changed.", confirmLabel: "Delete report",
          onConfirm: () => void operate(async (current) => {
            await api(`${endpoint}/${reportId}`, { method: "DELETE", signal: current });
            setRecords({ ...records, reports: records.reports.filter((row) => row.id !== reportId) });
            setReportId(null); change(blank()); setTitle(""); setStatement(""); setSelectedLocal([]); setSensitive(false);
          }) })}>Delete report</button>}
      </div>
      <form className="phase-form" onSubmit={generate}>
        <label>Report template<select value={selection.template} disabled={busy} onChange={(event) => change({ ...selection, template: event.target.value })}>
          {Object.entries(templates).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <fieldset><legend>Incidents to include</legend>
          {!records.incidents.length && <p>Add incidents to this case before generating a report.</p>}
          {records.incidents.map((item) => <label className="privacy-check" key={item.id}><input type="checkbox" checked={selection.incident_ids.includes(item.id)}
            disabled={busy} onChange={(event) => change({ ...selection, incident_ids: event.target.checked ?
              [...selection.incident_ids, item.id] : selection.incident_ids.filter((id) => id !== item.id) })} />
            {item.title} · {item.occurred_at ? new Date(item.occurred_at).toLocaleString() : "Date not recorded"}</label>)}
        </fieldset>
        <fieldset><legend>Synced evidence references</legend>
          {!records.evidence.length && <p>No synced evidence metadata in this case.</p>}
          {records.evidence.map((item) => <label className="privacy-check" key={item.id}><input type="checkbox" checked={selection.evidence_ids.includes(item.id)}
            disabled={busy} onChange={(event) => change({ ...selection, evidence_ids: event.target.checked ?
              [...selection.evidence_ids, item.id] : selection.evidence_ids.filter((id) => id !== item.id) })} />
            {item.evidence_code} · {item.modality}</label>)}
        </fieldset>
        {(["include_titles", "include_findings", "include_relationships"] as const).map((key, index) =>
          <label className="privacy-check" key={key}><input type="checkbox" disabled={busy} checked={selection[key]}
            onChange={(event) => change({ ...selection, [key]: event.target.checked })} />
            {["Include case and incident titles after identifier masking", "Include user-reviewed findings", "Include confirmed relationships"][index]}</label>)}
        <button className="button" disabled={busy}>Generate report preview</button>
      </form>
    </>}
    {preview && <section aria-label="Report preview">
      <div className="phase-form">
        <label>Edit report heading<input maxLength={160} value={title} disabled={busy} placeholder={preview.draft.title}
          onChange={(event) => { setTitle(event.target.value); setConfirmed(false); }} /></label>
        <label>Personal statement (on this device)<textarea maxLength={6000} value={statement} disabled={busy} placeholder={preview.draft.statement_prompt}
          onChange={(event) => { setStatement(event.target.value); setConfirmed(false); }} /></label>
      </div>
      <DossierPreview draft={preview.draft} title={title} statement={statement} />
      {!!caseAttachments.length && <fieldset><legend>Optional original files from the unlocked vault</legend>
        <p>Original files may contain names, private content, or embedded metadata. Include only files you intend to disclose.</p>
        {caseAttachments.map((item) => <label className="privacy-check" key={item.id}><input type="checkbox" checked={selectedLocal.includes(item.id)}
          disabled={busy} onChange={(event) => { setSelectedLocal(event.target.checked ? [...selectedLocal, item.id] : selectedLocal.filter((id) => id !== item.id));
            setSensitive(false); setConfirmed(false); }} />{item.title} · {item.mime}</label>)}
      </fieldset>}
      {!!selectedLocal.length && <label className="privacy-check"><input type="checkbox" checked={sensitive} disabled={busy}
        onChange={(event) => setSensitive(event.target.checked)} />I authorize including these decrypted files in this export.</label>}
      <label className="privacy-check"><input type="checkbox" checked={confirmed} disabled={busy} onChange={(event) => setConfirmed(event.target.checked)} />
        I reviewed this preview and understand its evidence limitations.</label>
      <div className="vault-row">
        <button className="button" disabled={busy || !confirmed || (!!selectedLocal.length && !sensitive)} onClick={() => exportReport("json")}>Download JSON dossier</button>
        <button className="soft-button" disabled={busy || !confirmed || (!!selectedLocal.length && !sensitive)} onClick={() => exportReport("pdf")}>Print or save PDF</button>
      </div>
    </section>}
    {print && preview && createPortal(<div className="dossier-print"><DossierPreview
      draft={preview.draft} title={title} statement={statement} attachments={print.attachments} images={print.images} /></div>, document.body)}
  </section>;
}
