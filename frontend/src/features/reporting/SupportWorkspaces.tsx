import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CheckInReminders, VerificationBadge, VerificationPanel, type VerificationStatus } from "./ContactVerification";
import { EmergencyContactsSetup } from "../emergency/EmergencyAlert";
import { Link, useSearchParams } from "react-router";
import { api } from "../auth/session";
import { getChoices, type CaseChoice } from "../vault/evidence";
import { derivePasswordKey } from "../vault/crypto";
import { download } from "../vault/files";
import recoveryArtwork from "../../assets/medusa-recovery-support.webp";
import { readPack, shortDate, unreachable, type LibraryLanguage, type LibraryPack } from "../offline/library";
import { ReviewNotice, SavedCopyNotice } from "../offline/LibraryPanel";
import { useConfirm } from "../shared/ConfirmDialog";
import { useDiscreetMode } from "../vault/PrivacyControls";
import { VAULT_LOCK_EVENT } from "../vault/privacy";

const send = (method: string, data: unknown) => ({ method, body: JSON.stringify(data) });

type Resource = { slug: string; kind: string; name: string; source: string; url: string; jurisdiction: string;
  last_verified: string; status: string; explanation: string; limitations: string };

export function ResourcesWorkspace({ language = "en" }: { language?: LibraryLanguage }) {
  const [kind, setKind] = useState("");
  const [resources, setResources] = useState<Resource[] | null>(null);
  const [saved, setSaved] = useState<LibraryPack | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const request = new AbortController();
    setResources(null); setSaved(null); setError(false);
    api<{ items: Resource[] }>(`/resources?language=${language}`, { signal: request.signal }).then(({ items }) => setResources(items))
      .catch(async (failure) => {
        if (request.signal.aborted) return;
        const pack = unreachable(failure) ? await readPack(language).catch(() => null) : null;
        if (request.signal.aborted) return;
        if (pack) { setSaved(pack); setResources(pack.resources); } else setError(true);
      });
    return () => request.abort();
  }, [language]);
  return <div className="page reporting-workspace"><header><h1>Legal help</h1>
    <p>General information for Sri Lanka and official ways to report on platforms. A qualified local adviser can help with your situation.</p></header>
    <ReviewNotice language={language} />
    {saved && <SavedCopyNotice pack={saved} />}
    <label>Resource type<select value={kind} onChange={(event) => setKind(event.target.value)}>
      <option value="">All resources</option><option value="support">Support</option><option value="reporting">Reporting</option>
      <option value="law">Legal information</option><option value="platform">Platform guidance</option></select></label>
    {error ? <p role="alert">Resources could not be loaded. Reload to try again.</p> : !resources && <p role="status">Loading resources…</p>}
    <div className="recovery-grid" lang={language}>{resources?.filter((resource) => !kind || resource.kind === kind).map((resource) =>
      <article className="panel phase-panel" key={resource.slug}><h2>{resource.name}</h2><p>{resource.explanation}</p>
        <p>{resource.limitations}</p>
        <small><span data-user-content>{resource.jurisdiction}</span> · {resource.status === "verified"
          ? <><span>Checked</span> <span data-user-content>{shortDate(resource.last_verified)}</span></> : <span>Unverified</span>}</small>
        <a href={resource.url} target="_blank" rel="noreferrer"><span data-user-content>{resource.source}</span> <span>(opens in a new tab)</span></a></article>)}</div>
    <p><Link to="/offline">Save these resources for offline reading</Link></p>
  </div>;
}

const steps = {
  password: "Use a trusted device to change affected passwords to unique ones.",
  sessions: "Review active sessions and sign out unfamiliar devices.",
  two_factor: "Enable two-step verification and review recovery email and phone settings.",
  privacy: "Review who can see your profile, message you, or add you to groups.",
  preserve: "If safe, keep original files and record message dates and links before changing settings.",
  block_report: "Consider muting, blocking, or reporting where it feels safe.",
};
type Step = keyof typeof steps;
type Plan = { checklist: Partial<Record<Step, boolean>>; next_step: string; reminder_at: string | null };
function localTime(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function RecoveryWorkspace() {
  const [params, setParams] = useSearchParams();
  const [cases, setCases] = useState<CaseChoice[] | null>(null);
  const [caseId, setCase] = useState(params.get("case") ?? "");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [reminder, setReminder] = useState("");
  const [savedReminder, setSavedReminder] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [clock, setClock] = useState(Date.now());
  useEffect(() => {
    const request = new AbortController();
    getChoices<CaseChoice>("/cases", request.signal).then((items) => {
      setCases(items);
      // With only one case there is nothing to choose, so open it straight away.
      if (items.length === 1) setCase((current) => current || items[0].id);
    }).catch(() => { if (!request.signal.aborted) setError("Cases could not be loaded."); });
    return () => request.abort();
  }, []);
  useEffect(() => {
    // Keep the chosen case in the address so a reload reopens the same plan.
    if (caseId && params.get("case") !== caseId) setParams({ case: caseId }, { replace: true });
  }, [caseId, params, setParams]);
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 10_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!caseId) return;
    const request = new AbortController();
    api<Plan>(`/cases/${caseId}/recovery`, { signal: request.signal }).then((value) => {
      setPlan(value); setReminder(localTime(value.reminder_at)); setSavedReminder(value.reminder_at);
    }).catch(() => { if (!request.signal.aborted) setError("This recovery plan could not be loaded."); });
    return () => request.abort();
  }, [caseId]);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!plan) return;
    setBusy(true); setError(""); setStatus("");
    try {
      const updated = await api<Plan>(`/cases/${caseId}/recovery`, send("PATCH", {
        ...plan, reminder_at: reminder ? new Date(reminder).toISOString() : null,
      }));
      setPlan(updated); setSavedReminder(updated.reminder_at); setStatus("Recovery plan saved.");
    } catch { setError("Your recovery plan could not be saved. Try again."); }
    finally { setBusy(false); }
  }
  async function updateReminder(next: string | null, message: string) {
    if (!plan) return;
    setBusy(true); setError(""); setStatus("");
    try {
      const updated = await api<Plan>(`/cases/${caseId}/recovery`, send("PATCH", { ...plan, reminder_at: next }));
      setPlan(updated); setSavedReminder(updated.reminder_at); setReminder(localTime(updated.reminder_at)); setStatus(message);
    } catch { setError("The reminder could not be changed. Try again."); }
    finally { setBusy(false); }
  }
  const due = !!plan && !!savedReminder && new Date(savedReminder).getTime() <= clock;
  const completed = Object.values(plan?.checklist ?? {}).filter(Boolean).length;
  return <div className="page reporting-workspace">
    <header><h1>Recovery Centre</h1><p>Decide what feels safe and manageable today. You can skip any step.</p></header>
    {due && plan && <section className="reminder-card" role="alert" aria-label="Recovery reminder">
      <h2>It's time for your next step</h2>
      {plan.next_step ? <p data-user-content>{plan.next_step}</p> : <p>Look at your recovery plan below when you feel ready.</p>}
      <p>There is no rush. Do it only if it feels safe right now.</p>
      <div className="vault-row">
        <button className="soft-button" disabled={busy} onClick={() => void updateReminder(null, "Reminder cleared.")}>Done, clear reminder</button>
        <button className="soft-button" disabled={busy}
          onClick={() => void updateReminder(new Date(Date.now() + 3_600_000).toISOString(), "We will remind you again in 1 hour.")}>Remind me in 1 hour</button>
      </div>
    </section>}
    <div className="recovery-hero"><div className="recovery-hero-copy"><h2>Your next step</h2>
      <p>You can save a private checklist for each case and return to it when you are ready.</p>
      <Link to="/app/module/legal-resources">Browse support resources</Link><Link to="/app/module/trusted-circle">Open Trusted Circle</Link>
      <Link to="/app/vault">Open recovery draft in Evidence Vault</Link>
    </div><div className="recovery-artwork"><img src={recoveryArtwork} alt="" /></div></div>
    <section className="panel phase-panel"><h2>Personal recovery plan</h2>
      {!cases && !error && <p role="status">Loading cases…</p>}
      {cases?.length === 0 && <p><Link to="/app">Create a case</Link> to save a recovery plan.</p>}
      <label>Recovery case<select value={caseId} disabled={busy} onChange={(event) => {
        if (event.target.value === caseId) return;
        setPlan(null); setStatus(""); setError(""); setSavedReminder(null); setCase(event.target.value);
      }}><option value="">Choose a case</option>{cases?.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
      {caseId && !plan && !error && <p role="status">Loading plan…</p>}
      {plan && <form className="phase-form" onSubmit={save}><fieldset><legend>Account security and evidence checklist</legend>
        <p>{completed} of {Object.keys(steps).length} completed</p>
        {(Object.entries(steps) as [Step, string][]).map(([key, label]) => <label className="report-check" key={key}>
          <input type="checkbox" checked={!!plan.checklist[key]} onChange={(event) => setPlan({
            ...plan, checklist: { ...plan.checklist, [key]: event.target.checked },
          })} />{label}</label>)}</fieldset>
        <label>My next step<textarea value={plan.next_step} maxLength={500} onChange={(event) => setPlan({ ...plan, next_step: event.target.value })} /></label>
        <label>Optional in-app reminder<input type="datetime-local" value={reminder} onChange={(event) => setReminder(event.target.value)} /></label>
        <p>Reminders appear at the top of this page while the Recovery Centre is open. Leave the date blank to turn the reminder off.</p>
        {savedReminder && !due && <p className="page-next">Reminder set for <strong>{new Date(savedReminder).toLocaleString()}</strong></p>}
        <button className="button" disabled={busy}>Save recovery plan</button></form>}
      {status && <p role="status">{status}</p>}{error && <p role="alert">{error}</p>}
    </section>
  </div>;
}

type Contact = {
  id: string; alias: string; contact_channel_ciphertext: string; share_scope: { case_summary?: boolean };
  verification_status: VerificationStatus;
};
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const from64 = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
const channelContext = new TextEncoder().encode("medusa/trusted-contact/channel/v1");
async function sealChannel(channel: string, passphrase: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await derivePasswordKey(passphrase, salt, ["encrypt"]);
  const bytes = new TextEncoder().encode(channel);
  try {
    const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: channelContext }, key, bytes);
    return `v1.${b64(salt)}.${b64(iv)}.${b64(new Uint8Array(encrypted))}`;
  } finally { bytes.fill(0); }
}

async function openChannel(ciphertext: string, passphrase: string) {
  const [version, salt, iv, encrypted] = ciphertext.split(".");
  if (version !== "v1") throw new Error("Unsupported contact channel");
  const key = await derivePasswordKey(passphrase, from64(salt), ["decrypt"]);
  const bytes = new Uint8Array(await crypto.subtle.decrypt({
    name: "AES-GCM", iv: from64(iv), additionalData: channelContext,
  }, key, from64(encrypted)));
  try { return new TextDecoder().decode(bytes); } finally { bytes.fill(0); }
}

/** Text that looks like a map link, coordinates or a web address, which could reveal where someone is. */
const revealing = /https?:\/\/|maps\.|\b-?\d{1,2}\.\d{3,},\s*-?\d{1,3}\.\d{3,}\b/i;

export function TrustedCircle() {
  const [confirmDialog, ask] = useConfirm();
  const discreet = useDiscreetMode();
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [selected, setSelected] = useState<Contact | null>(null);
  const [alias, setAlias] = useState("");
  const [scope, setScope] = useState(false);
  const [cases, setCases] = useState<CaseChoice[]>([]);
  const [caseId, setCaseId] = useState("");
  const [message, setMessage] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [channel, setChannel] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const request = new AbortController();
    Promise.all([getChoices<Contact>("/trusted-contacts", request.signal), getChoices<CaseChoice>("/cases", request.signal)])
      .then(([people, choices]) => { setContacts(people); setCases(choices); })
      .catch(() => { if (!request.signal.aborted) setError("Trusted Circle could not be loaded."); });
    return () => request.abort();
  }, []);
  // A revealed contact channel hides itself again after 30 seconds and whenever the vault locks.
  useEffect(() => {
    if (!channel) return;
    const hide = () => setChannel("");
    const timer = window.setTimeout(hide, 30_000);
    window.addEventListener(VAULT_LOCK_EVENT, hide);
    return () => { window.clearTimeout(timer); window.removeEventListener(VAULT_LOCK_EVENT, hide); };
  }, [channel]);
  const selectedId = selected?.id;
  const markStatus = useCallback((verification_status: VerificationStatus) => {
    if (!selectedId) return;
    const update = (contact: Contact) => contact.id === selectedId && contact.verification_status !== verification_status
      ? { ...contact, verification_status } : contact;
    setContacts((current) => current?.map(update) ?? current);
    setSelected((current) => current && update(current));
  }, [selectedId]);
  function edit(contact: Contact | null) {
    setSelected(contact); setAlias(contact?.alias ?? ""); setScope(!!contact?.share_scope.case_summary);
    setCaseId(""); setMessage(""); setConfirmed(false); setChannel("");
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setStatus(""); setBusy(true);
    const form = event.currentTarget;
    const fields = new FormData(form);
    try {
      const address = String(fields.get("address") ?? "").trim();
      const passphrase = String(fields.get("passphrase") ?? "");
      if (address && passphrase.length < 12) { setError("Use a contact passphrase of at least 12 characters."); return; }
      const envelope = address ? await sealChannel(address, passphrase) :
        fields.has("clear_address") ? "" : selected?.contact_channel_ciphertext ?? "";
      const updated = await api<Contact>(selected ? `/trusted-contacts/${selected.id}` : "/trusted-contacts",
        send(selected ? "PATCH" : "POST", { alias, contact_channel_ciphertext: envelope, share_scope: { case_summary: scope } }));
      setContacts((current) => [...(current ?? []).filter((contact) => contact.id !== updated.id), updated]);
      edit(updated); setStatus("Contact saved."); form.reset();
    } catch { setError("Contact could not be saved. Check the inputs and try again."); }
    finally { setBusy(false); }
  }
  function remove() {
    if (!selected) return;
    ask({ title: "Remove this trusted contact?", description: "Their saved name, encrypted contact details, verification and check-in reminders will be removed from MEDUSA. MEDUSA will not tell them. Your SOS danger alert contacts are not changed.",
      confirmLabel: "Remove contact", onConfirm: () => void removeConfirmed() });
  }
  async function removeConfirmed() {
    if (!selected) return;
    setBusy(true); setError(""); setStatus("");
    try {
      await api(`/trusted-contacts/${selected.id}`, { method: "DELETE" });
      setContacts((current) => current?.filter((contact) => contact.id !== selected.id) ?? []);
      edit(null); setStatus("Contact removed.");
    } catch { setError("Contact could not be removed."); }
    finally { setBusy(false); }
  }
  async function reveal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setChannel(""); setError(""); setBusy(true);
    const form = event.currentTarget;
    const passphrase = String(new FormData(form).get("reveal_password") ?? "");
    form.reset();
    try { setChannel(await openChannel(selected?.contact_channel_ciphertext ?? "", passphrase)); }
    catch { setError("Unable to decrypt the contact channel. Check the passphrase."); }
    finally { setBusy(false); }
  }
  function prepare() {
    const chosen = selected?.share_scope.case_summary && cases.find((item) => item.id === caseId);
    setMessage("I would appreciate a check-in about an online safety concern. Can we talk when it is safe for both of us?" +
      (chosen ? "\n\nLimited case summary: I am documenting this concern in MEDUSA." : ""));
    setConfirmed(false);
  }
  return <div className="page reporting-workspace">{confirmDialog}<header><h1>Trusted Circle</h1>
    <p>Keep contact aliases and prepare a message you can share yourself. Contacts are selected by you and MEDUSA sends nothing.</p></header>
    <EmergencyContactsSetup suggestions={contacts?.map((contact) => contact.alias) ?? []} />
    <div className="phase-workspace">
      <section className="panel phase-panel"><h2>Your contacts</h2>
        <button className="soft-button" disabled={busy || !contacts} onClick={() => edit(null)}>New contact</button>
        {!contacts && !error && <p role="status">Loading contacts…</p>}{contacts?.length === 0 && <p>No trusted contacts yet.</p>}
        <ul className="phase-list">{contacts?.map((contact) => <li key={contact.id}><button className="soft-button"
          disabled={busy} aria-pressed={selected?.id === contact.id} onClick={() => edit(contact)}>
          <span data-user-content>{contact.alias}</span></button> <VerificationBadge status={contact.verification_status} /></li>)}</ul>
      </section>
      <section className="panel phase-panel"><h2>{selected ? "Edit trusted contact" : "Add trusted contact"}</h2>
        <form className="phase-form" key={selected?.id ?? "new"} onSubmit={save}>
          <label>Contact alias<input value={alias} onChange={(event) => setAlias(event.target.value)} maxLength={80} required /></label>
          <label>Optional contact channel<input name="address" maxLength={180} autoComplete="off" /></label>
          <label>Contact encryption passphrase<input name="passphrase" type="password" maxLength={128} autoComplete="new-password" /></label>
          <p>Use a separate passphrase. A forgotten passphrase can make a saved contact channel unrecoverable.</p>
          {!!selected?.contact_channel_ciphertext && <label className="report-check"><input type="checkbox" name="clear_address" />Remove stored channel</label>}
          <label className="report-check"><input type="checkbox" checked={scope} onChange={(event) => setScope(event.target.checked)} />
            Allow a limited case summary in a manually prepared message</label>
          <button className="button" disabled={busy || !contacts}>Save contact</button>
        </form>
        {!!selected?.contact_channel_ciphertext && <form className="phase-form" onSubmit={reveal}>
          <label>Reveal channel with passphrase<input type="password" name="reveal_password" required autoComplete="off" /></label>
          <button className="soft-button" disabled={busy}>Reveal channel</button>
          {channel && <p><span className="tc-masked" data-user-content>{channel}</span> <button type="button" className="soft-button" onClick={() => setChannel("")}>Hide</button></p>}
        </form>}
        {selected && <button className="soft-button" disabled={busy} onClick={remove}>Remove contact</button>}
      </section>
    </div>
    {selected && <VerificationPanel contactId={selected.id} status={selected.verification_status} onStatus={markStatus} />}
    {selected && <section className="panel phase-panel"><h2>Prepare a support message</h2>
      <div className="tc-share-summary">
        <p><strong>What this message shares</strong></p>
        <ul><li>A short request to check in with you.</li>
          {selected.share_scope.case_summary && <li>Only if you choose a case: one line saying you are documenting a concern.</li>}</ul>
        <p><strong>Never included</strong></p>
        <ul><li>Case names, incidents, evidence, contact details or your location.</li></ul>
        <p>MEDUSA does not send it. You copy or download it and share it yourself.</p>
      </div>
      {selected.share_scope.case_summary && <label>Optional case for limited summary<select value={caseId}
        onChange={(event) => { setCaseId(event.target.value); setMessage(""); setConfirmed(false); }}>
        <option value="">No case summary</option>{cases.map((item, index) => <option key={item.id} value={item.id}>
          {discreet ? `Case ${index + 1}` : item.title}</option>)}</select></label>}
      {selected.share_scope.case_summary && discreet && <p>Discreet mode is on, so case names are hidden.</p>}
      <button className="soft-button" onClick={prepare}>Prepare message</button>
      {message && <><label>Message preview<textarea value={message} maxLength={2000}
        onChange={(event) => { setMessage(event.target.value); setConfirmed(false); }} /></label>
        <label className="report-check"><input type="checkbox" checked={confirmed}
          onChange={(event) => setConfirmed(event.target.checked)} />I reviewed the exact text for manual sharing.</label>
        {revealing.test(message) && <p role="alert">This message contains a link or coordinates. Check that it does not show where you are.</p>}
        <button className="button" disabled={!confirmed} onClick={() => navigator.clipboard.writeText(message)
          .then(() => setStatus("Message copied.")).catch(() => setError("Clipboard unavailable. You can download the message."))}>Copy message</button>
        <button className="soft-button" disabled={!confirmed} onClick={() => download(new Blob([message], { type: "text/plain" }),
          "medusa-support-message.txt")}>Download message</button></>}
    </section>}
    <CheckInReminders />
    {status && <p role="status">{status}</p>}{error && <p role="alert">{error}</p>}
  </div>;
}
