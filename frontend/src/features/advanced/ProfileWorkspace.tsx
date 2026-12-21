import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { ApiError, api } from "../auth/session";
import { getChoices, type CaseChoice, type IncidentChoice } from "../vault/evidence";
import { similarPictures } from "./imageFiles";

const steps = ["What made you worried?", "Compare profiles (optional)", "Ready to check?", "Your result", "Keep a record (optional)"];
const observations = [
  { key: "reports_copied_image", label: "They may be using my photo or someone else's photo." },
  { key: "reports_impersonation", label: "They may be pretending to be me or someone I know." },
  { key: "reports_repeated_contact", label: "They keep contacting me when I don't want them to." },
] as const;
const pairs = [
  { first: "username", second: "reference_username", label: "Account username", limit: 160 },
  { first: "display_name", second: "reference_display_name", label: "Name shown on the profile", limit: 160 },
  { first: "description", second: "reference_description", label: "About the profile", limit: 500 },
] as const;
type Field = (typeof pairs)[number]["first" | "second"];
type Observation = (typeof observations)[number]["key"];
type Preview = { findings: { category: string }[]; review_token: string };
type Decision = { category: string; status: "accepted" | "edited" | "rejected"; replacement_category?: string };
const findings: Record<string, { title: string; meaning: string }> = {
  similar_handle: { title: "Similar usernames", meaning: "The two usernames look alike. Someone could confuse the accounts." },
  profile_difference: { title: "Different profile details", meaning: "The names or descriptions you entered are different." },
  copied_image_report: { title: "Possible copied photo", meaning: "You told us someone may be using a photo without permission." },
  identity_misuse_report: { title: "Possible fake identity", meaning: "You told us the account may be pretending to be someone else." },
  repeated_contact_report: { title: "Repeated unwanted contact", meaning: "You told us the account keeps contacting you." },
  payment_or_private_request: { title: "Request for money or private details", meaning: "The message you entered may ask for money, a password or other private information." },
  similar_image: { title: "The photos look alike", meaning: "The photos you chose appear identical or very similar. They may be copies of the same photo." },
};
const blankFields = (): Record<Field, string> => ({ username: "", reference_username: "", display_name: "", reference_display_name: "", description: "", reference_description: "" });
const post = (value: unknown) => ({ method: "POST", body: JSON.stringify(value) });

export function ProfileWorkspace() {
  const [step, setStep] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const lifecycle = useRef<AbortController | null>(null);
  const [reported, setReported] = useState<Partial<Record<Observation, boolean>>>({});
  const [request, setRequest] = useState("");
  const [details, setDetails] = useState(blankFields);
  const [photos, setPhotos] = useState<[File | null, File | null]>([null, null]);
  const [samePhoto, setSamePhoto] = useState<boolean | null>(null);
  const fileInputs = [useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null)];
  const [cases, setCases] = useState<CaseChoice[] | null>(null);
  const [caseId, setCaseId] = useState("");
  const [incidents, setIncidents] = useState<IncidentChoice[]>([]);
  const [incidentId, setIncidentId] = useState("");
  const [incidentsLoading, setIncidentsLoading] = useState(false);
  const [newCase, setNewCase] = useState(false);
  const [newIncident, setNewIncident] = useState(false);
  const [recordTitle, setRecordTitle] = useState("");
  const [approved, setApproved] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [caseError, setCaseError] = useState(false);

  function loadCases(signal: AbortSignal) {
    setCaseError(false);
    getChoices<CaseChoice>("/cases", signal).then((rows) => {
      if (signal.aborted) return;
      setCases(rows);
      setCaseId((current) => rows.some((row) => row.id === current) ? current : rows.length === 1 ? rows[0].id : "");
    }).catch(() => { if (!signal.aborted) setCaseError(true); });
  }

  useEffect(() => {
    const controller = new AbortController();
    lifecycle.current = controller;
    loadCases(controller.signal);
    return () => controller.abort();
  }, []);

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
        else if (failure.status === 403 || failure.status === 404) setError("This saved situation may be unavailable. Choose another one.");
        else if (failure.status === 429) setError("MEDUSA is busy. Wait a moment and try again.");
        else if (step === 4 && failure.status === 400) setError("This result may have expired. Please check the profile again.");
        else setError("We couldn't complete this step. Please try again.");
      } else if (failure instanceof TypeError) setError("We couldn't connect to MEDUSA. Check your connection and try again.");
      else setError(failure instanceof Error ? failure.message : "Please try again.");
    } finally { if (!signal.aborted) setBusy(false); }
  }

  const hasObservation = observations.some(({ key }) => reported[key]) || !!request.trim();
  const completePair = pairs.some(({ first, second }) => details[first].trim() && details[second].trim());
  const incompletePair = pairs.some(({ first, second }) => Boolean(details[first].trim()) !== Boolean(details[second].trim()));
  const incompletePhotos = Boolean(photos[0]) !== Boolean(photos[1]);
  const canCheck = hasObservation || completePair || (!!photos[0] && !!photos[1]);

  function choosePhoto(index: number, file: File | null) {
    setPhotos((current) => index === 0 ? [file, current[1]] : [current[0], file]);
    setSamePhoto(null); setError("");
    if (!file && fileInputs[index].current) fileInputs[index].current!.value = "";
  }

  function compareAndContinue() {
    if (!canCheck || incompletePair || incompletePhotos) return;
    void operate(async (signal) => {
      let similar: boolean | null = null;
      if (photos[0] && photos[1]) {
        similar = await similarPictures(photos[0], photos[1]).catch(() => { throw new Error("We couldn't compare those photos. Choose two clear JPG or PNG photos under 5 MB, or remove them to continue."); });
      }
      signal.throwIfAborted();
      setSamePhoto(similar); go(2);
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
        setCaseId(created.id); setNewCase(false); setApproved(false);
      } else {
        const created = await api<IncidentChoice>(`/cases/${caseId}/incidents`, { ...post({ title, incident_type: "impersonation" }), signal });
        signal.throwIfAborted();
        setIncidents((rows) => [created, ...rows]); setIncidentId(created.id); setNewIncident(false); setConfirmed(false);
      }
      setRecordTitle("");
    });
  }

  function check() {
    if (!caseId || !approved || !canCheck || incompletePair || incompletePhotos) return;
    void operate(async (signal) => {
      const receipt = await api<{ id: string }>("/consent", { ...post({ case_id: caseId, scope: "ai_text_analysis",
        purpose: "Run approved profile checks on the MEDUSA server.", provider_disclosed: "medusa_pattern_rules",
        policy_version: "advanced-detection-v1", granted: true }), signal });
      signal.throwIfAborted();
      const compared = Object.fromEntries(Object.entries(details).map(([key, value]) => [key, value.trim()]));
      const result = await api<Preview>(`/cases/${caseId}/advanced-detection/profile`, { ...post({
        ...compared, ...reported, request_text: request.trim(), similar_image: samePhoto === true,
        consent_receipt_id: receipt.id, approved: true,
      }), signal });
      signal.throwIfAborted();
      setPreview(result); setDecisions(result.findings.map((item) => ({ category: item.category, status: "rejected" })));
      setReported({}); setRequest(""); setDetails(blankFields()); setPhotos([null, null]); setSaved(false); go(3);
    });
  }

  function save() {
    if (!preview || !incidentId || !confirmed || !decisions.some((row) => row.status !== "rejected")) return;
    void operate(async (signal) => {
      await api(`/cases/${caseId}/advanced-detection/reviews`, { ...post({ review_token: preview.review_token, incident_id: incidentId, decisions }), signal });
      signal.throwIfAborted(); setSaved(true);
    });
  }

  function startAgain() {
    setReported({}); setRequest(""); setDetails(blankFields()); setPhotos([null, null]); setSamePhoto(null);
    setPreview(null); setDecisions([]); setSaved(false); setNewCase(false); setNewIncident(false); setRecordTitle(""); go(0);
  }

  const ownedCase = cases?.find((row) => row.id === caseId);
  const pairFields = (pair: (typeof pairs)[number]) => <div className="profile-compare-pair" key={pair.first}>
    <h3>{pair.label}</h3>
    <label>{pair.label} of the account that worries you<input maxLength={pair.limit} value={details[pair.first]} disabled={busy} onChange={(event) => setDetails((current) => ({ ...current, [pair.first]: event.target.value }))} /></label>
    <label>{pair.label} of an account you trust<input maxLength={pair.limit} value={details[pair.second]} disabled={busy} onChange={(event) => setDetails((current) => ({ ...current, [pair.second]: event.target.value }))} /></label>
  </div>;

  return <section className="panel phase-panel reporting-workspace profile-workspace">
    <h1>Check a fake profile</h1>
    <p>Worried someone might be pretending to be you or someone you know? Tell MEDUSA what you noticed.</p>
    <div className="chain-progress" aria-label="Profile check progress">
      <p>Step {step + 1} of {steps.length}</p><progress value={step + 1} max={steps.length} aria-label="Profile check progress" />
      <h2 ref={heading} tabIndex={-1}>{steps[step]}</h2>
    </div>
    {error && <p role="alert" className="phase-error">{error}</p>}
    {busy && <p role="status">{step === 2 ? "Checking the details you shared..." : "Please wait..."}</p>}
    {step === 0 && <div className="phase-form">
      <p>Choose anything you have noticed. You can leave these blank if you want to compare two profiles instead.</p>
      <fieldset><legend>What happened?</legend>{observations.map(({ key, label }) => <label key={key} className="privacy-check">
        <input type="checkbox" checked={!!reported[key]} onChange={(event) => setReported((current) => ({ ...current, [key]: event.target.checked }))} />{label}</label>)}</fieldset>
      <label>Did they ask you for something? (optional)<textarea value={request} maxLength={500} onChange={(event) => setRequest(event.target.value)} placeholder="For example, Send me money" /></label>
      <p className="chain-situation-hint">Leave out names, passwords, phone numbers and other personal details you don't need checked.</p>
      <button className="button" onClick={() => go(1)}>Next</button>
    </div>}
    {step === 1 && <div className="phase-form">
      <p>If you have an account you trust, you can compare it with the one that worries you. MEDUSA only checks the details you provide.</p>
      <details open={Boolean(details.username || details.reference_username) || undefined}><summary>Compare usernames</summary>{pairFields(pairs[0])}</details>
      <details open={Boolean(details.display_name || details.reference_display_name || details.description || details.reference_description) || undefined}><summary>Compare other profile details</summary>
        {pairFields(pairs[1])}{pairFields(pairs[2])}</details>
      <details open={Boolean(photos[0] || photos[1]) || undefined}><summary>Compare two photos</summary>
        <p>Choose one photo from each account. The photos stay on this device.</p>
        {["Photo from the account that worries you", "Photo from an account you trust"].map((label, index) => <div key={label}>
          <label>{label}<input type="file" accept="image/png,image/jpeg" ref={fileInputs[index]} disabled={busy} onChange={(event) => choosePhoto(index, event.target.files?.[0] ?? null)} /></label>
          {photos[index] && <div className="vault-row"><span data-user-content>{photos[index]?.name}</span><button className="soft-button" disabled={busy} onClick={() => choosePhoto(index, null)}>Remove photo</button></div>}
        </div>)}
      </details>
      {incompletePair && <p>Enter both details for each comparison, or leave both blank.</p>}
      {incompletePhotos && <p>Choose both photos to compare them, or remove the selected photo.</p>}
      {!canCheck && <p>Choose something you noticed on the previous screen, or give two details to compare.</p>}
      <div className="vault-row chain-step-actions"><button className="soft-button" disabled={busy} onClick={() => go(0)}>Back</button>
        <button className="button" disabled={busy || !canCheck || incompletePair || incompletePhotos} onClick={compareAndContinue}>{hasObservation && !completePair && !incompletePair && !photos[0] && !photos[1] ? "Continue without comparing" : "Next"}</button></div>
    </div>}
    {step === 2 && <div className="phase-form">
      <p>Choose where to keep your permission to run this check. You can create a new situation if you need one.</p>
      {caseError && <><p role="alert">We couldn't load your situations.</p><button className="soft-button" onClick={() => { const signal = lifecycle.current?.signal; if (signal) loadCases(signal); }}>Try again</button></>}
      {!cases && !caseError && <p role="status">Loading your situations...</p>}
      <label>Your situation<select value={caseId} disabled={busy || !cases} onChange={(event) => { setCaseId(event.target.value); setNewCase(false); setApproved(false); }}>
        <option value="">Choose a situation</option>{cases?.map((item) => <option key={item.id} value={item.id} data-user-content>{item.title}</option>)}</select></label>
      {!newCase ? <button className="soft-button" disabled={busy || !cases} onClick={() => { setRecordTitle(""); setNewCase(true); }}>Create a new situation</button> : <form className="phase-form" onSubmit={(event) => createRecord(event, "case")}>
        <label>Situation name<input value={recordTitle} maxLength={160} required disabled={busy} onChange={(event) => setRecordTitle(event.target.value)} placeholder="For example, Someone copied my profile" /></label>
        <div className="vault-row"><button className="button" disabled={busy || !recordTitle.trim()}>Create situation</button><button className="soft-button" type="button" disabled={busy} onClick={() => setNewCase(false)}>Cancel</button></div>
      </form>}
      {ownedCase && !newCase && <>
        <p>MEDUSA will receive the details you entered. If you chose photos, they stay on this device. MEDUSA receives only whether they look alike.</p>
        <label className="privacy-check"><input type="checkbox" checked={approved} disabled={busy} onChange={(event) => setApproved(event.target.checked)} />I give MEDUSA permission to check these details.</label>
      </>}
      <div className="vault-row chain-step-actions"><button className="soft-button" disabled={busy} onClick={() => go(1)}>Back</button>
        <button className="button" disabled={busy || !ownedCase || newCase || !approved} onClick={check}>Check profile</button></div>
    </div>}
    {step === 3 && preview && <section className="phase-form" aria-label="Profile check result">
      {preview.findings.length ? <p>Here are a few things worth looking at.</p> : <p>No clear warning signs were found in the details you shared. You can still reach out for help if you feel worried.</p>}
      {preview.findings.map((item) => <article key={item.category} className="analysis-finding">
        <h3>{findings[item.category]?.title ?? "Something to look at"}</h3><p>{findings[item.category]?.meaning ?? "Review the information you provided."}</p>
      </article>)}
      {samePhoto === false && <p>The photos did not look closely alike in this check. Changes to a photo can make it harder to recognize.</p>}
      <p className="vault-privacy-note">This check may be wrong. Similar names or photos cannot tell you who is behind an account.</p>
      <h3>What you can do next</h3><p>Keep a copy of what happened if you want. You can also ask for support.</p>
      <div className="vault-row"><button className="button" onClick={startAgain}>Check another profile</button>
        {!!preview.findings.length && <button className="soft-button" onClick={() => go(4)}>Keep a record</button>}
        <Link className="soft-button" to="/app/vault" state={{ caseId }}>Save evidence privately</Link>
        <Link className="soft-button" to={`/app/recovery?case=${caseId}`}>Get support</Link></div>
    </section>}
    {step === 4 && preview && <div className="phase-form">
      {saved ? <><p role="status">Saved to your situation.</p><div className="vault-row"><Link className="button" to={`/app/attack-chain?case=${caseId}`}>See related incidents</Link><button className="soft-button" onClick={startAgain}>Check another profile</button></div></> : <>
        <p>Tick the notes you want to keep, then choose the event they belong to. Your profile details and photos are not saved with these notes.</p>
        {preview.findings.map((item, index) => <fieldset className="analysis-finding" key={item.category}>
          <legend>{findings[item.category]?.title ?? "Something to look at"}</legend>
          <label className="privacy-check"><input type="checkbox" checked={decisions[index].status !== "rejected"} disabled={busy} onChange={(event) => {
            setConfirmed(false);
            setDecisions((rows) => rows.map((row, i) => i === index ? { category: row.category, status: event.target.checked ? "accepted" : "rejected" } : row));
          }} />Keep this note</label>
          {decisions[index].status !== "rejected" && <details><summary>Change description (optional)</summary>
            <label>How would you describe it?<select value={decisions[index].replacement_category ?? item.category} disabled={busy} onChange={(event) => {
              setConfirmed(false);
              const replacement = event.target.value;
              setDecisions((rows) => rows.map((row, i) => i !== index ? row : replacement === item.category ?
                { category: item.category, status: "accepted" } : { category: item.category, status: "edited", replacement_category: replacement }));
            }}>{Object.entries(findings).map(([key, finding]) => <option key={key} value={key}>{finding.title}</option>)}</select></label>
          </details>}
        </fieldset>)}
        <label>Which event does this belong to?<select value={incidentId} disabled={busy || incidentsLoading} onChange={(event) => { setIncidentId(event.target.value); setConfirmed(false); }}>
          <option value="">Choose an event</option>{incidents.map((item) => <option key={item.id} value={item.id} data-user-content>{item.title}</option>)}</select></label>
        {!newIncident ? <button className="soft-button" disabled={busy || incidentsLoading} onClick={() => { setRecordTitle(""); setNewIncident(true); }}>Record a new event</button> : <form className="phase-form" onSubmit={(event) => createRecord(event, "incident")}>
          <label>What happened?<input value={recordTitle} maxLength={180} required disabled={busy} onChange={(event) => setRecordTitle(event.target.value)} placeholder="For example, I noticed an account using my name" /></label>
          <div className="vault-row"><button className="button" disabled={busy || !recordTitle.trim()}>Save event</button><button className="soft-button" type="button" disabled={busy} onClick={() => setNewIncident(false)}>Cancel</button></div>
        </form>}
        <label className="privacy-check"><input type="checkbox" checked={confirmed} disabled={busy} onChange={(event) => setConfirmed(event.target.checked)} />I want to save my choices to this event.</label>
        <div className="vault-row chain-step-actions"><button className="soft-button" disabled={busy} onClick={() => go(3)}>Back</button><button className="button" disabled={busy || newIncident || !incidentId || !confirmed || !decisions.some((row) => row.status !== "rejected")} onClick={save}>Save my choices</button></div>
      </>}
    </div>}
  </section>;
}
