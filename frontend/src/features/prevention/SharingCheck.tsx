import { useEffect, useRef, useState } from "react";
import { api } from "../auth/session";
import { useOnline } from "../offline/network";
import { download, validateBytes, validateFile } from "../vault/files";
import { VAULT_LOCK_EVENT } from "../vault/privacy";
import { SafeShare } from "../vault/SafeShare";
import { categories, inspectImage, inspectText, type Finding, type Kind } from "./inspection";

type Mode = "text" | "photo";
type Counts = Partial<Record<Kind, number>>;
const steps = ["What are you sharing?", "Add what you want to share", "Review private details", "Make a copy"];

export function Firewall({ localOnly = false }: { localOnly?: boolean }) {
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState<Mode | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [findings, setFindings] = useState<Finding[]>([]);
  const [dismissed, setDismissed] = useState<number[]>([]);
  const [copy, setCopy] = useState("");
  const [metadata, setMetadata] = useState<string[]>([]);
  const [image, setImage] = useState<Blob | null>(null);
  const [imageName, setImageName] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [otherCounts, setOtherCounts] = useState<Counts>({});
  const [approval, setApproval] = useState(false);
  const [busy, setBusy] = useState(false);
  const generation = useRef(new AbortController());
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const online = useOnline();

  function clearContent() {
    setText(""); setFindings([]); setDismissed([]); setCopy("");
    setMetadata([]); setImage(null); setImageName(""); setApproval(false); setStatus(""); setError("");
    if (fileInput.current) fileInput.current.value = "";
  }

  function clearAll() {
    generation.current.abort();
    generation.current = new AbortController();
    clearContent(); setOtherCounts({}); setMode(null); setStep(0); setBusy(false);
  }

  useEffect(() => {
    generation.current = new AbortController();
    window.addEventListener(VAULT_LOCK_EVENT, clearAll);
    return () => { generation.current.abort(); window.removeEventListener(VAULT_LOCK_EVENT, clearAll); };
  }, []);

  useEffect(() => {
    if (!image) { setImageUrl(""); return; }
    const url = URL.createObjectURL(image);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);

  useEffect(() => {
    if (step > 0) { heading.current?.focus({ preventScroll: true }); heading.current?.scrollIntoView({ block: "start" }); }
  }, [step]);

  function go(next: number) { setStep(next); setError(""); setStatus(""); setApproval(false); }

  const currentCounts: Counts = {};
  if (mode === "text") {
    for (const match of findings) {
      if (!dismissed.includes(match.start)) currentCounts[match.kind] = (currentCounts[match.kind] ?? 0) + 1;
    }
  } else if (mode === "photo" && metadata.length) currentCounts.metadata = metadata.length;
  const summaryCounts = { ...otherCounts, ...currentCounts };

  function selectMode(next: Mode, keepCounts = false) {
    const previous = keepCounts ? currentCounts : {};
    clearAll();
    setOtherCounts(previous); setMode(next); setStep(1);
  }

  function removePhoto() {
    setImage(null); setImageName(""); setMetadata([]); setError("");
    if (fileInput.current) fileInput.current.value = "";
  }

  async function choose(file: File) {
    const signal = generation.current.signal;
    setError(""); setMetadata([]); setImage(null); setImageName(""); setApproval(false); setBusy(true);
    try {
      const mime = validateFile(file);
      if (mime !== "image/png" && mime !== "image/jpeg") throw new Error();
      const bytes = await file.arrayBuffer();
      signal.throwIfAborted();
      validateBytes(bytes, mime);
      const blob = new Blob([bytes], { type: mime });
      const decoded = await createImageBitmap(blob);
      decoded.close();
      signal.throwIfAborted();
      setMetadata(inspectImage(bytes, mime)); setImage(blob); setImageName(file.name);
    } catch { if (!signal.aborted) setError("We couldn't open that photo. Choose a JPG or PNG photo under 20 MB."); }
    finally { if (!signal.aborted) setBusy(false); }
  }

  function checkText() {
    if (!text.trim()) return;
    setFindings(inspectText(text)); setDismissed([]); go(2);
  }

  function makeTextCopy() {
    let end = 0;
    let next = "";
    for (const match of findings) {
      next += text.slice(end, match.start);
      next += dismissed.includes(match.start) ? text.slice(match.start, match.end) : "[hidden]";
      end = match.end;
    }
    setCopy(next + text.slice(end)); go(3);
  }

  async function copyText() {
    const signal = generation.current.signal;
    setError(""); setStatus("");
    try {
      await navigator.clipboard.writeText(copy);
      if (!signal.aborted) setStatus("Text copied. You can paste it wherever you choose.");
    } catch { if (!signal.aborted) setError("We couldn't copy the text. Select the text yourself or download a copy."); }
  }

  async function saveSummary() {
    const signal = generation.current.signal;
    if (localOnly || !online || !approval || busy) return;
    setBusy(true); setError(""); setStatus("");
    try {
      await api("/prevention/assessment", { method: "PATCH", body: JSON.stringify({ counts: summaryCounts, approved: true }), signal });
      if (!signal.aborted) { setApproval(false); setStatus("Your check summary is saved."); }
    } catch { if (!signal.aborted) setError("We couldn't save the summary. Your copy is still available here."); }
    finally { if (!signal.aborted) setBusy(false); }
  }

  let end = 0;
  const highlighted = findings.map((match) => {
    const before = text.slice(end, match.start);
    const value = text.slice(match.start, match.end);
    end = match.end;
    return <span key={match.start}>{before}{dismissed.includes(match.start) ? value : <mark>{value}</mark>}</span>;
  });
  return <div className="page reporting-workspace sharing-check"><h1>Check before sharing</h1>
    <p>Before you share a post or photo, take a moment to check for private details. Your text and photos stay on this device.</p>
    <div className="chain-progress" aria-label="Sharing check progress">
      <p>Step {step + 1} of {steps.length}</p><progress value={step + 1} max={steps.length} aria-label="Sharing check progress" />
      <h2 ref={heading} tabIndex={-1}>{steps[step]}</h2>
    </div>
    {step !== 3 && error && <p role="alert" className="phase-error">{error}</p>}
    {step !== 3 && status && <p role="status">{status}</p>}
    {step === 0 && <section className="panel phase-panel sharing-choices">
      <div className="sharing-choice"><h3>A message or post</h3><p>Look for phone numbers, names of accounts, addresses and other private details in text.</p>
        <button className="button" onClick={() => selectMode("text")}>Check text</button></div>
      <div className="sharing-choice"><h3>A photo</h3><p>Look for hidden information and cover anything in the photo you want to keep private.</p>
        <button className="button" onClick={() => selectMode("photo")}>Check a photo</button></div>
    </section>}
    {step === 1 && <section className="panel phase-panel phase-form">
      {mode === "text" ? <>
        <label>Paste what you plan to share<textarea rows={6} maxLength={16000} value={text}
          placeholder="Paste a message, post or profile description" onChange={(event) => { setText(event.target.value); setFindings([]); setCopy(""); setError(""); }} /></label>
        <p className="chain-situation-hint">Your text will be checked here, on your device.</p>
        <div className="vault-row chain-step-actions"><button className="soft-button" onClick={clearAll}>Back</button>
          <button className="button" disabled={!text.trim()} onClick={checkText}>Check text</button></div>
      </> : <>
        <label>Choose a photo from your device<input ref={fileInput} type="file" accept=".png,.jpg,.jpeg" disabled={busy}
          onChange={(event) => { const file = event.target.files?.[0]; if (file) void choose(file); }} /></label>
        <p>Choose a JPG or PNG photo up to 20 MB.</p>
        {image && imageUrl && <figure className="photo-check-preview"><img src={imageUrl} alt="Selected photo preview" /><figcaption data-user-content>{imageName}</figcaption></figure>}
        {image && <button className="soft-button" disabled={busy} onClick={removePhoto}>Remove selected photo</button>}
        <div className="vault-row chain-step-actions"><button className="soft-button" disabled={busy} onClick={clearAll}>Back</button>
          <button className="button" disabled={busy || !image} onClick={() => go(2)}>Check photo</button></div>
      </>}
      {busy && <p role="status">Opening your photo...</p>}
    </section>}
    {step === 2 && <section className="panel phase-panel phase-form" aria-label="Review private details">
      {mode === "text" ? <>
        <p>{findings.length ? "MEDUSA highlighted details you may want to hide before sharing." : "No obvious private details were found. Read through your text yourself as the check can miss things."}</p>
        <div className="inspection-preview" data-user-content>{highlighted}{text.slice(end)}</div>
        {findings.length > 0 && <><p>Leave checked the details you want to hide in your copy.</p>
          <ul className="phase-list sharing-findings">{findings.map((match) => <li key={match.start}>
            <label className="privacy-check"><input type="checkbox" checked={!dismissed.includes(match.start)} onChange={(event) => {
              setDismissed((current) => event.target.checked ? current.filter((index) => index !== match.start) : [...current, match.start]);
              setApproval(false);
            }} /><span>{categories[match.kind]} <span data-user-content>{text.slice(match.start, match.end)}</span></span></label>
          </li>)}</ul></>}
        <div className="vault-row chain-step-actions"><button className="soft-button" onClick={() => go(1)}>Back</button><button className="button" onClick={makeTextCopy}>Make a text copy</button></div>
      </> : <>
        {image && imageUrl && <figure className="photo-check-preview"><img src={imageUrl} alt="Selected photo preview" /><figcaption data-user-content>{imageName}</figcaption></figure>}
        {metadata.length ? <><h3>Hidden details found in this photo</h3><ul className="phase-list">{metadata.map((item) => <li className="analysis-finding" key={item}>{item}</li>)}</ul></> : <p>No known hidden details were found. Look at the photo itself before sharing it.</p>}
        <p>Check for faces, names, locations or anything in the background you want to keep private. You can cover these in a new copy.</p>
        <div className="vault-row chain-step-actions"><button className="soft-button" onClick={() => go(1)}>Back</button><button className="button" onClick={() => go(3)}>Make a photo copy</button></div>
      </>}
    </section>}
    {step === 3 && <>
      {mode === "text" ? <section className="panel phase-panel phase-form">
        <p>Read through your copy and change anything else you want to keep private. Your original text stays as you entered it.</p>
        <label>Your text copy<textarea rows={6} value={copy} onChange={(event) => { setCopy(event.target.value); setStatus(""); setError(""); }} /></label>
        <p className="vault-privacy-note">Only share details you are comfortable with others seeing. The check can miss some private information.</p>
        <div className="vault-row"><button className="button" disabled={!copy.trim()} onClick={() => void copyText()}>Copy text</button>
          <button className="soft-button" disabled={!copy.trim()} onClick={() => { download(new Blob([copy], { type: "text/plain;charset=utf-8" }), "medusa-text-copy.txt"); setStatus("Your text copy is downloaded."); }}>Download text copy</button></div>
      </section> : image && <SafeShare original={image} signal={generation.current.signal} onClose={() => go(2)} />}
      {!localOnly && <details className="panel phase-panel"><summary>Save a check summary (optional)</summary>
        <p>Save only how many private details were found in this check. Your text and photos stay on this device. This replaces your previous summary.</p>
        {!online && <p>You can save your summary when you are online.</p>}
        <label className="privacy-check"><input type="checkbox" checked={approval} disabled={busy || !online} onChange={(event) => setApproval(event.target.checked)} />I want to save this summary to my account.</label>
        <button className="soft-button" disabled={!approval || busy || !online} onClick={() => void saveSummary()}>Save summary</button>
      </details>}
      {error && <p role="alert" className="phase-error">{error}</p>}
      {status && <p role="status">{status}</p>}
      <div className="vault-row chain-step-actions">
        {mode === "text" && <button className="soft-button" disabled={busy} onClick={() => go(2)}>Back</button>}
        <button className="soft-button" disabled={busy} onClick={() => selectMode(mode === "text" ? "photo" : "text", true)}>{mode === "text" ? "Check a photo too" : "Check text too"}</button>
        <button className="button" disabled={busy} onClick={clearAll}>Finish and clear</button>
      </div>
    </>}
  </div>;
}
