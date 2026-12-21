import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useOnline } from "./network";
import { readPack, saveLibrary, shortDate, type LibraryLanguage, type LibraryPack } from "./library";
import { EmergencyNumbers } from "./EmergencyNumbers";

/** Sinhala and Tamil reference text is a draft until a native speaker reviews it. */
export function ReviewNotice({ language }: { language: LibraryLanguage }) {
  if (language === "en") return null;
  return <p className="review-note"><span className="review-badge">Pending native-speaker review</span>{" "}
    <span>This translation is a draft. Check the official source before relying on it.</span></p>;
}

/** Shown when a page falls back to the saved library because the server cannot be reached. */
export function SavedCopyNotice({ pack }: { pack: LibraryPack }) {
  return <p role="status" className="review-note">
    <span>The server cannot be reached, so this is the copy saved on this device.</span>{" "}
    <span>Content last updated</span> <span data-user-content>{shortDate(pack.content_updated)}</span>
  </p>;
}

export function OfflineLibrary({ language, manage }: { language: LibraryLanguage; manage?: boolean }) {
  const [pack, setPack] = useState<LibraryPack | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const job = useRef<AbortController | null>(null);
  const online = useOnline();
  const supported = typeof window !== "undefined" && "caches" in window;

  useEffect(() => {
    let active = true;
    setLoaded(false);
    readPack(language).then((saved) => { if (active) setPack(saved); })
      .catch(() => { if (active) setMessage("The saved library could not be opened."); })
      .finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, [language]);
  useEffect(() => () => job.current?.abort(), []);

  async function save() {
    const request = new AbortController();
    job.current = request;
    const first = !pack;
    setBusy(true); setMessage("");
    try {
      const changed = await saveLibrary(request.signal);
      if (request.signal.aborted) return;
      setPack(await readPack(language));
      setMessage(first ? "The library was saved in English, Sinhala and Tamil."
        : changed.length ? "The saved library was updated." : "The saved library is already up to date.");
    } catch {
      if (!request.signal.aborted) setMessage("The library could not be downloaded. Nothing was changed.");
    } finally {
      if (!request.signal.aborted) setBusy(false);
    }
  }

  return <section className="panel phase-panel" aria-labelledby="library-title">
    <h2 id="library-title">Public offline library</h2>
    <EmergencyNumbers />
    <p>Academy lessons and the legal and reporting directory in English, Sinhala and Tamil, saved in this browser for reading without a connection. It contains no account or case information, and reading it sends nothing.</p>
    <div className="vault-row">
      <button className="button" disabled={!online || busy || !supported} onClick={() => void save()}>
        {busy ? "Downloading…" : pack ? "Check for updates" : "Save library for offline use"}</button>
      {manage && <Link className="soft-button" to="/app/module/integrations">Manage saved copies</Link>}
    </div>
    {!online && <p>Connect to the internet to save or update the library.</p>}
    {!supported && <p>This browser cannot keep an offline copy.</p>}
    {message && <p role="status">{message}</p>}
    {loaded && !pack && <p>No public library downloaded for this language.</p>}
    {pack && <>
      <dl className="integration-facts library-facts">
        <div><dt>Content last updated</dt><dd>{shortDate(pack.content_updated)}</dd></div>
        <div><dt>Saved on this device</dt><dd>{shortDate(pack.saved_at)}</dd></div>
        <div><dt>Directory links checked</dt><dd>{shortDate(pack.directory_verified)}</dd></div>
      </dl>
      <p>Go online to check current official guidance.</p>
      <ReviewNotice language={language} />
      <h3>Learning Hub</h3>
      <div lang={language}>{pack.lessons.map((lesson) => <details key={lesson.slug}>
        <summary>{lesson.title}</summary><p><strong>{lesson.objective}</strong></p><p>{lesson.content}</p><p>{lesson.scenario}</p>
      </details>)}</div>
      <h3>Legal help</h3>
      {/* Helplines are listed with their numbers above, so only legal and platform guidance is repeated here. */}
      <div lang={language}>{pack.resources.filter((item) => item.kind !== "support").map((item) => <details key={item.slug}><summary>{item.name}</summary>
        <p>{item.explanation}</p><p>{item.limitations}</p>
        <p><span>Checked</span> <span data-user-content>{shortDate(item.last_verified)}</span></p>
        <a href={item.url} target="_blank" rel="noreferrer">{item.source}</a>
      </details>)}</div>
    </>}
  </section>;
}
