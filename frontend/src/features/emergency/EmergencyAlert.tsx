import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { QuickExit } from "../vault/PrivacyControls";
import { QUICK_EXIT_EVENT } from "../vault/privacy";
import {
  alertBody, cleanPhone, composeMessage, loadContacts, locationLines, maskPhone, MAX_CONTACTS, saveContacts, smsLink,
  validPhone, type EmergencyContact, type Fix, type Language,
} from "./emergency";
import { say } from "./emergencyText";
import "./emergency.css";

function useEmergencyContacts() {
  const [contacts, setContacts] = useState<EmergencyContact[]>(loadContacts);
  useEffect(() => {
    const refresh = () => setContacts(loadContacts());
    window.addEventListener("medusa-emergency-contacts", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("medusa-emergency-contacts", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  return contacts;
}

type Locating = "idle" | "finding" | "found" | "denied" | "unavailable" | "timeout" | "unsupported";

const COUNTDOWN = 5;
/** Above this many metres the location is a rough guess, usually from the internet connection. */
const ROUGH = 1000;

/** Computers have no SMS app, so an sms: link there usually does nothing. */
function canSendSms() {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/** Saved on this device only. Used by the danger alert button, online and offline. */
export function EmergencyContactsSetup({ suggestions = [] }: { suggestions?: string[] }) {
  const contacts = useEmergencyContacts();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(""); setStatus("");
    if (!validPhone(phone)) { setError("Enter a phone number with 7 to 15 digits, for example 0771234567."); return; }
    saveContacts([...contacts, { name: name.trim(), phone: cleanPhone(phone) }]);
    setName(""); setPhone(""); setStatus("Contact added to your danger alert.");
  }
  function remove(index: number) {
    saveContacts(contacts.filter((_, position) => position !== index));
    setError(""); setStatus("Contact removed from your danger alert.");
  }
  return <section className="panel phase-panel emergency-setup" id="emergency-contacts" aria-labelledby="emergency-setup-title">
    <h2 id="emergency-setup-title">Danger alert contacts</h2>
    <p>Choose up to 5 people to alert when you press the SOS button. Their numbers are saved only on this device, not on the MEDUSA server.</p>
    {contacts.length === 0 ? <p>No danger alert contacts yet.</p> :
      <ul className="emergency-setup-list">{contacts.map((contact, index) => <li key={`${contact.phone}-${index}`}>
        <span><strong data-user-content>{contact.name}</strong> <span data-user-content>{contact.phone}</span></span>
        <button type="button" className="soft-button" onClick={() => remove(index)}
          aria-label={`Remove ${contact.name}`}>Remove</button>
      </li>)}</ul>}
    {contacts.length < MAX_CONTACTS && <form className="phase-form" onSubmit={add}>
      <label>Name<input value={name} onChange={(event) => setName(event.target.value)} maxLength={40} required
        list={suggestions.length ? "emergency-name-suggestions" : undefined} autoComplete="off" /></label>
      {suggestions.length > 0 && <datalist id="emergency-name-suggestions">
        {suggestions.map((item) => <option key={item} value={item} />)}</datalist>}
      <label>Mobile number<input value={phone} onChange={(event) => setPhone(event.target.value)} type="tel"
        inputMode="tel" maxLength={20} required autoComplete="off" placeholder="0771234567" /></label>
      <button className="button">Add contact</button>
    </form>}
    <p>When you press SOS, your phone asks for your location once and puts it in the message. Your messaging app opens with the message ready, and you press Send. MEDUSA does not send it or keep your location.</p>
    {status && <p role="status">{status}</p>}{error && <p role="alert">{error}</p>}
  </section>;
}

function Hotlines({ language }: { language: Language }) {
  return <div className="sos-hotlines">
    <a className="soft-button" href="tel:119">{say(language, "call119")}</a>
    <a className="soft-button" href="tel:109">{say(language, "call109")}</a>
  </div>;
}

function AlertDialog({ language, onClose }: { language: Language; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const contacts = useEmergencyContacts();
  const [phase, setPhase] = useState<"countdown" | "ready">("countdown");
  const [left, setLeft] = useState(COUNTDOWN);
  const [include, setInclude] = useState(true);
  const [fix, setFix] = useState<Fix | null>(null);
  const [locating, setLocating] = useState<Locating>("idle");
  const [body, setBody] = useState(() => alertBody(language));
  const [edited, setEdited] = useState(false);
  const [chosen, setChosen] = useState<Set<number>>(() => new Set(contacts.map((_, index) => index)));
  const [reveal, setReveal] = useState(false);
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState("");
  const phone = canSendSms();
  const primary = useRef<HTMLElement | null>(null);
  // Each location request gets a number; answers for an older number (or after Cancel) are thrown away.
  const request = useRef(0);

  const forget = useCallback(() => {
    request.current += 1;
    navigator.vibrate?.(0);
    setFix(null); setLocating("idle"); setBody(""); setNotice(""); setProblem("");
  }, []);
  const cancel = useCallback(() => { forget(); onClose(); }, [forget, onClose]);

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);
  // Opening the dialog or changing step moves focus; put it on the action that matters now.
  useEffect(() => { primary.current?.focus(); }, [phase, contacts.length]);
  // Leaving the page by Quick Exit also clears the message and any location held here.
  useEffect(() => {
    window.addEventListener(QUICK_EXIT_EVENT, cancel);
    return () => window.removeEventListener(QUICK_EXIT_EVENT, cancel);
  }, [cancel]);
  useEffect(() => () => { request.current += 1; navigator.vibrate?.(0); }, []);

  // False alarm protection: a short countdown with a buzz each second. It only prepares the alert; nothing is sent.
  useEffect(() => {
    if (phase !== "countdown") return;
    if (left <= 0) { navigator.vibrate?.([300, 100, 300]); setPhase("ready"); return; }
    navigator.vibrate?.(150);
    const timer = window.setTimeout(() => setLeft((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [phase, left]);

  // One location reading per request, never continuous tracking.
  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) { setLocating("unsupported"); return; }
    const id = ++request.current;
    setLocating("finding"); setFix(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (id !== request.current) return;
        setFix({ latitude: position.coords.latitude, longitude: position.coords.longitude,
          accuracy: position.coords.accuracy, time: position.timestamp });
        setLocating("found");
      },
      (failure) => {
        if (id !== request.current) return;
        setLocating(failure.code === failure.PERMISSION_DENIED ? "denied" : failure.code === failure.TIMEOUT ? "timeout" : "unavailable");
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  }, []);
  // Ask for the location only when there is someone to send it to and the user wants it included.
  useEffect(() => {
    if (contacts.length > 0 && include && locating === "idle") locate();
  }, [contacts.length, include, locating, locate]);
  useEffect(() => { if (!edited) setBody(alertBody(language)); }, [language, edited]);
  // A contact added from inside this dialog starts out selected.
  useEffect(() => { setChosen((current) => current.size === 0 && contacts.length === 1 ? new Set([0]) : current); }, [contacts.length]);

  function toggleLocation(on: boolean) {
    setInclude(on);
    if (!on) { request.current += 1; setFix(null); setLocating("idle"); }
  }
  const recipients = contacts.filter((_, index) => chosen.has(index));
  const located = include && locating === "found" && fix ? fix : null;
  const message = composeMessage(body, language, located);
  const locationNote = !include ? "off" : locating === "found" && fix ? (fix.accuracy > ROUGH ? "approximate" : "found")
    : locating === "idle" ? "finding" : locating;
  function copy() {
    setProblem(""); setNotice("");
    navigator.clipboard.writeText(message).then(() => setNotice(say(language, "copied")))
      .catch(() => setProblem(say(language, "copyFailed")));
  }
  async function share() {
    setProblem("");
    try { await navigator.share({ text: message }); }
    catch (failure) { if ((failure as Error).name !== "AbortError") setProblem(say(language, "shareFailed")); }
  }
  const setPrimary = (active: boolean) => (node: HTMLElement | null) => { if (active) primary.current = node; };

  return <dialog ref={dialog} className="panel phase-panel vault-dialog emergency-dialog sos-dialog" aria-labelledby="emergency-dialog-title"
    onCancel={(event) => { event.preventDefault(); cancel(); }}>
    <div className="sos-dialog-head"><h2 id="emergency-dialog-title">{say(language, "title")}</h2><QuickExit /></div>
    <p className="sos-disclaimer">{say(language, "disclaimer")}</p>
    <Hotlines language={language} />

    {phase === "countdown" ? <div className="sos-countdown">
      <p>{say(language, "countdown")}</p>
      <div className="sos-ring" role="timer" aria-live="assertive" aria-label={`${left} ${say(language, "seconds")}`}>
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle className="sos-ring-track" cx="60" cy="60" r="52" />
          <circle className="sos-ring-progress" cx="60" cy="60" r="52" pathLength={COUNTDOWN}
            strokeDasharray={COUNTDOWN} strokeDashoffset={COUNTDOWN - left} />
        </svg>
        <strong aria-hidden="true">{left}</strong>
      </div>
      <p>{say(language, "countdownHint")}</p>
      <button type="button" className="button danger sos-big" ref={setPrimary(true)} onClick={cancel}>{say(language, "cancel")}</button>
      <button type="button" className="soft-button sos-big" onClick={() => setPhase("ready")}>{say(language, "prepareNow")}</button>
    </div> : contacts.length === 0 ? <>
      <p role="alert">{say(language, "noContacts")}</p>
      <EmergencyContactsSetup />
    </> : <>
      <fieldset className="sos-recipients">
        <legend>{say(language, "recipients")}</legend>
        {contacts.map((contact, index) => <label className="report-check sos-recipient" key={`${contact.phone}-${index}`}>
          <input type="checkbox" checked={chosen.has(index)} onChange={(event) => setChosen((current) => {
            const next = new Set(current);
            if (event.target.checked) next.add(index); else next.delete(index);
            return next;
          })} />
          <span data-user-content>{contact.name}</span>
          <span className="sos-number" data-user-content>{reveal ? contact.phone : maskPhone(contact.phone)}</span>
        </label>)}
        <div className="sos-row">
          <button type="button" className="soft-button" onClick={() => setChosen(new Set(contacts.map((_, index) => index)))}>{say(language, "selectAll")}</button>
          <button type="button" className="soft-button" aria-pressed={reveal} onClick={() => setReveal((value) => !value)}>
            {say(language, reveal ? "hideNumbers" : "showNumbers")}</button>
        </div>
      </fieldset>

      <label>{say(language, "message")}<textarea data-user-content value={body} maxLength={500} rows={4}
        onChange={(event) => { setBody(event.target.value); setEdited(true); }} /></label>
      <label className="report-check sos-include"><input type="checkbox" checked={include}
        onChange={(event) => toggleLocation(event.target.checked)} />{say(language, "includeLocation")}</label>
      <p className={`status-note ${locationNote === "found" ? "" : "is-offline"}`} role="status" data-location={locationNote}>
        {say(language, locationNote)}</p>
      {include && ["denied", "unavailable", "timeout"].includes(locating) &&
        <button type="button" className="soft-button" onClick={locate}>{say(language, "tryAgain")}</button>}
      {located && <div className="sos-location"><p>{say(language, "locationAdded")}</p>
        <p className="sos-location-text" data-user-content>{locationLines(language, located)}</p></div>}


      {recipients.length === 0 && <p role="alert">{say(language, "noneSelected")}</p>}
      <div className="emergency-actions">
        {recipients.length > 0
          ? <a className={phone ? "button danger sos-big" : "soft-button"} ref={setPrimary(phone)} href={smsLink(recipients, message)}
            onClick={() => setNotice(say(language, phone ? "openedPhone" : "openedComputer"))}>{say(language, "openSms")}</a>
          : <button type="button" className="button danger sos-big" disabled>{say(language, "openSms")}</button>}
        <button type="button" className={phone ? "soft-button" : "button danger"} ref={setPrimary(!phone)} onClick={copy}>{say(language, "copy")}</button>
        {"share" in navigator && <button type="button" className="soft-button" onClick={() => void share()}>{say(language, "share")}</button>}
      </div>
      <p>{say(language, "smsHint")}</p>
      {notice && <p role="status">{notice}</p>}{problem && <p role="alert">{problem}</p>}
    </>}
    {phase === "ready" && <button type="button" className="soft-button sos-big" onClick={cancel}>{say(language, "close")}</button>}
  </dialog>;
}

/** The SOS button. It stays in a corner of the screen and works online and offline. */
export function EmergencyAlertButton({ language }: { language: Language }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="sos-button" onClick={() => setOpen(true)} aria-haspopup="dialog"
      aria-label={say(language, "sos")}>
      <span aria-hidden="true">SOS</span>
    </button>
    {open && <AlertDialog language={language} onClose={() => setOpen(false)} />}
  </>;
}
