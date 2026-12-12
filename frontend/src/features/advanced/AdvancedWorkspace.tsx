import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api } from "../auth/session";
import { getChoices, openOriginal, type CaseChoice, type IncidentChoice, type VaultItem } from "../vault/evidence";
import { validateBytes } from "../vault/files";

type Mode = "image" | "profile" | "conversation";
type Preview = { model_version: string; provider: string; findings: { category: string; messages: number[]; explanation: string }[];
  review_token: string };
type Decision = { category: string; status: "accepted" | "edited" | "rejected"; replacement_category?: string };
type VaultAccess = { items: VaultItem[]; owner: string; vaultKey: CryptoKey; signal: AbortSignal };
type Model = { files_available: boolean; model_version: string; processor: string };
const headings = { image: "Deepfake Scan", profile: "Impersonation Watch", conversation: "Conversation patterns" };
const corrections: Record<Mode, string[]> = {
  image: ["model_manipulation_signal", "model_lower_signal", "model_inconclusive"],
  profile: ["similar_handle", "profile_difference", "copied_image_report", "identity_misuse_report",
    "repeated_contact_report", "payment_or_private_request", "similar_image"],
  conversation: ["pressure_after_refusal", "private_photo_request", "secrecy_request", "isolation_cue",
    "emotional_pressure", "threat_or_blackmail"],
};
const words = (value: string) => value.replace(/_/g, " ");
const post = (value: unknown) => ({ method: "POST", body: JSON.stringify(value) });
const imageOutcomes: Record<string, { title: string; next: string }> = {
  model_manipulation_signal: {
    title: "Possible manipulation detected",
    next: "Keep the original and check its source. Consider independent expert review before relying on this result.",
  },
  model_lower_signal: {
    title: "Lower manipulation signal — authenticity unverified",
    next: "Check the original source and surrounding context. A low model signal can still miss a deepfake.",
  },
  model_inconclusive: {
    title: "Inconclusive",
    next: "If available, try an original, clearer face crop. Preserve the current file and seek independent review if the decision matters.",
  },
};

async function validatedPicture(blob: Blob) {
  if (!blob.size || blob.size > 5 * 1024 * 1024) throw new Error("Choose a PNG or JPEG of 5 MiB or smaller.");
  const bytes = await blob.arrayBuffer();
  const prefix = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  const mime = prefix[0] === 137 && prefix[1] === 80 ? "image/png" :
    prefix[0] === 255 && prefix[1] === 216 ? "image/jpeg" : null;
  if (!mime) throw new Error("Choose a PNG or JPEG.");
  validateBytes(bytes, mime);
  return new Blob([bytes], { type: mime });
}

async function differenceHash(blob: Blob) {
  const image = await createImageBitmap(blob);
  try {
    if (image.width * image.height > 12_000_000) throw new Error("Choose an image of 12 megapixels or less.");
    const canvas = document.createElement("canvas");
    canvas.width = 9; canvas.height = 8;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Image comparison is unavailable in this browser.");
    context.drawImage(image, 0, 0, 9, 8);
    const data = context.getImageData(0, 0, 9, 8).data;
    const luminance = (index: number) => data[index] * 299 + data[index + 1] * 587 + data[index + 2] * 114;
    const bits = Array.from({ length: 64 }, (_, bit) => {
      const index = (Math.floor(bit / 8) * 9 + bit % 8) * 4;
      return luminance(index) > luminance(index + 4);
    });
    return { bits, width: image.width, height: image.height };
  } finally { image.close(); }
}

async function similarPictures(first: File, second: File) {
  const [a, b] = await Promise.all([validatedPicture(first), validatedPicture(second)]);
  const [aDigest, bDigest] = await Promise.all([a.arrayBuffer().then((bytes) => crypto.subtle.digest("SHA-256", bytes)),
    b.arrayBuffer().then((bytes) => crypto.subtle.digest("SHA-256", bytes))]);
  const referenceDigest = new Uint8Array(bDigest);
  if (new Uint8Array(aDigest).every((byte, index) => byte === referenceDigest[index])) return true;
  const [left, right] = await Promise.all([differenceHash(a), differenceHash(b)]);
  const informative = (bits: boolean[]) => bits.filter(Boolean).length > 5 && bits.filter((bit) => !bit).length > 5;
  return informative(left.bits) && informative(right.bits) &&
    Math.abs(left.width / left.height - right.width / right.height) < .15 &&
    left.bits.filter((bit, index) => bit !== right.bits[index]).length <= 4;
}

export function AdvancedWorkspace({ mode, vault }: { mode: Mode; vault?: VaultAccess }) {
  const [cases, setCases] = useState<CaseChoice[] | null>(null);
  const [caseId, selectCase] = useState("");
  const [incidents, setIncidents] = useState<IncidentChoice[]>([]);
  const [incidentId, selectIncident] = useState("");
  const [model, setModel] = useState<Model | null>(null);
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
    if (mode === "image") api<Model>("/advanced-detection/image-model", { signal: request.signal }).then(setModel)
      .catch(() => { if (!request.signal.aborted) setAlert("Image model availability could not be checked."); });
    return () => request.abort();
  }, [mode]);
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
    const signal = vault?.signal;
    const value = (key: string) => String(fields.get(key) ?? "").trim();
    try {
      if (!caseId || !approved) throw new Error("Select a case and approve the specified processing first.");
      let data: Record<string, unknown> = {};
      let image: Blob | undefined;
      if (mode === "image") {
        const item = vault?.items.find((row) => row.entry.id === value("vault_item") && row.details.caseId === caseId);
        const file = fields.get("image");
        if (vault && item) image = await validatedPicture((await openOriginal(vault.owner, vault.vaultKey, item, vault.signal)).blob);
        else if (file instanceof File && file.size) image = await validatedPicture(file);
        else throw new Error("Choose an image file or a vault image linked to this case.");
      } else if (mode === "profile") {
        const names = ["username", "reference_username", "display_name", "reference_display_name",
          "description", "reference_description", "request_text"];
        data = Object.fromEntries(names.map((name) => [name, value(name)]));
        if (value("profile_url")) data.profile_url = value("profile_url");
        for (const name of ["reports_copied_image", "reports_impersonation", "reports_repeated_contact"]) data[name] = fields.has(name);
        const first = fields.get("profile_image"), second = fields.get("reference_image");
        if (first instanceof File && second instanceof File && first.size && second.size) data.similar_image = await similarPictures(first, second);
        else if ((first instanceof File && first.size) || (second instanceof File && second.size)) throw new Error("Provide both images to compare them.");
      } else {
        data = { language: value("language"), messages: value("messages").split(/\r?\n/).filter((line) => line.trim()).map((line) => {
          const parts = /^\s*([AB]):\s*(.+)$/i.exec(line);
          if (!parts) throw new Error("Start each message with A: or B: on its own line.");
          return { speaker: parts[1].toUpperCase(), text: parts[2] };
        }) };
      }
      signal?.throwIfAborted();
      const receipt = await api<{ id: string }>("/consent", { ...post({
        case_id: caseId, scope: mode === "image" ? "ai_image_screening" : "ai_text_analysis",
        purpose: mode === "image" ? "Run one approved face-image screening request on the MEDUSA backend CPU."
          : "Run approved advanced detection rules on the MEDUSA backend.",
        provider_disclosed: mode === "image" ? "medusa_cpu_image" : "medusa_pattern_rules",
        policy_version: "advanced-detection-v1", granted: true,
      }), signal });
      signal?.throwIfAborted();
      const result = image ? await api<Preview>(`${endpoint}/image?consent_receipt_id=${receipt.id}&approved=yes`,
        { method: "POST", headers: { "Content-Type": image.type }, body: image, signal }) :
        await api<Preview>(`${endpoint}/${mode}`, { ...post({ ...data, consent_receipt_id: receipt.id, approved: true }), signal });
      signal?.throwIfAborted();
      setPreview(result);
      setDecisions(result.findings.map((item) => ({ category: item.category, status: "rejected" })));
      form.reset();
    } catch (error) { if (!signal?.aborted) setAlert(error instanceof Error ? error.message : "Analysis could not be completed."); }
    finally { if (!signal?.aborted) setBusy(false); }
  }
  async function save() {
    if (!preview || !incidentId || !confirmed) return;
    setBusy(true); setAlert("");
    try {
      const result = await api<{ id: string }>(`${endpoint}/reviews`, {
        ...post({ review_token: preview.review_token, incident_id: incidentId, decisions }), signal: vault?.signal,
      });
      setSavedId(result.id); setStatus("Review saved to the case graph.");
    } catch (error) { if (!vault?.signal.aborted) setAlert(error instanceof Error ? error.message : "Review could not be saved."); }
    finally { setBusy(false); }
  }
  return <section className="panel phase-panel reporting-workspace">
    <h1>{headings[mode]}</h1>
    <nav aria-label="Advanced detection">
      <Link to="/app/module/deepfake-scan">Face-image screening</Link>{" · "}
      <Link to="/app/module/impersonation-watch">Profile assessment</Link>{" · "}
      <Link to="/app/module/conversation-patterns">Conversation assessment</Link>
    </nav>
    {mode === "image" ? <><p>Experimental trained-model screening for a single cropped face image. Use a still PNG or JPEG.
      MEDUSA processes the approved image, including any embedded metadata, in memory on its own backend. Image bytes are discarded after processing.
      This model can miss manipulation or flag an ordinary image. Its result cannot establish authenticity and does not assess general AI-generated images, video or audio.</p>
      <ol aria-label="Image screening steps">
        <li>Select a case and a clear crop of one face, at least 64 pixels per side, up to 12 megapixels and 5 MiB.</li>
        <li>Approve the upload and run the scan. The model checks the original and a mirrored view.</li>
        <li>Read the result and limitations, then choose whether to save your review to an incident.</li>
      </ol>
      <p role="status">{model ? `${model.model_version} · ${model.files_available ? "Model files configured" : "Model unavailable"}` : "Checking image model…"}</p></> :
      <p>Experimental rules highlight observable patterns. Review context before acting. Findings cannot establish identity, age, motives or criminal conduct.
        {" "}{mode === "profile" ? "Image comparison happens on this device and compares layouts only. A similar image or name cannot identify an operator."
          : "Sinhala, Tamil, Singlish, Tanglish and mixed-language phrase coverage is experimental."}</p>}
    <label>Analysis case<select value={caseId} disabled={busy} onChange={(event) => { selectCase(event.target.value); reset(); }}>
      <option value="">Choose a case</option>{cases?.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
    </select></label>
    {cases?.length === 0 && <p><Link to="/app">Create a case</Link> to use this workspace.</p>}
    <form className="phase-form" onSubmit={analyze} onChange={reset}>
      <fieldset disabled={busy}>
        <legend>{mode === "image" ? "Select a face image" : mode === "profile" ? "Provide profile observations" : "Provide messages in order"}</legend>
        {mode === "image" && <>
          <label>Image file<input name="image" type="file" accept="image/png,image/jpeg" /></label>
          {vault ? <label>Unlocked vault image<select name="vault_item"><option value="">Select a vault image</option>
            {vault.items.filter((item) => item.details.caseId === caseId && ["image/png", "image/jpeg"].includes(item.details.mime))
              .map((item) => <option key={item.entry.id} value={item.entry.id}>{item.details.title}</option>)}
          </select></label> : <p>To use encrypted evidence, open the scanner from the unlocked <Link to="/app/vault">vault</Link>.</p>}
        </>}
        {mode === "profile" && <>
          <label>Public profile URL (reference only)<input name="profile_url" type="url" maxLength={500} /></label>
          <label>Reported username<input name="username" maxLength={160} /></label>
          <label>Reference username<input name="reference_username" maxLength={160} /></label>
          <label>Reported display name<input name="display_name" maxLength={160} /></label>
          <label>Reference display name<input name="reference_display_name" maxLength={160} /></label>
          <label>Reported description<textarea name="description" maxLength={500} /></label>
          <label>Reference description<textarea name="reference_description" maxLength={500} /></label>
          <label>Suspicious request excerpt<textarea name="request_text" maxLength={500} /></label>
          <label>Profile screenshot<input type="file" name="profile_image" accept="image/png,image/jpeg" /></label>
          <label>Reference image<input type="file" name="reference_image" accept="image/png,image/jpeg" /></label>
          <label><input type="checkbox" name="reports_copied_image" />I observed a possibly copied photograph</label>
          <label><input type="checkbox" name="reports_impersonation" />I observed possible impersonation</label>
          <label><input type="checkbox" name="reports_repeated_contact" />I observed repeated suspicious contact</label>
        </>}
        {mode === "conversation" && <>
          <label>Language<select name="language" defaultValue="mixed">
            {Object.entries({ mixed: "Mixed", en: "English", si: "Sinhala", ta: "Tamil", singlish: "Singlish", tanglish: "Tanglish" })
              .map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label>Conversation messages<textarea name="messages" required maxLength={12000} placeholder={"A: First message\nB: Reply"} /></label>
          <p>Use one message per line with A: or B: for the speaker. Leave names out of the excerpt.</p>
        </>}
        <label><input name="approved" type="checkbox" required />{mode === "image"
          ? "I approve transferring the selected image to this MEDUSA backend for CPU screening."
          : "I approve processing only these supplied observations on this MEDUSA backend."}</label>
      </fieldset>
      <button className="button" disabled={busy || !caseId || (mode === "image" && !model?.files_available)}>
        {busy ? "Processing…" : "Analyze"}</button>
    </form>
    {alert && <p role="alert">{alert}</p>}{status && <p role="status">{status}</p>}
    {preview && <section aria-label="Analysis findings">
      <h2>Review findings</h2><p>{preview.model_version}</p>
      {mode === "image" && preview.findings.map((item) => {
        const outcome = imageOutcomes[item.category];
        return outcome && <article key={item.category} aria-label="Image assessment result" role="status">
          <h3>{outcome.title}</h3><p>{outcome.next}</p>
          <p>This experimental scan provides a model signal, not a real/fake certificate. Weak or inconsistent signals are inconclusive. Agreement between two views is not independent verification.</p>
        </article>;
      })}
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
          }}><option value="">Choose category</option>{corrections[mode].filter((key) => key !== item.category)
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
