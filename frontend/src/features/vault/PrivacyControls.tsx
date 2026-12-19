import { createContext, useContext, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { api } from "../auth/session";
import { lockEvidenceViews, quickExit } from "./privacy";

type Preferences = { discreet_mode: boolean; quick_exit_url: string };
const defaults: Preferences = { discreet_mode: false, quick_exit_url: "https://www.google.com/" };
const Privacy = createContext<{
  preferences: Preferences; loading: boolean; unavailable: boolean;
  save: (value: Preferences) => Promise<void>;
}>({ preferences: defaults, loading: true, unavailable: false, save: async () => undefined });

export function PrivacyProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState(defaults);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api<Preferences>("/users/me/preferences", { signal: controller.signal })
      .then(setPreferences).catch(() => { if (!controller.signal.aborted) setUnavailable(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!preferences.discreet_mode) return;
    const title = document.title;
    document.title = "Workspace";
    window.addEventListener("blur", lockEvidenceViews);
    return () => { document.title = title; window.removeEventListener("blur", lockEvidenceViews); };
  }, [preferences.discreet_mode]);

  async function save(value: Preferences) {
    const next = await api<Preferences>("/users/me/preferences", { method: "PATCH", body: JSON.stringify(value) });
    setPreferences(next);
    setUnavailable(false);
  }

  return <Privacy.Provider value={{ preferences, loading, unavailable, save }}>
    <div className={preferences.discreet_mode ? "discreet-workspace" : undefined}>{children}</div>
  </Privacy.Provider>;
}

/** True while discreet mode is on, or while preferences are still loading or unavailable (fail closed). */
export function useDiscreetMode() {
  const { preferences, loading, unavailable } = useContext(Privacy);
  return preferences.discreet_mode || loading || unavailable;
}

export function QuickExit() {
  const { preferences } = useContext(Privacy);
  return <button className="soft-button quick-exit" onClick={() => quickExit(preferences.quick_exit_url)}
    title="Lock evidence and leave this site. Device and network records may remain.">Quick Exit</button>;
}

export function PrivacyControls() {
  const { preferences, loading, unavailable, save } = useContext(Privacy);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const url = String(data.get("destination")).trim();
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const destination = new URL(url);
      if (destination.protocol !== "https:" || destination.username || destination.password ||
        destination.origin === location.origin) throw new Error("Enter an HTTPS address outside MEDUSA.");
      await save({ discreet_mode: data.has("discreet"), quick_exit_url: url });
      setNotice("Privacy settings saved.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to save privacy settings.");
    } finally { setBusy(false); }
  }

  return <div className="page"><section className="panel phase-panel">
    <h1>Privacy controls</h1>
    <Link to="/offline">Offline tools and installation</Link>
    <p>Quick Exit locks the vault, clears its previews and opens your chosen destination. Installed icons, browser history, downloads, operating-system activity and network records may remain.</p>
    {loading ? <p role="status">Loading settings…</p> :
      <form className="phase-form" key={JSON.stringify(preferences)} onSubmit={submit}>
        <label className="privacy-check"><input name="discreet" type="checkbox" defaultChecked={preferences.discreet_mode} />
          Discreet mode uses a neutral tab title and locks the vault when the window loses focus.</label>
        <label>Quick Exit destination<input name="destination" type="url" defaultValue={preferences.quick_exit_url}
          maxLength={255} required /></label>
        {unavailable && <p role="status">Saved settings are unavailable. Quick Exit uses its default destination.</p>}
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert">{error}</p>}
        <button className="button" disabled={busy}>Save privacy settings</button>
      </form>}
  </section></div>;
}
