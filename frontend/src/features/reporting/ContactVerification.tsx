import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "../auth/session";
import { download } from "../vault/files";
import { useDiscreetMode } from "../vault/PrivacyControls";
import { buildReminder, discreetTitle, neutralTitles, type Repeat } from "./reminders";

export type VerificationStatus = "pending" | "mutually_verified" | "revoked";
type Check = {
  state: "none" | "waiting_for_join" | "compare" | "waiting_for_other";
  role?: "initiator" | "responder";
  expires_at?: string;
  comparison_code?: string | null;
  invite_code?: string;
  verification_status: VerificationStatus;
};

const POLL_MS = 3000;
const post = (data?: unknown) => ({ method: "POST", ...(data === undefined ? {} : { body: JSON.stringify(data) }) });

/** Verified: both people compared the same code. Pending: a check has started. Not verified: anything else. */
export function VerificationBadge({ status, checking = false }: { status: VerificationStatus; checking?: boolean }) {
  return status === "mutually_verified"
    ? <span className="verify-badge verified">Verified with each other</span>
    : checking ? <span className="verify-badge pending">Pending</span>
    : <span className="verify-badge">Not verified</span>;
}

/** Mutual verification: both people use MEDUSA, exchange an invite code outside the app and compare a second code. */
export function VerificationPanel({ contactId, status, onStatus }: {
  contactId: string; status: VerificationStatus; onStatus: (status: VerificationStatus) => void;
}) {
  const [check, setCheck] = useState<Check | null>(null);
  const [invite, setInvite] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const base = `/trusted-contacts/${contactId}/verification`;
  const previous = useRef<Check["state"]>("none");

  const apply = useCallback((next: Check) => {
    if (previous.current !== "none" && next.state === "none") {
      setMessage(next.verification_status === "mutually_verified"
        ? "You are now verified with each other."
        : "The check ended. If it expired or the codes did not match, start a new check together.");
      setInvite("");
    }
    previous.current = next.state;
    setCheck((current) => ({ ...next, invite_code: next.invite_code ?? (next.state === "waiting_for_join" ? current?.invite_code : undefined) }));
    onStatus(next.verification_status);
  }, [onStatus]);

  useEffect(() => {
    const controller = new AbortController();
    previous.current = "none";
    setCheck(null); setMessage(""); setError(""); setInvite("");
    api<Check>(base, { signal: controller.signal }).then(apply)
      .catch(() => { if (!controller.signal.aborted) setError("Verification status could not be loaded."); });
    return () => controller.abort();
  }, [base]); // eslint-disable-line react-hooks/exhaustive-deps

  // Follow the other person's progress while a check is open.
  useEffect(() => {
    if (!check || check.state === "none") return;
    const controller = new AbortController();
    const timer = window.setInterval(() => {
      api<Check>(base, { signal: controller.signal }).then(apply).catch(() => undefined);
    }, POLL_MS);
    return () => { window.clearInterval(timer); controller.abort(); };
  }, [base, check?.state, apply]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(action: () => Promise<void>) {
    setBusy(true); setError(""); setMessage("");
    try { await action(); } finally { setBusy(false); }
  }

  const start = () => run(async () => {
    try { apply(await api<Check>(base, post())); } catch { setError("A check could not be started. Try again."); }
  });

  const join = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run(async () => {
      try { apply(await api<Check>(`${base}/join`, post({ code: invite }))); setInvite(""); }
      catch (failure) {
        setError(failure instanceof ApiError && failure.status === 429
          ? "Too many codes were tried. Wait an hour and try again."
          : "This code is not valid or has expired. Ask for a new one.");
      }
    });
  };

  const confirm = (matches: boolean) => run(async () => {
    try {
      const { result } = await api<{ result: string }>(`${base}/confirm`, post({ matches }));
      apply(await api<Check>(base));
      if (result === "mismatch") setMessage("The codes did not match, so neither of you is verified. Start a new check together in person or on a trusted call.");
    } catch {
      setError("The check is no longer open. Start a new one together.");
      api<Check>(base).then(apply).catch(() => undefined);
    }
  });

  const cancel = () => run(async () => {
    try { await api(base, { method: "DELETE" }); previous.current = "none"; apply(await api<Check>(base)); setMessage("Check cancelled."); }
    catch { setError("The check could not be cancelled."); }
  });

  const unverify = () => run(async () => {
    try {
      const result = await api<{ verification_status: VerificationStatus }>(`${base}/reset`, post());
      previous.current = "none"; onStatus(result.verification_status); apply(await api<Check>(base));
      setMessage("This contact is no longer marked as verified on your device list.");
    } catch { setError("Verification could not be removed."); }
  });

  const expires = check?.expires_at ? new Date(check.expires_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";

  return <section className="panel phase-panel verify-panel" aria-labelledby="verify-title">
    <div className="vault-row"><h2 id="verify-title">Verify with each other</h2><VerificationBadge status={status}
      checking={!!check && check.state !== "none"} /></div>
    <p>Verified means you both checked the same code, so you know this contact is really the person you think.</p>
    <p>Both of you need MEDUSA. Meet in person or call on a number you already trust. One of you starts a check and reads out the invite code, and the other enters it. Then both screens show a comparison code to check together.</p>
    {!check && !error && <p role="status">Loading verification…</p>}

    {check?.state === "none" && <>
      <div className="vault-row">
        <button className="button" disabled={busy} onClick={() => void start()}>Start a check</button>
        {status === "mutually_verified" && <button className="soft-button" disabled={busy} onClick={() => void unverify()}>Mark as not verified</button>}
      </div>
      <form className="phase-form" onSubmit={join}>
        <label>Invite code from this person<input value={invite} onChange={(event) => setInvite(event.target.value)}
          autoComplete="off" spellCheck={false} maxLength={16} required /></label>
        <button className="soft-button" disabled={busy}>Join their check</button>
      </form>
    </>}

    {check?.state === "waiting_for_join" && <>
      <p>Read this invite code to the other person. Do not send it through an app you think may be monitored.</p>
      {check.invite_code
        ? <p className="verify-code" data-user-content aria-label="Invite code">{check.invite_code}</p>
        : <p>The invite code is shown only once. Cancel and start a new check if you no longer have it.</p>}
      <p><span>It works once and expires at</span> <span data-user-content>{expires}</span>.</p>
      <p role="status">Waiting for the other person to enter the code…</p>
      <button className="soft-button" disabled={busy} onClick={() => void cancel()}>Cancel check</button>
    </>}

    {check?.state === "compare" && <>
      <p>Comparison code</p>
      <p className="verify-code" data-user-content aria-label="Comparison code">{check.comparison_code}</p>
      <p>Ask the other person to read the code on their screen. Only confirm if both codes are exactly the same.</p>
      <div className="vault-row">
        <button className="button" disabled={busy} onClick={() => void confirm(true)}>Codes match</button>
        <button className="soft-button" disabled={busy} onClick={() => void confirm(false)}>Codes do not match</button>
      </div>
    </>}

    {check?.state === "waiting_for_other" && <>
      <p role="status">You confirmed. Waiting for the other person to confirm on their device…</p>
      <button className="soft-button" disabled={busy} onClick={() => void cancel()}>Cancel check</button>
    </>}

    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}

function localInput(date: Date) {
  const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return shifted.toISOString().slice(0, 16);
}

/** Opt-in reminder in the user's own calendar app. Generated on the device; MEDUSA stores and sends nothing. */
export function CheckInReminders() {
  const discreet = useDiscreetMode();
  const [title, setTitle] = useState<string>(neutralTitles[0]);
  const [custom, setCustom] = useState("");
  const [when, setWhen] = useState(() => localInput(new Date(Date.now() + 24 * 3600_000)));
  const [repeat, setRepeat] = useState<Repeat>("none");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus(""); setError("");
    const start = new Date(when);
    if (Number.isNaN(start.getTime())) { setError("Choose a valid date and time."); return; }
    const chosen = discreet ? discreetTitle : title === "custom" ? custom : title;
    download(new Blob([buildReminder({ title: chosen, start, repeat })], { type: "text/calendar" }), "reminder.ics");
    setStatus("Calendar file created. Open it to add the reminder to your calendar.");
  }

  return <section className="panel phase-panel" aria-labelledby="reminder-title">
    <h2 id="reminder-title">Check-in reminders (optional)</h2>
    <p>Add a reminder to your own calendar to check in with someone you trust. The file is created on this device. MEDUSA does not store it, send it or contact anyone.</p>
    <p>The reminder has a neutral title and no details. It does not mention MEDUSA, contacts or cases. Anyone who can see your calendar can still see the title and time.</p>
    {discreet && <p className="safeshare-hint">Discreet mode is on, so the reminder is simply called “Reminder”.</p>}
    <form className="phase-form" onSubmit={save}>
      {!discreet && <label>Reminder title<select value={title} onChange={(event) => setTitle(event.target.value)}>
        {neutralTitles.map((item) => <option key={item} value={item}>{item}</option>)}
        <option value="custom">Your own title</option>
      </select></label>}
      {!discreet && title === "custom" && <label>Your own title<input value={custom} maxLength={60} required
        onChange={(event) => setCustom(event.target.value)} autoComplete="off" /></label>}
      <label>Date and time<input type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} required /></label>
      <label>Repeat<select value={repeat} onChange={(event) => setRepeat(event.target.value as Repeat)}>
        <option value="none">Does not repeat</option><option value="daily">Every day</option><option value="weekly">Every week</option>
      </select></label>
      <button className="soft-button">Download calendar file</button>
    </form>
    {status && <p role="status">{status}</p>}{error && <p role="alert">{error}</p>}
  </section>;
}
