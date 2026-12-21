import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useAuth } from "../auth/session";
import { Firewall } from "../prevention/Prevention";
import { QuickExit } from "../vault/PrivacyControls";
import { lockEvidenceViews } from "../vault/privacy";
import { useOnline } from "./network";
import { OfflineLibrary } from "./LibraryPanel";
import { EmergencyContactsSetup } from "../emergency/EmergencyAlert";

type Language = "en" | "si" | "ta";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

export function InstallationControls() {
  const [prompt, setPrompt] = useState<InstallEvent | null>(null);
  const [update, setUpdate] = useState<ServiceWorker | null>(null);
  const [shell, setShell] = useState(false);
  const [applying, setApplying] = useState(false);
  const [message, setMessage] = useState("");
  const requested = useRef(false);
  const finish = () => {
    if (requested.current) {
      requested.current = false;
      window.location.reload();
    }
  };
  useEffect(() => {
    const capture = (event: Event) => { event.preventDefault(); setPrompt(event as InstallEvent); };
    const installed = () => { setPrompt(null); setMessage("MEDUSA was installed."); };
    window.addEventListener("beforeinstallprompt", capture);
    window.addEventListener("appinstalled", installed);
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) {
      return () => { window.removeEventListener("beforeinstallprompt", capture); window.removeEventListener("appinstalled", installed); };
    }
    let alive = true;
    let registration: ServiceWorkerRegistration | undefined;
    const waiting = () => {
      if (alive) {
        const worker = registration?.waiting;
        setUpdate(worker?.state === "installed" && navigator.serviceWorker.controller &&
          navigator.serviceWorker.controller !== worker ? worker : null);
      }
    };
    const change = () => {
      if (requested.current) finish();
      else {
        setShell(Boolean(navigator.serviceWorker.controller));
        waiting();
      }
    };
    navigator.serviceWorker.addEventListener("controllerchange", change);
    let cleanup = () => {};
    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).then((registered) => {
      if (!alive) return;
      registration = registered;
      change();
      const interested = new Set<ServiceWorker>();
      const found = () => {
        if (registered.installing) { interested.add(registered.installing); registered.installing.addEventListener("statechange", waiting); }
      };
      found();
      registered.addEventListener("updatefound", found);
      cleanup = () => {
        registered.removeEventListener("updatefound", found);
        interested.forEach((worker) => worker.removeEventListener("statechange", waiting));
      };
    }).catch(() => { if (alive) setMessage("The offline application could not be prepared."); });
    return () => {
      alive = false;
      cleanup();
      navigator.serviceWorker.removeEventListener("controllerchange", change);
      window.removeEventListener("beforeinstallprompt", capture);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);
  return <section className="panel phase-panel">
    <h2>Install and update</h2>
    <p>{shell ? "The application shell is ready offline." : "Offline shell installation is available on a supported browser over HTTPS or localhost using the production build."}</p>
    <p>On supported Android and desktop browsers, use Install or Add to Home screen in the browser menu. Installing is optional and may leave an app icon visible.</p>
    {prompt && <button className="button" onClick={() => {
      void prompt.prompt().then(() => prompt.userChoice).finally(() => setPrompt(null));
    }}>Install MEDUSA</button>}
    {update && <><p>Save your work before updating. Updating locks local evidence and reloads this tab.</p>
      <button className="button" disabled={applying} onClick={() => {
        lockEvidenceViews();
        requested.current = true;
        setApplying(true);
        void navigator.serviceWorker.getRegistration().then((registration) => {
          const waiting = registration?.waiting;
          if (!waiting || waiting !== update || waiting.state !== "installed") {
            requested.current = false;
            setApplying(false);
            setUpdate(null);
            return;
          }
          const changed = () => {
            if (waiting.state === "activated") {
              waiting.removeEventListener("statechange", changed);
              finish();
            }
          };
          waiting.addEventListener("statechange", changed);
          waiting.postMessage("medusa-apply-update");
          window.setTimeout(() => {
            waiting.removeEventListener("statechange", changed);
            if (!requested.current) return;
            requested.current = false;
            setApplying(false); setMessage("Update could not be applied. Try again.");
          }, 15_000);
        }).catch(() => { requested.current = false; setApplying(false); setMessage("Update could not be applied. Try again."); });
      }}>{applying ? "Applying update…" : "Apply update"}</button></>}
    {message && <p role="status">{message}</p>}
  </section>;
}

export function OfflineWorkspace({ language }: { language: Language }) {
  const [checklist, setChecklist] = useState<string[]>([]);
  const [firewall, setFirewall] = useState(false);
  const online = useOnline();
  const auth = useAuth();
  return <main className="page reporting-workspace" id="main-content">
    <header className="vault-row"><h1>Offline workspace</h1><QuickExit /></header>
    <p role="status" className={online ? "status-note" : "status-note is-offline"}>{online ? "You are online." : "You are offline. Server features are unavailable."}</p>
    <p>You can use the tools on this page without signing in or going online. To open your Evidence Vault, sign in while you are online.</p>
    <nav aria-label="Offline navigation" className="vault-row">{auth.user ? <Link className="soft-button" to="/app/vault">Evidence Vault</Link> : <Link className="soft-button" to="/login">Sign in</Link>}
      <Link className="soft-button" to="/">Home</Link></nav>
    <EmergencyContactsSetup />
    <OfflineLibrary language={language} manage={Boolean(auth.user)} />
    <section className="panel phase-panel"><h2>Local privacy checklist</h2>
      <p>These checkmarks are kept for this visit.</p>
      {["Review who can see your profile.", "Check location sharing from a safer device.", "Think through changes to shared accounts."].map((line) =>
        <label className="report-check" key={line}><input type="checkbox" checked={checklist.includes(line)}
          onChange={(event) => setChecklist(event.target.checked ? [...checklist, line] : checklist.filter((value) => value !== line))} />{line}</label>)}
      <button className="soft-button" onClick={() => setFirewall((value) => !value)}>
        {firewall ? "Close sharing check" : "Check before sharing"}
      </button>
    </section>
    {firewall && <Firewall localOnly />}
    <InstallationControls />
  </main>;
}
