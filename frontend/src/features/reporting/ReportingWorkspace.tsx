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
const steps = ["Choose a situation", "Select incidents", "Choose extra details", "Add your own words", "Review and download"] as const;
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
  const [step, setStep] = useState(0);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const [loadingCases, setLoadingCases] = useState(true);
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
        setCaseId(rows.find((row) => row.id === (initialCase || params.get("case")))?.id ?? (rows.length === 1 ? rows[0].id : ""));
      }
    }).catch(() => { if (!controller.signal.aborted) setError("Cases could not be loaded."); })
      .finally(() => { if (!controller.signal.aborted) setLoadingCases(false); });
    window.addEventListener("afterprint", clearPrint);
    return () => {
      controller.abort();
      for (const url of printBytes.current) URL.revokeObjectURL(url);
      window.removeEventListener("afterprint", clearPrint);
      vaultSignal?.removeEventListener("abort", lock);
    };
  }, []);

  function goToStep(next: number) {
    setStep(next);
    setError("");
    setStatus("");
    setConfirmed(false);
    setSensitive(false);
    clearPrint();
  }

  useEffect(() => {
    if (step > 0) {
      stepHeading.current?.focus({ preventScroll: true });
      stepHeading.current?.scrollIntoView({ block: "start" });
    }
  }, [step]);

  const endpoint = `/cases/${caseId}/reports`;
  useEffect(() => {
    setRecords(null);
    setStep(0);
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
    goToStep(1);
    if (records && (report.selected_incident_ids.some((id) => !records.incidents.some((item) => item.id === id)) ||
      report.selected_evidence_ids.some((id) => !records.evidence.some((item) => item.id === id)))) {
      setSelection((current) => ({ ...current, incident_ids: current.incident_ids.filter((id) => records.incidents.some((item) => item.id === id)),
        evidence_ids: current.evidence_ids.filter((id) => records.evidence.some((item) => item.id === id)) }));
      setStatus("Some saved records are no longer available. Review your selection before continuing.");
    }
  }

  function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selection.incident_ids.length) { setError("Select at least one incident."); return; }
    void operate(async (current) => {
      const report = await api<Report>(reportId ? `${endpoint}/${reportId}` : endpoint,
        { ...json(selection, reportId ? "PATCH" : "POST"), signal: current });
      current.throwIfAborted();
      setReportId(report.id);
      setRecords((existing) => existing && ({ ...existing, reports: [report, ...existing.reports.filter((row) => row.id !== report.id)] }));
      const next = await api<Preview>(`${endpoint}/${report.id}/draft`, { signal: current });
      current.throwIfAborted();
      setPreview(next); setConfirmed(false); setSensitive(false);
      setStep(3);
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
      const exported = await api<Report>(`${endpoint}/${reportId}/export`, { ...json({ ...review, manifest_sha256: await sha256(bytes) }), signal: current });
      current.throwIfAborted();
      setRecords((existing) => existing && ({ ...existing, reports: existing.reports.map((row) => row.id === exported.id ? exported : row) }));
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
  const selectedAttachments = caseAttachments.filter((row) => selectedLocal.includes(row.id));
  const missingAttachments = selectedAttachments.length !== selectedLocal.length;
  const canPrint = selectedAttachments.every((item) => item.mime === "image/png" || item.mime === "image/jpeg");
  const canExport = !busy && confirmed && !missingAttachments && (!selectedLocal.length || sensitive);
  return <section className="panel phase-panel reporting-workspace">
    {confirmDialog}
    <header className="vault-row"><h1>Prepare a report</h1>{onClose && <button className="soft-button" onClick={onClose}>Close report workspace</button>}</header>
    <p>Gather your evidence into a private report and choose what to include. MEDUSA never sends a report for you.</p>
    <div className="chain-progress" aria-label="Report progress">
      <p>Step {step + 1} of {steps.length}</p>
      <progress value={step + 1} max={steps.length} aria-label="Report progress" />
      <h2 ref={stepHeading} tabIndex={-1}>{steps[step]}</h2>
      {step > 0 && <p className="chain-current-situation" data-user-content>{cases.find((item) => item.id === caseId)?.title}</p>}
    </div>
    {step !== 4 && <>
      {error && <p role="alert" className="phase-error">{error}</p>}{status && <p role="status">{status}</p>}
      {busy && <p role="status">Preparing your report. Please wait.</p>}
    </>}
    {step === 0 && <div className="phase-form">
      <p>Choose the situation you want to write about and the type of report you need.</p>
      <label>Report case<select value={caseId} disabled={busy || loadingCases} onChange={(event) => { setCaseId(event.target.value); setError(""); setStatus(""); }}>
        <option value="">Select a situation</option>{cases.map((row) => <option value={row.id} key={row.id} data-user-content>{row.title}</option>)}</select></label>
      {(loadingCases || caseId && !records && !error) && <p role="status">Loading case records...</p>}
      {!loadingCases && !cases.length && <p><Link to="/app/module/incident-log">Record an incident to get started.</Link></p>}
      {records && <>
        <label>Report template<select value={selection.template} disabled={busy} onChange={(event) => change({ ...selection, template: event.target.value })}>
          {Object.entries(templates).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <button className="button" disabled={busy} onClick={() => goToStep(1)}>Continue to incidents</button>
        {!!records.reports.length && <details><summary>Previously saved reports ({records.reports.length})</summary>
          <p>Reopen a report to use its saved selection. Your personal statement and original files must be added again.</p>
          <div className="vault-row">
            {records.reports.map((row) => <button className="soft-button" disabled={busy} key={row.id} onClick={() => openReport(row)}>
              {templates[row.destination_type as keyof typeof templates] ?? row.destination_type} · {row.status.replace(/_/g, " ")} · {row.id.slice(0, 8)}
            </button>)}
          </div>
        </details>}
        {reportId && <div className="vault-row">
          <button className="soft-button" disabled={busy} onClick={() => { setReportId(null); change(blank()); setTitle(""); setStatement(""); setSelectedLocal([]); setSensitive(false); }}>New report</button>
          <button className="soft-button" disabled={busy} onClick={() => ask({ title: "Delete this saved report?",
            description: "The saved report choices will be deleted. Your evidence and incidents are not changed.", confirmLabel: "Delete report",
            onConfirm: () => void operate(async (current) => {
              await api(`${endpoint}/${reportId}`, { method: "DELETE", signal: current });
              setRecords({ ...records, reports: records.reports.filter((row) => row.id !== reportId) });
              setReportId(null); change(blank()); setTitle(""); setStatement(""); setSelectedLocal([]); setSensitive(false);
              setStatus("Saved report deleted.");
            }) })}>Delete report</button>
        </div>}
      </>}
      <p><Link to="/app/module/legal-resources">Where and how to report</Link></p>
    </div>}
    {records && step === 1 && <div className="phase-form">
      <p>Tick the events you want to include in your report. Choose at least one.</p>
      <fieldset><legend>Incidents to include ({selection.incident_ids.length} selected)</legend>
        {!records.incidents.length && <p><Link to="/app/module/incident-log" state={{ caseId, filterCase: true }}>Add an incident to this situation first.</Link></p>}
        {records.incidents.map((item) => <label className="privacy-check" key={item.id}><input type="checkbox" checked={selection.incident_ids.includes(item.id)}
          disabled={busy || (selection.incident_ids.length >= 50 && !selection.incident_ids.includes(item.id))} onChange={(event) => change({ ...selection, incident_ids: event.target.checked ?
            [...selection.incident_ids, item.id] : selection.incident_ids.filter((id) => id !== item.id) })} />
          <span data-user-content>{item.title} · {item.occurred_at ? new Date(item.occurred_at).toLocaleString() : "Date not recorded"}</span></label>)}
      </fieldset>
      <p className="chain-situation-hint">You can include up to 50 incidents in a report.</p>
      <div className="vault-row chain-step-actions">
        <button className="soft-button" disabled={busy} onClick={() => goToStep(0)}>Back</button>
        <button className="button" disabled={busy || !selection.incident_ids.length} onClick={() => goToStep(2)}>Continue to extra details</button>
      </div>
    </div>}
    {records && step === 2 && <form className="phase-form" onSubmit={generate}>
      <p>Everything here is optional. You can continue with just the selected incidents.</p>
      <details open={selection.evidence_ids.length > 0 || undefined}><summary>Evidence references ({selection.evidence_ids.length} selected)</summary>
        <p>Include evidence codes, collection times and integrity hashes from this situation.</p>
        {!records.evidence.length && <p>No saved evidence references in this situation.</p>}
        {records.evidence.map((item) => <label className="privacy-check" key={item.id}><input type="checkbox" checked={selection.evidence_ids.includes(item.id)}
          disabled={busy || (selection.evidence_ids.length >= 50 && !selection.evidence_ids.includes(item.id))} onChange={(event) => change({ ...selection, evidence_ids: event.target.checked ?
            [...selection.evidence_ids, item.id] : selection.evidence_ids.filter((id) => id !== item.id) })} />
          {item.evidence_code} · {item.modality}</label>)}
      </details>
      <details open={selection.include_titles || selection.include_findings || selection.include_relationships || undefined}><summary>More context for your report</summary>
        <p>Choose which additional details you feel comfortable sharing. Review them before downloading.</p>
        {(["include_titles", "include_findings", "include_relationships"] as const).map((key, index) =>
          <label className="privacy-check" key={key}><input type="checkbox" disabled={busy} checked={selection[key]}
            onChange={(event) => change({ ...selection, [key]: event.target.checked })} />
            {["Include case and incident titles after identifier masking", "Include user-reviewed findings", "Include confirmed relationships"][index]}</label>)}
      </details>
      {!!caseAttachments.length && <details open={selectedLocal.length > 0 || undefined}><summary>Original files from your vault ({selectedLocal.length} selected)</summary>
        <p>Original files may contain private information or embedded metadata. Include only files you intend to disclose.</p>
        {caseAttachments.map((item) => <label className="privacy-check" key={item.id}><input type="checkbox" checked={selectedLocal.includes(item.id)}
          disabled={busy} onChange={(event) => { setSelectedLocal(event.target.checked ? [...selectedLocal, item.id] : selectedLocal.filter((id) => id !== item.id));
            setSensitive(false); setConfirmed(false); }} /><span data-user-content>{item.title} · {item.mime}</span></label>)}
      </details>}
      {!onClose && <p className="chain-situation-hint">To include original files, start a report from your unlocked Evidence Vault.</p>}
      <div className="vault-row chain-step-actions">
        <button type="button" className="soft-button" disabled={busy} onClick={() => goToStep(1)}>Back</button>
        <button className="button" disabled={busy}>Continue to personal statement</button>
      </div>
    </form>}
    {preview && step === 3 && <div className="phase-form">
      <p>Give your report a heading and tell what happened in your own words, if you feel comfortable doing so. Both fields are optional.</p>
      <label>Edit report heading<input maxLength={160} value={title} disabled={busy} placeholder={preview.draft.title}
        onChange={(event) => { setTitle(event.target.value); setConfirmed(false); }} /></label>
      <label>Personal statement (on this device)<textarea maxLength={6000} value={statement} disabled={busy} placeholder={preview.draft.statement_prompt}
        onChange={(event) => { setStatement(event.target.value); setConfirmed(false); }} /></label>
      <p className="chain-situation-hint">Your heading and statement are kept in this open page. Download the report to keep a copy before leaving.</p>
      <div className="vault-row chain-step-actions">
        <button className="soft-button" disabled={busy} onClick={() => goToStep(2)}>Back</button>
        <button className="button" disabled={busy} onClick={() => goToStep(4)}>Generate report preview</button>
      </div>
    </div>}
    {preview && step === 4 && <section aria-label="Report preview" className="phase-form">
      <p>Read through the report and check that you are comfortable with everything it includes.</p>
      <div className="report-preview-card"><DossierPreview draft={preview.draft} title={title} statement={statement} /></div>
      {!!selectedLocal.length && <fieldset><legend>Original files selected for export</legend>
        <ul>{selectedAttachments.map((item) => <li key={item.id} data-user-content>{item.title} · {item.mime}</li>)}</ul>
        {missingAttachments && <p role="alert">Some selected files are unavailable. <button type="button" className="soft-button" disabled={busy}
          onClick={() => { setSelectedLocal(selectedAttachments.map((item) => item.id)); setConfirmed(false); setSensitive(false); }}>Remove unavailable files</button></p>}
        <p>{canPrint ? "PDF includes image previews. JSON includes the original file bytes." : "Your selection contains files that require JSON export. Go back and deselect them if you prefer PDF."}</p>
        <label className="privacy-check"><input type="checkbox" checked={sensitive} disabled={busy}
          onChange={(event) => setSensitive(event.target.checked)} />I authorize including these decrypted files in this export.</label>
      </fieldset>}
      <label className="privacy-check"><input type="checkbox" checked={confirmed} disabled={busy} onChange={(event) => setConfirmed(event.target.checked)} />
        I reviewed this preview and understand its evidence limitations.</label>
      <p className="chain-situation-hint">Your downloaded or printed report may contain private information. Keep it somewhere you trust.</p>
      <div className="vault-row chain-step-actions">
        <button className="soft-button" disabled={busy} onClick={() => goToStep(3)}>Back</button>
        <button className="button" disabled={!canExport || !canPrint} onClick={() => exportReport("pdf")}>Print or save PDF</button>
        <button className="soft-button" disabled={!canExport} onClick={() => exportReport("json")}>Download JSON dossier</button>
      </div>
      {error && <p role="alert" className="phase-error">{error}</p>}
      {busy && <p role="status">Preparing your download. Please wait.</p>}
      {status && <p role="status">{status}</p>}
      {status && <div className="vault-row">
        {onClose ? <button className="soft-button" disabled={busy} onClick={onClose}>Finish and close report</button> : <Link className="soft-button" to="/app">Finish and return to dashboard</Link>}
      </div>}
      <p><Link to="/app/module/legal-resources">Where and how to report</Link></p>
    </section>}
    {print && preview && createPortal(<div className="dossier-print"><DossierPreview
      draft={preview.draft} title={title} statement={statement} attachments={print.attachments} images={print.images} /></div>, document.body)}
  </section>;
}
