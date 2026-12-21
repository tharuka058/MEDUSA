import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { ApiError, api } from "../auth/session";
import { getChoices, openOriginal, type CaseChoice, type IncidentChoice, type VaultItem } from "../vault/evidence";
import { validatedPicture } from "./imageFiles";

export type VaultAccess = { items: VaultItem[]; owner: string; vaultKey: CryptoKey; signal: AbortSignal; initialItemId?: string; onClose?: () => void };
type Model = { files_available: boolean; model_version: string; processor: string };
type Photo = { blob: Blob; name: string; caseId?: string };
type Preview = { findings: { category: string }[]; review_token: string };
type Decision = { category: string; status: "" | "accepted" | "edited" | "rejected"; replacement_category?: string };
const steps = ["Choose a photo", "Choose a situation", "Ready to check?", "Your result", "Keep a record (optional)"];
const outcomes: Record<string, { title: string; meaning: string; next: string }> = {
  model_manipulation_signal: {
    title: "This photo may have been changed",
    meaning: "MEDUSA noticed possible signs that the photo has been changed.",
    next: "Keep the original photo if you can. Check where it came from and seek a second opinion if you need one.",
  },
  model_lower_signal: {
    title: "Few signs of editing found",
    meaning: "The check found no strong signs of editing. The photo may still have been changed.",
    next: "If you are worried, check where the photo came from. You can keep it privately for later.",
  },
  model_inconclusive: {
    title: "We couldn't tell",
    meaning: "MEDUSA couldn't reach a clear answer about this photo.",
    next: "If you want, try a clearer photo of the face. You can stop here and keep the original.",
  },
};
const post = (value: unknown) => ({ method: "POST", body: JSON.stringify(value) });

export function PhotoWorkspace({ vault }: { vault?: VaultAccess }) {
  const [step, setStep] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const lifecycle = useRef<AbortController | null>(null);
  const [model, setModel] = useState<Model | null>(null);
  const [modelLoading, setModelLoading] = useState(true);
  const [cases, setCases] = useState<CaseChoice[] | null>(null);
  const [caseId, setCaseId] = useState("");
  const [incidents, setIncidents] = useState<IncidentChoice[]>([]);
  const [incidentId, setIncidentId] = useState("");
  const [incidentsLoading, setIncidentsLoading] = useState(false);
  const [newCase, setNewCase] = useState(false);
  const [newIncident, setNewIncident] = useState(false);
  const [recordTitle, setRecordTitle] = useState("");
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [photoUrl, setPhotoUrl] = useState("");
  const [approved, setApproved] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [caseError, setCaseError] = useState("");

  function loadModel(signal: AbortSignal) {
    setModelLoading(true);
    api<Model>("/advanced-detection/image-model", { signal }).then((data) => {
      if (!signal.aborted) setModel(data);
    }).catch(() => { if (!signal.aborted) setModel(null); })
      .finally(() => { if (!signal.aborted) setModelLoading(false); });
  }

  function loadCases(signal: AbortSignal) {
    setCaseError("");
    getChoices<CaseChoice>("/cases", signal).then((rows) => {
      if (signal.aborted) return;
      setCases(rows);
      setCaseId((current) => rows.some((row) => row.id === current) ? current : rows.length === 1 ? rows[0].id : "");
    }).catch(() => { if (!signal.aborted) setCaseError("We couldn't load your saved situations. Please try again."); });
  }

  useEffect(() => {
    const controller = new AbortController();
    lifecycle.current = controller;
    const lock = () => {
      controller.abort();
      setPhoto(null); setPreview(null); setDecisions([]); setApproved(false); setConfirmed(false);
    };
    vault?.signal.addEventListener("abort", lock, { once: true });
    if (vault?.signal.aborted) lock();
    else {
      loadModel(controller.signal); loadCases(controller.signal);
      const item = vault?.items.find((row) => row.entry.id === vault.initialItemId && ["image/jpeg", "image/png"].includes(row.details.mime));
      if (item) choosePhoto(undefined, item);
    }
    return () => { controller.abort(); vault?.signal.removeEventListener("abort", lock); };
  }, [vault?.signal]);

  useEffect(() => {
    setIncidents([]); setIncidentId("");
    if (!caseId) { setIncidentsLoading(false); return; }
    const controller = new AbortController();
    setIncidentsLoading(true);
    getChoices<IncidentChoice>(`/cases/${caseId}/incidents`, controller.signal).then((rows) => {
      if (!controller.signal.aborted) setIncidents(rows);
    }).catch(() => { if (!controller.signal.aborted) setError("We couldn't load your saved events. Please try again."); })
      .finally(() => { if (!controller.signal.aborted) setIncidentsLoading(false); });
    return () => controller.abort();
  }, [caseId]);

  useEffect(() => {
    if (!photo) { setPhotoUrl(""); return; }
    const url = URL.createObjectURL(photo.blob);
    setPhotoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  useEffect(() => {
    if (step > 0) { heading.current?.focus({ preventScroll: true }); heading.current?.scrollIntoView({ block: "start" }); }
  }, [step]);

  function go(next: number) { setStep(next); setError(""); setApproved(false); setConfirmed(false); }
  async function operate(work: (signal: AbortSignal) => Promise<void>) {
    const signal = lifecycle.current?.signal;
    if (!signal || signal.aborted || busy) return;
    setBusy(true); setError("");
    try { await work(signal); }
    catch (failure) {
      if (signal.aborted) return;
      if (failure instanceof ApiError) {
        if (failure.status === 401) setError("Please sign in again to continue.");
        else if (failure.status === 403 || failure.status === 404) setError("This saved situation may be unavailable. Go back and choose another one.");
        else if (failure.status === 429) setError("MEDUSA is busy right now. Wait a little and try again.");
        else if (step === 2 && [400, 413, 415].includes(failure.status)) setError("We could not check this photo. Try a clear, still JPG or PNG photo under 5 MB.");
        else if (step === 4 && failure.status === 400) setError("This result may have expired. Return to the result and check the photo again.");
        else setError("MEDUSA couldn't complete this step. Please try again.");
      } else if (failure instanceof TypeError) setError("We couldn't connect to MEDUSA. Check your connection and try again.");
      else setError(failure instanceof Error ? failure.message : "Please try again.");
    }
    finally { if (!signal.aborted) setBusy(false); }
  }

  function choosePhoto(file: File | undefined, vaultItem?: VaultItem) {
    setPhoto(null); setApproved(false); setError("");
    if (!file && !vaultItem) return;
    void operate(async (signal) => {
      const original = file ?? (vault && vaultItem ? (await openOriginal(vault.owner, vault.vaultKey, vaultItem, vault.signal)).blob : null);
      if (!original) throw new Error("Choose a photo first.");
      if (original.size > 5 * 1024 * 1024) throw new Error("That photo is too large. Choose a smaller photo (up to 5 MB).");
      const blob = await validatedPicture(original).catch(() => { throw new Error("We couldn't open that file. Choose a JPG or PNG photo."); });
      const decoded = await createImageBitmap(blob).catch(() => { throw new Error("This file could not be opened as a photo."); });
      try {
        if (Math.min(decoded.width, decoded.height) < 64 || decoded.width * decoded.height > 12_000_000) {
          throw new Error("That photo is too small or too large to check. Try a clear photo of one face at a different size.");
        }
        signal.throwIfAborted();
        const linkedCase = vaultItem?.details.caseId ?? undefined;
        setPhoto({ blob, name: vaultItem?.details.title ?? file!.name, caseId: linkedCase });
        if (linkedCase) setCaseId(linkedCase);
      } finally { decoded.close(); }
    });
  }

  function createRecord(event: FormEvent<HTMLFormElement>, kind: "case" | "incident") {
    event.preventDefault();
    const title = recordTitle.trim();
    if (!title) return;
    void operate(async (signal) => {
      if (kind === "case") {
        const created = await api<CaseChoice>("/cases", { ...post({ title }), signal });
        signal.throwIfAborted();
        setCases((rows) => [created, ...(rows ?? []).filter((row) => row.id !== created.id)]);
        setCaseId(created.id); setNewCase(false);
      } else {
        const created = await api<IncidentChoice>(`/cases/${caseId}/incidents`, { ...post({ title, incident_type: "other" }), signal });
        signal.throwIfAborted();
        setIncidents((rows) => [created, ...rows]); setIncidentId(created.id); setNewIncident(false);
      }
      setRecordTitle("");
    });
  }

  function check() {
    if (!photo || !caseId || !approved || !model?.files_available) return;
    void operate(async (signal) => {
      const receipt = await api<{ id: string }>("/consent", { ...post({ case_id: caseId, scope: "ai_image_screening",
        purpose: "Run one approved face-image screening request on the MEDUSA backend CPU.", provider_disclosed: "medusa_cpu_image",
        policy_version: "advanced-detection-v1", granted: true }), signal });
      signal.throwIfAborted();
      const result = await api<Preview>(`/cases/${caseId}/advanced-detection/image?consent_receipt_id=${receipt.id}&approved=yes`, {
        method: "POST", headers: { "Content-Type": photo.blob.type }, body: photo.blob, signal,
      });
      signal.throwIfAborted();
      setPreview(result); setDecisions(result.findings.map((item) => ({ category: item.category, status: "" })));
      setPhoto(null); setSaved(false); go(3);
    });
  }

  function save() {
    if (!preview || !incidentId || !confirmed || decisions.some((row) => !row.status || (row.status === "edited" && !row.replacement_category))) return;
    void operate(async (signal) => {
      await api(`/cases/${caseId}/advanced-detection/reviews`, { ...post({ review_token: preview.review_token, incident_id: incidentId, decisions }), signal });
      signal.throwIfAborted(); setSaved(true);
    });
  }

  function startAgain() {
    setPhoto(null); setPreview(null); setDecisions([]); setSaved(false); setNewCase(false); setNewIncident(false); setRecordTitle(""); go(0);
  }

  const ownedCase = cases?.find((row) => row.id === caseId);
  const eligibleVaultImages = vault?.items.filter((item) => ["image/jpeg", "image/png"].includes(item.details.mime)) ?? [];
  const photoPreview = photo && photoUrl && <figure className="photo-check-preview"><img src={photoUrl} alt="Selected photo preview" />
    <figcaption><span data-user-content>{photo.name}</span></figcaption></figure>;
  return <section className="panel phase-panel reporting-workspace photo-workspace">
    <div className="vault-row"><h1>Check a photo</h1>{vault?.onClose && <button className="soft-button" onClick={vault.onClose}>Close photo check</button>}</div>
    <p>Worried someone has edited a photo of you? MEDUSA can help you look for possible signs of changes.</p>
    <div className="chain-progress" aria-label="Photo check progress">
      <p>Step {step + 1} of {steps.length}</p><progress value={step + 1} max={steps.length} aria-label="Photo check progress" />
      <h2 ref={heading} tabIndex={-1}>{steps[step]}</h2>
    </div>
    {error && <p role="alert" className="phase-error">{error}</p>}
    {busy && <p role="status">{step === 2 ? "Checking your photo. This may take a moment..." : "Please wait..."}</p>}
    {step === 0 && <div className="phase-form">
      <p>Choose a clear photo showing one face. Use a JPG or PNG photo under 5 MB.</p>
      <p role="status">{modelLoading ? "Getting the photo check ready..." : model?.files_available ? "Ready to check a photo" : "Photo check is unavailable right now"}</p>
      {!modelLoading && !model?.files_available && <button className="soft-button" onClick={() => { const signal = lifecycle.current?.signal; if (signal) loadModel(signal); }}>Try again</button>}
      <label>Choose a photo from your device<input ref={fileInput} name="image" type="file" accept="image/png,image/jpeg" disabled={busy} onChange={(event) => choosePhoto(event.target.files?.[0])} /></label>
      {vault ? <label>Choose a saved photo<select disabled={busy} value="" onChange={(event) => choosePhoto(undefined, eligibleVaultImages.find((item) => item.entry.id === event.target.value))}>
        <option value="">Choose a saved photo</option>{eligibleVaultImages.map((item) => <option key={item.entry.id} value={item.entry.id} data-user-content>{item.details.title}</option>)}
      </select></label> : <p>You can also check a photo you saved in your <Link to="/app/vault">Evidence Vault</Link>.</p>}
      {photoPreview}
      {photo && <button className="soft-button" disabled={busy} onClick={() => { setPhoto(null); setError(""); if (fileInput.current) fileInput.current.value = ""; }}>Remove selected photo</button>}
      <p className="chain-situation-hint">Your photo stays with you until you give permission to check it.</p>
      <button className="button" disabled={busy || !photo || !model?.files_available} onClick={() => go(1)}>Next</button>
    </div>}
    {step === 1 && <div className="phase-form">
      <p>Choose a situation you have already recorded, or give this one a short name. MEDUSA will record your permission to check the photo here.</p>
      {caseError && <><p role="alert">{caseError}</p><button className="soft-button" onClick={() => { const signal = lifecycle.current?.signal; if (signal) loadCases(signal); }}>Try again</button></>}
      {!cases && !caseError && <p role="status">Loading your situations...</p>}
      <label>Your situation<select value={caseId} disabled={busy || !cases || !!photo?.caseId} onChange={(event) => { setCaseId(event.target.value); setNewCase(false); }}>
        <option value="">Choose a situation</option>{cases?.map((item) => <option key={item.id} value={item.id} data-user-content>{item.title}</option>)}
      </select></label>
      {!photo?.caseId && <>
        {!newCase ? <button className="soft-button" disabled={busy || !cases} onClick={() => { setRecordTitle(""); setNewCase(true); }}>Create a new situation</button> : <form className="phase-form" onSubmit={(event) => createRecord(event, "case")}>
          <label>Situation name<input value={recordTitle} onChange={(event) => setRecordTitle(event.target.value)} maxLength={160} required disabled={busy} placeholder="For example, A photo I received" /></label>
          <div className="vault-row"><button className="button" disabled={busy || !recordTitle.trim()}>Create situation</button><button className="soft-button" type="button" disabled={busy} onClick={() => setNewCase(false)}>Cancel</button></div>
        </form>}
      </>}
      {photo?.caseId && !ownedCase && cases && <p role="alert">We couldn't find the situation for this saved photo. Go back and choose another photo.</p>}
      <div className="vault-row chain-step-actions"><button className="soft-button" disabled={busy} onClick={() => go(0)}>Back</button>
        <button className="button" disabled={busy || !ownedCase || newCase} onClick={() => go(2)}>Next</button></div>
    </div>}
    {step === 2 && <div className="phase-form">
      {photoPreview}
      <p>MEDUSA will receive your photo and any details saved inside it, such as when or where it was taken. Your photo is deleted from MEDUSA after the check.</p>
      <p>The check may be wrong. You can stop here if you prefer.</p>
      <label className="privacy-check"><input type="checkbox" checked={approved} disabled={busy} onChange={(event) => setApproved(event.target.checked)} />I give MEDUSA permission to check this photo.</label>
      <div className="vault-row chain-step-actions"><button className="soft-button" disabled={busy} onClick={() => go(1)}>Back</button>
        <button className="button" disabled={busy || !approved || !photo} onClick={check}>Check photo</button></div>
    </div>}
    {step === 3 && preview && <section aria-label="Analysis findings" className="phase-form">
      {preview.findings.map((item) => <article className="analysis-finding photo-result" key={item.category} aria-label="Image assessment result" role="status">
        <h3>{outcomes[item.category]?.title ?? "We couldn't tell"}</h3>
        <p>{outcomes[item.category]?.meaning ?? "We couldn't reach a clear answer."}</p>
        <h4>What you can do next</h4><p>{outcomes[item.category]?.next ?? "You can keep the original and check again later."}</p>
      </article>)}
      {!preview.findings.length && <p>We couldn't reach a clear answer about this photo.</p>}
      <p className="vault-privacy-note">This check can make mistakes. A result cannot prove that a photo is real or fake. You know your situation best.</p>
      <details><summary>What does this result mean?</summary>
        <p>MEDUSA looks for signs that the face in a photo may have been changed. Some changes are hard to spot, so the result may be uncertain.</p>
      </details>
      <p>Your photo has been cleared from this check. You can keep a record of this result if you wish.</p>
      <div className="vault-row"><button className="button" onClick={startAgain}>Check another photo</button>
        {!!preview.findings.length && <button className="soft-button" onClick={() => go(4)}>Keep a record</button>}
        <Link className="soft-button" to="/app/vault">Open Evidence Vault</Link></div>
    </section>}
    {step === 4 && preview && <div className="phase-form">
      {saved ? <><p role="status">Saved to your situation.</p><div className="vault-row"><Link className="button" to={`/app/attack-chain?case=${caseId}`}>See related incidents</Link><button className="soft-button" onClick={startAgain}>Check another photo</button></div></> : <>
        <p>Choose what you want to keep from this check and which event it belongs to. MEDUSA saves your choices and a record of the check. Your photo is not saved here.</p>
        {preview.findings.map((item, index) => <div key={item.category}>
          <label>What would you like to keep?<select value={decisions[index].status} disabled={busy} onChange={(event) => {
            const status = event.target.value as Decision["status"]; setConfirmed(false);
            setDecisions((rows) => rows.map((row, i) => i === index ? { category: row.category, status } : row));
          }}><option value="">Choose an answer</option><option value="accepted">Keep this result</option><option value="rejected">Leave this result out</option><option value="edited">Choose a different description</option></select></label>
          {decisions[index].status === "edited" && <label>How would you describe the result?<select value={decisions[index].replacement_category ?? ""} disabled={busy} onChange={(event) => {
            setConfirmed(false); setDecisions((rows) => rows.map((row, i) => i === index ? { ...row, replacement_category: event.target.value } : row));
          }}><option value="">Choose a description</option>{Object.entries(outcomes).filter(([key]) => key !== item.category).map(([key, outcome]) => <option key={key} value={key}>{outcome.title}</option>)}</select></label>}
        </div>)}
        <label>Which event does this belong to?<select value={incidentId} disabled={busy || incidentsLoading} onChange={(event) => { setIncidentId(event.target.value); setConfirmed(false); }}><option value="">Choose an event</option>
          {incidents.map((item) => <option key={item.id} value={item.id} data-user-content>{item.title}</option>)}</select></label>
        {!newIncident ? <button className="soft-button" disabled={busy || incidentsLoading} onClick={() => { setRecordTitle(""); setNewIncident(true); }}>Record a new event</button> : <form className="phase-form" onSubmit={(event) => createRecord(event, "incident")}>
          <label>What happened?<input value={recordTitle} onChange={(event) => setRecordTitle(event.target.value)} maxLength={180} required disabled={busy} placeholder="For example, Received an altered photo" /></label>
          <div className="vault-row"><button className="button" disabled={busy || !recordTitle.trim()}>Save event</button><button className="soft-button" type="button" disabled={busy} onClick={() => setNewIncident(false)}>Cancel</button></div>
        </form>}
        <label className="privacy-check"><input type="checkbox" checked={confirmed} disabled={busy} onChange={(event) => setConfirmed(event.target.checked)} />I want to save my choices to this event.</label>
        <div className="vault-row chain-step-actions"><button className="soft-button" disabled={busy} onClick={() => go(3)}>Back</button><button className="button" disabled={busy || newIncident || !incidentId || !confirmed || decisions.some((row) => !row.status || (row.status === "edited" && !row.replacement_category))} onClick={save}>Save my choices</button></div>
      </>}
    </div>}
  </section>;
}
