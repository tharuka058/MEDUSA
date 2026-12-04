import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { publicResource, useAuth } from "../auth/session";
import { Firewall } from "../prevention/Prevention";
import { QuickExit } from "../vault/PrivacyControls";
import { lockEvidenceViews } from "../vault/privacy";
import { useOnline } from "./network";

type Language = "en" | "si" | "ta";
type PublicLesson = { slug: string; title: string; objective: string; content: string; scenario: string };
type Resource = { slug: string; name: string; explanation: string; source: string; url: string; limitations: string; last_verified: string };
type Pack = { lessons: PublicLesson[]; resources: Resource[]; downloaded: string };
const packCache = "medusa-public-reference-v1";
const packUrl = (language: Language) => `/public-reference/${language}.json`;

function pick<T>(input: unknown, keys: string[]): T[] {
  if (!Array.isArray(input) || input.length > 100) throw new Error("Public resource format unavailable.");
  return input.map((row) => {
    if (!row || keys.some((key) => typeof row[key] !== "string" || row[key].length > 10_000)) {
      throw new Error("Public resource format unavailable.");
    }
    return Object.fromEntries(keys.map((key) => [key, row[key]])) as T;
  });
}

async function downloadPack(language: Language, signal: AbortSignal) {
  const [academy, directory] = await Promise.all([
    publicResource(`/academy/public-lessons?language=${language}`, signal), publicResource("/resources", signal),
  ]);
  const pack = {
    lessons: pick<PublicLesson>(academy.items, ["slug", "title", "objective", "content", "scenario"]),
    resources: pick<Resource>(directory.items, ["slug", "name", "explanation", "source", "url", "limitations", "last_verified"])
      .filter((item) => item.url.startsWith("https://")),
    downloaded: new Date().toISOString(),
  };
  const cache = await caches.open(packCache);
  signal.throwIfAborted();
  await cache.put(packUrl(language), new Response(JSON.stringify(pack), { headers: { "Content-Type": "application/json" } }));
  return pack;
}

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
  const [pack, setPack] = useState<Pack | null>(null);
  const [checklist, setChecklist] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [firewall, setFirewall] = useState(false);
  const download = useRef<AbortController | null>(null);
  const online = useOnline();
  const auth = useAuth();
  useEffect(() => {
    let active = true;
    setPack(null); setMessage(""); setBusy(false);
    if ("caches" in window) {
      caches.open(packCache).then((cache) => cache.match(packUrl(language)))
        .then((response) => response?.json())
        .then((value) => { if (active) setPack(value ?? null); })
        .catch(() => { if (active) setMessage("The saved library could not be opened."); });
    }
    return () => { active = false; download.current?.abort(); };
  }, [language]);
  async function savePack() {
    const request = new AbortController();
    download.current = request;
    setBusy(true); setMessage("");
    try {
      const result = await downloadPack(language, request.signal);
      if (!request.signal.aborted) { setPack(result); setMessage("Public library downloaded."); }
    } catch (error) {
      if (!request.signal.aborted) setMessage(error instanceof Error ? error.message : "Download failed.");
    } finally { if (!request.signal.aborted) setBusy(false); }
  }
  return <main className="page reporting-workspace" id="main-content">
    <header className="vault-row"><h1>Offline workspace</h1><QuickExit /></header>
    <p role="status">{online ? "You are online." : "You are offline. Server features are unavailable."}</p>
    <p>Local inspection works without an account. A fresh offline launch cannot restore a private session. Sign in online to open your vault.</p>
    <nav aria-label="Offline navigation"><Link to="/">Home</Link>{" · "}{auth.user ? <Link to="/app/vault">Evidence Vault</Link> : <Link to="/login">Sign in</Link>}</nav>
    <section className="panel phase-panel">
      <h2>Public offline library</h2>
      <button className="button" disabled={!online || busy || !("caches" in window)} onClick={() => void savePack()}>Download public library</button>
      {message && <p role="status">{message}</p>}
      {!pack && <p>No public library downloaded for this language.</p>}
      {pack && <>
        <p>Saved {new Date(pack.downloaded).toLocaleDateString()}. Go online to check current official guidance.</p>
        {language !== "en" && <p>Draft translations need native-speaker review. Official guidance may appear in English.</p>}
        <div lang={language}>{pack.lessons.map((lesson) => <details key={lesson.slug}>
          <summary>{lesson.title}</summary><p><strong>{lesson.objective}</strong></p><p>{lesson.content}</p><p>{lesson.scenario}</p>
        </details>)}</div>
        {pack.resources.map((item) => <details key={item.slug}><summary>{item.name}</summary>
          <p>{item.explanation}</p><p>{item.limitations}</p><p>{item.last_verified}</p>
          <a href={item.url} target="_blank" rel="noreferrer">{item.source}</a>
        </details>)}
      </>}
    </section>
    <section className="panel phase-panel"><h2>Local privacy checklist</h2>
      <p>These checkmarks are kept for this visit.</p>
      {["Review who can see your profile.", "Check location sharing from a safer device.", "Think through changes to shared accounts."].map((line) =>
        <label className="report-check" key={line}><input type="checkbox" checked={checklist.includes(line)}
          onChange={(event) => setChecklist(event.target.checked ? [...checklist, line] : checklist.filter((value) => value !== line))} />{line}</label>)}
      <button className="soft-button" onClick={() => setFirewall((value) => !value)}>
        {firewall ? "Close local inspection" : "Open local inspection"}
      </button>
    </section>
    {firewall && <Firewall localOnly />}
    <InstallationControls />
  </main>;
}
