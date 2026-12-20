import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { confirmPasswordReset, requestPasswordReset } from "./session";

function storedLanguage() {
  const saved = localStorage.getItem("medusa-language");
  return saved === "si" || saved === "ta" ? saved : "en";
}

export function ForgotPasswordPage() {
  const [sent, setSent] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setNotice("");
    setBusy(true);
    try {
      const result = await requestPasswordReset(String(form.get("email")).trim(), storedLanguage());
      setSent(result.message);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to connect. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="auth-page">
    <section className="panel auth-panel">
      <Link className="page-eyebrow" to="/">MEDUSA</Link>
      <h1>Choose a new password</h1>
      {sent ? <>
        <p role="status" className="reset-sent">{sent}</p>
        <p>The link works once and expires soon. If someone else can access your inbox, consider whether receiving a reset email is safe for you.</p>
      </> : <form className="phase-form" onSubmit={submit}>
        <p>Enter the email you use for MEDUSA to request a single-use password reset link. Use an inbox only you can access if possible.</p>
        <label>Email<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
        {notice && <p role="alert" className="phase-error">{notice}</p>}
        <button className="button full" disabled={busy}>{busy ? "Please wait…" : "Send reset link"}</button>
      </form>}
      <p className="reset-note">Changing your password does not unlock the Evidence Vault. The vault passphrase stays on this device and cannot be reset.</p>
      <Link to="/login">Back to sign in</Link>
    </section>
  </main>;
}

function readToken(hash: string) {
  const value = new URLSearchParams(hash.slice(1)).get("token") ?? "";
  return /^[A-Za-z0-9_-]{32,128}$/.test(value) ? value : "";
}

export function ResetPasswordPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [token, setToken] = useState(() => readToken(location.hash));
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!location.hash) return;
    // A link opened in a tab already on this page arrives as a hash change, not a new page.
    setToken(readToken(location.hash));
    setDone(false);
    setNotice("");
    // Remove the token from the address bar and history as soon as it has been read.
    navigate({ pathname: location.pathname }, { replace: true });
  }, [location.hash, location.pathname, navigate]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password"));
    setNotice("");
    if (password !== String(form.get("confirm"))) {
      setNotice("The two passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      await confirmPasswordReset(token, password);
      setDone(true);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to connect. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="auth-page">
    <section className="panel auth-panel">
      <Link className="page-eyebrow" to="/">MEDUSA</Link>
      <h1>Set a new password</h1>
      {done ? <>
        <p role="status" className="reset-sent">Your password was changed. You were signed out on every device.</p>
        <Link className="button full" to="/login">Sign in</Link>
      </> : !token ? <>
        <p role="alert" className="phase-error">This reset link is invalid, already used or expired. Request a new one.</p>
        <Link className="button full" to="/forgot-password">Request a new link</Link>
      </> : <form className="phase-form" onSubmit={submit}>
        <label>New password<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
        <label>Confirm new password<input name="confirm" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
        <p>Use a passphrase of at least 12 characters.</p>
        {notice && <p role="alert" className="phase-error">{notice}</p>}
        <button className="button full" disabled={busy}>{busy ? "Please wait…" : "Change password"}</button>
      </form>}
      <p className="reset-note">Changing your password does not unlock the Evidence Vault. The vault passphrase stays on this device and cannot be reset.</p>
      <Link to="/login">Back to sign in</Link>
    </section>
  </main>;
}
