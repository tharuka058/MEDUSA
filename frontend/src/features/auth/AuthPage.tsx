import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation } from "react-router";
import { ApiError, useAuth } from "./session";
import type { Language } from "../../app/i18n";
import { useOnline } from "../offline/network";

export function AuthPage({ mode, language, setLanguage }: { mode: "login" | "register"; language: Language; setLanguage: (language: Language) => void }) {
  const auth = useAuth();
  const current = useLocation();
  const online = useOnline();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);
  const register = mode === "register";
  const destination = current.state?.returnTo;
  if (auth.user) return <Navigate to={typeof destination === "string" && /^\/app(?:\/|$)/.test(destination) ? destination : "/app"} replace />;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setNotice("");
    if (busy) return;
    if (register && !String(form.get("display_alias")).trim()) {
      setNotice("Please enter a nickname.");
      return;
    }
    setBusy(true);
    setVisible(false);
    try {
      await auth.authenticate(mode, {
        email: String(form.get("email")).trim(),
        password: String(form.get("password")),
        ...(register ? { display_alias: String(form.get("display_alias")).trim(), language: String(form.get("language")) } : {}),
      });
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401) setNotice("Check your email and password, then try again.");
        else if (error.status === 429) setNotice("Too many attempts. Wait a minute before trying again.");
        else if (error.status === 409) setNotice("We couldn't create your account. Check your details or try signing in.");
        else if (error.status === 400 && register) setNotice("Check your email, nickname and password. Choose a longer, less predictable password.");
        else setNotice(error.message);
      } else setNotice("We couldn't connect to MEDUSA. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="auth-page">
    <section className="panel auth-panel">
      <Link className="page-eyebrow" to="/">MEDUSA</Link>
      <h1>{register ? "Create your account" : "Sign in"}</h1>
      <p className="auth-intro">{register ? "Use a nickname and an email you can access privately." : "Welcome back. Take your time."}</p>
      <form className="phase-form" onSubmit={submit} aria-busy={busy}>
        <label>Preferred language<select name="language" value={language} disabled={busy} onChange={(event) => setLanguage(event.target.value as Language)}><option value="en">English</option><option value="si">සිංහල</option><option value="ta">தமிழ்</option></select></label>
        {register && <>
          <label>Display name<input name="display_alias" autoComplete="nickname" aria-describedby="alias-tip" maxLength={80} required /></label>
          <p id="alias-tip">You can use a nickname to keep your real name private.</p>
        </>}
        <label>Email<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
        <div>
          <label htmlFor="auth-password">Password</label>
          <div className="password-entry">
            <input id="auth-password" name="password" type={visible ? "text" : "password"} autoComplete={register ? "new-password" : "current-password"} aria-describedby={register ? "password-tip" : undefined} minLength={register ? 12 : 1} maxLength={128} required />
            <button className="soft-button" type="button" disabled={busy} aria-controls="auth-password" onClick={() => setVisible(!visible)}>
              {visible ? "Hide password" : "Show password"}
            </button>
          </div>
          {register && <p id="password-tip">Use a passphrase of at least 12 characters.</p>}
        </div>
        {!online && <p role="status">You are offline. You can still use the offline tools below.</p>}
        {notice && <p role="alert" className="phase-error">{notice}</p>}
        <button className="button full" disabled={busy || !online || auth.status === "loading"}>{busy ? "Please wait…" : register ? "Create account" : "Sign in"}</button>
      </form>
      {!register && <p><Link to="/forgot-password">Forgot password?</Link></p>}
      <p>{register ? <Link to="/login" state={current.state}>Already have an account? Sign in</Link> : <Link to="/register" state={current.state}>Create an account</Link>}</p>
      <Link to="/offline">Use offline tools instead</Link>
    </section>
  </main>;
}
