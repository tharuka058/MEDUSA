import { createContext, useContext, useEffect, useState, useReducer, type ReactNode } from "react";
import { api } from "../auth/session";
import { calculatorKey, idleKey, deviceSetting, lockEvidenceViews, quickExit } from "./privacy";
import { Link } from "react-router";
import { useConfirm } from "../shared/ConfirmDialog";
import { AccountControls } from "./AccountControls";
import "./privacy.css";

type Preferences = { sensitive_notifications_enabled: boolean; discreet_mode: boolean; quick_exit_url: string };
const defaults: Preferences = { sensitive_notifications_enabled: false, discreet_mode: false, quick_exit_url: "https://www.google.com/" };
const Privacy = createContext<{
  preferences: Preferences; loading: boolean; unavailable: boolean;
  retry: () => void; save: (value: Partial<Preferences>) => Promise<void>;
}>({ preferences: defaults, loading: true, unavailable: false, retry: () => {}, save: async () => undefined });

export function PrivacyProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState(defaults);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, retry] = useReducer(n => n + 1, 0);
  useEffect(() => {
    setLoading(true);
    const controller = new AbortController();
    api<Preferences>("/users/me/preferences", { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) { setPreferences(value); setUnavailable(false); } }).catch(() => { if (!controller.signal.aborted) setUnavailable(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    if (!preferences.discreet_mode && !unavailable && !loading) return;
    const title = document.title;
    document.title = "Workspace";
    window.addEventListener("blur", lockEvidenceViews);
    return () => { document.title = title; window.removeEventListener("blur", lockEvidenceViews); };
  }, [preferences.discreet_mode, unavailable, loading]);

  async function save(value: Partial<Preferences>) {
    const next = await api<Preferences>("/users/me/preferences", { method: "PATCH", body: JSON.stringify(value) });
    setPreferences(next);
    setUnavailable(false);
  }

  return <Privacy.Provider value={{ preferences, loading, unavailable, retry, save }}>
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


const sites = [
  ["Google", "https://www.google.com/"],
  ["Wikipedia", "https://www.wikipedia.org/"],
  ["Weather", "https://weather.com/"],
];

export function PrivacyControls() {
  const { preferences, loading, unavailable, retry, save } = useContext(Privacy);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [custom, setCustom] = useState(false);
  const [calc, setCalc] = useState(() => deviceSetting(calculatorKey) === "1");
  const [minutes, setMinutes] = useState(() => deviceSetting(idleKey) || "5");
  const [dialog, ask] = useConfirm();
  const [external, setExternal] = useState<{enabled:boolean;available:boolean}|null>(null);
  useEffect(()=>{
    const controller = new AbortController();
    api<{external_ai:{enabled:boolean;available:boolean}}>("/integrations",{signal:controller.signal})
      .then(result=>{if(!controller.signal.aborted) setExternal(result.external_ai ?? null);})
      .catch(()=>{ /* Keep status unknown until it can be verified. */ });
    return ()=>controller.abort();
  },[]);
  const url = preferences.quick_exit_url;
  const preset = sites.some(([, site]) => url === site);
  const destination = custom ? "custom" : calc ? "calculator" : preset ? url : "custom";

  async function change(patch: Partial<Preferences>) {
    if (loading || unavailable || busy) return;
    setError(""); setNotice(""); setBusy(true);
    try {
      await save(patch);
      if (patch.quick_exit_url) {
        if (calc) localStorage.removeItem(calculatorKey);
        setCalc(false); setCustom(false);
      }
      setNotice("Privacy settings saved.");
    } catch {
      setError("Could not confirm this change. Reload to check your settings.");
    } finally { setBusy(false); }
  }

  function local(key: string, value: string) {
    setNotice(""); setError("");
    try {
      localStorage.setItem(key, value);
      if (key === idleKey) setMinutes(value);
      else { setCalc(true); setCustom(false); }
      setNotice("Saved in this browser.");
    } catch { setError("Browser storage is unavailable."); }
  }

  return <div className="page privacy-center">
    <header><h1>Privacy settings</h1>
      <p>Quick Exit locks your vault and hides previews. History, downloads and the app icon may remain.</p>
    </header>
    <section className="panel phase-panel">
      <h2>Quick Exit</h2>
      {loading ? <p role="status">Loading settings…</p> : unavailable ?
        <div><p role="alert">Saved settings are unavailable. Editing is paused.</p>
          <button className="soft-button" onClick={retry}>Retry</button></div> :
      <>
        <label className="pc-switch"><span>Discreet mode</span>
          <input type="checkbox" role="switch" checked={preferences.discreet_mode} disabled={busy}
            onChange={e => void change({discreet_mode:e.target.checked})} /></label>
        <p>Use a neutral tab title and lock the vault when the window loses focus.</p>
        <label>Quick Exit destination
          <select disabled={busy} value={destination} onChange={e => {
            const v = e.target.value;
            if (v === "custom") { setCustom(true); setNotice(""); setError(""); }
            else if (v === "calculator") local(calculatorKey,"1");
            else void change({quick_exit_url:v});
          }}>
            {sites.map(([label, site]) => <option value={site} key={site}>{label}</option>)}
            <option value="calculator">Calculator</option><option value="custom">Custom website</option>
          </select></label>
        {destination === "custom" && <form className="phase-form" onSubmit={e => {
          e.preventDefault();
          try {
            const parsed = new URL(String(new FormData(e.currentTarget).get("destination")).trim());
            if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.origin === location.origin) throw Error();
            void change({quick_exit_url:parsed.href});
          } catch {setNotice("");setError("Enter an HTTPS address outside MEDUSA.");}
        }}>
          <label>Website address<input key={url} type="url" name="destination" defaultValue={preset ? "" : url} maxLength={255} required disabled={busy} /></label>
          <button className="button" disabled={busy}>Save website</button>
          {custom && <button type="button" className="soft-button" onClick={()=>setCustom(false)}>Cancel</button>}
        </form>}
        <p>Websites sync to your account. Calculator applies to everyone in this browser and requires sign-in again.</p>
        <button className="soft-button" disabled={busy || custom} onClick={() => ask({
          title:"Test Quick Exit", description:"This leaves the page now. Unsaved work may be lost.",
          confirmLabel:"Leave now", onConfirm:()=>quickExit(url)
        })}>Test Quick Exit</button>
        <label className="pc-switch"><span>Sensitive notifications</span>
          <input type="checkbox" role="switch" disabled={busy} checked={!!preferences.sensitive_notifications_enabled}
            onChange={e=>void change({sensitive_notifications_enabled:e.target.checked})}/></label>
        <p>Preference only. This version sends no notifications.</p>
      </>}
      <label>Vault auto-lock in this browser
        <select value={minutes} onChange={e=>local(idleKey,e.target.value)}>
          <option value="1">1 minute</option><option value="2">2 minutes</option><option value="5">5 minutes</option>
        </select></label>
      <p>Applies the next time you unlock the vault.</p>
      <div role="status">{busy ? "Saving…" : notice}</div>
      {error && <p role="alert">{error}</p>}
    </section>
    <section className="panel phase-panel"><h2>Data and sharing</h2>
      <Link className="pc-link" to="/app/module/integrations"><span>Get a second opinion</span>
        <strong>{external === null ? "Check status" : !external.available ? "Unavailable" : external.enabled ? "On" : "Off"}</strong></Link>
      <Link className="pc-link" to="/app/module/integrations#sync-heading">Save evidence details</Link>
      <Link className="pc-link" to="/app/vault">Evidence Vault</Link>
      <Link className="pc-link" to="/app/reports">Export a case report</Link>
      <button className="soft-button" onClick={()=>ask({title:"Clear temporary views",
        description:"Reload this tab and discard unsaved work. Saved drafts, encrypted evidence, downloads and history remain.",
        confirmLabel:"Clear and reload", onConfirm:()=>{lockEvidenceViews();location.reload();}})}>Clear temporary views</button>
    </section>
    <AccountControls />
    {dialog}
  </div>;
}
