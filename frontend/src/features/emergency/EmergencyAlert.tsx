import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import {
  alertMessage, cleanPhone, loadContacts, MAX_CONTACTS, saveContacts, smsLink, validPhone,
  type EmergencyContact, type Fix, type Language,
} from "./emergency";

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

type Locating = "finding" | "found" | "denied" | "failed" | "unsupported";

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

function AlertDialog({ language, onClose }: { language: Language; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const contacts = useEmergencyContacts();
  const [fix, setFix] = useState<Fix | null>(null);
  const [locating, setLocating] = useState<Locating>("finding");
  const [message, setMessage] = useState(() => alertMessage(language, null));
  const [edited, setEdited] = useState(false);
  const [shareError, setShareError] = useState("");
  const [notice, setNotice] = useState("");
  const phone = canSendSms();
  const primary = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    // Opening the dialog moves focus to its first control; put it on the action that matters on this device.
    primary.current?.focus();
    return () => { element?.close(); };
  }, []);
  function locate() {
    if (!("geolocation" in navigator)) { setLocating("unsupported"); return; }
    setLocating("finding");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setFix({ latitude: position.coords.latitude, longitude: position.coords.longitude,
          accuracy: position.coords.accuracy, time: position.timestamp });
        setLocating("found");
      },
      (failure) => setLocating(failure.code === failure.PERMISSION_DENIED ? "denied" : "failed"),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  }
  useEffect(locate, []);
  useEffect(() => { if (!edited) setMessage(alertMessage(language, fix)); }, [language, fix, edited]);
  async function share() {
    setShareError("");
    try { await navigator.share({ text: message }); }
    catch (failure) { if ((failure as Error).name !== "AbortError") setShareError("Sharing is not available. Use SMS instead."); }
  }
  function copy() {
    setShareError(""); setNotice("");
    navigator.clipboard.writeText(message).then(() => setNotice("Message copied. Paste it into SMS or WhatsApp to each person."))
      .catch(() => setShareError("Copying is not available. Select the message and copy it yourself."));
  }
  const ready = contacts.length > 0;
  return <dialog ref={dialog} className="panel phase-panel vault-dialog emergency-dialog" aria-labelledby="emergency-dialog-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <h2 id="emergency-dialog-title">Send a danger alert</h2>
    {!ready ? <>
      <p role="alert">No danger alert contacts are saved on this device yet. Add someone below, or call the police now.</p>
      <EmergencyContactsSetup />
    </> : <>
      <p className={`status-note ${locating === "found" ? "" : "is-offline"}`} role="status">
        {locating === "finding" && "Finding your location…"}
        {locating === "found" && "Your location is in the message."}
        {locating === "denied" && "Location is turned off for this site. You can still send the alert without it."}
        {locating === "failed" && "Your location could not be found. You can still send the alert, or try again."}
        {locating === "unsupported" && "This browser cannot share your location. You can still send the alert."}
      </p>
      {locating === "found" && fix && fix.accuracy > 1000 && <p className="status-note is-offline">
        Your location is only approximate. On a computer it usually comes from your internet connection. A phone with GPS is much more accurate.</p>}
      {(locating === "failed" || locating === "denied") && <button type="button" className="soft-button" onClick={locate}>Try location again</button>}
      <p>The alert goes to:</p>
      <ul className="emergency-recipients">{contacts.map((contact, index) =>
        <li key={`${contact.phone}-${index}`} data-user-content>{contact.name} ({contact.phone})</li>)}</ul>
      <label>Message<textarea data-user-content value={message} maxLength={600} rows={5}
        onChange={(event) => { setMessage(event.target.value); setEdited(true); }} /></label>
      <div className="emergency-actions">
        <a className={phone ? "button danger" : "soft-button"} ref={(node) => { if (phone) primary.current = node; }} href={smsLink(contacts, message)}
          onClick={() => { setNotice(phone ? "Your messaging app should open now. The alert is sent only after you press Send there."
            : "If no messaging app opened, this device cannot send SMS. Copy the message instead."); }}>Open SMS with the alert</a>
        <button type="button" className={phone ? "soft-button" : "button danger"} ref={(node) => { if (!phone) primary.current = node; }} onClick={copy}>Copy message</button>
        {"share" in navigator && <button type="button" className="soft-button" onClick={() => void share()}>Share another way</button>}
      </div>
      <p>Your messaging app opens with the message and numbers filled in. Press Send there. SMS works without internet if you have mobile signal.</p>
      {notice && <p role="status">{notice}</p>}{shareError && <p role="alert">{shareError}</p>}
    </>}
    <div className="emergency-actions">
      <a className="soft-button" href="tel:119">Call Police 119</a>
      <a className="soft-button" href="tel:109">Call Women and Children Bureau 109</a>
      <button type="button" className="soft-button" ref={(node) => { if (!ready) primary.current = node; }} onClick={onClose}>Close</button>
    </div>
  </dialog>;
}

/** The SOS button. It stays in a corner of the screen and works online and offline. */
export function EmergencyAlertButton({ language }: { language: Language }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="sos-button" onClick={() => setOpen(true)} aria-haspopup="dialog"
      aria-label="SOS: send a danger alert to your contacts">
      <span aria-hidden="true">SOS</span>
    </button>
    {open && <AlertDialog language={language} onClose={() => setOpen(false)} />}
  </>;
}
