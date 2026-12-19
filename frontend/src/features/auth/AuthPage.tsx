import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation } from "react-router";
import { useAuth } from "./session";

export function AuthPage({ mode }: { mode: "login" | "register" }) {
  const auth = useAuth();
  const current = useLocation();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const register = mode === "register";
  const destination = current.state?.returnTo;
  if (auth.user) return <Navigate to={typeof destination === "string" && /^\/app(?:\/|$)/.test(destination) ? destination : "/app"} replace />;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setNotice("");
    setBusy(true);
    try {
      await auth.authenticate(mode, {
        email: String(form.get("email")).trim(),
        password: String(form.get("password")),
        ...(register ? { display_alias: String(form.get("display_alias")).trim(), language: String(form.get("language")) } : {}),
      });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to connect. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="auth-page">
    <section className="panel auth-panel">
      <Link className="page-eyebrow" to="/">MEDUSA</Link>
      <h1>{register ? "Create your account" : "Sign in"}</h1>
      <form className="phase-form" onSubmit={submit}>
        {register && <>
          <label>Display name<input name="display_alias" maxLength={80} required /></label>
          <label>Preferred language<select name="language"><option value="en">English</option><option value="si">සිංහල</option><option value="ta">தமிழ்</option></select></label>
        </>}
        <label>Email<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
        <label>Password<input name="password" type="password" autoComplete={register ? "new-password" : "current-password"} minLength={register ? 12 : 1} maxLength={128} required /></label>
        {register && <p>Use a passphrase of at least 12 characters.</p>}
        {notice && <p role="alert" className="phase-error">{notice}</p>}
        <button className="button full" disabled={busy || auth.status === "loading"}>{busy ? "Please wait…" : register ? "Create account" : "Sign in"}</button>
      </form>
      {!register && <p><Link to="/forgot-password">Forgot password?</Link></p>}
      <p>{register ? <Link to="/login">Already have an account? Sign in</Link> : <Link to="/register">Create an account</Link>}</p>
      <Link to="/offline">Open restricted offline tools</Link>
    </section>
  </main>;
}
