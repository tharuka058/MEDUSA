import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { ConfirmDialog } from "../shared/ConfirmDialog";
import { useLocation, useSearchParams } from "react-router";
import { ApiError, useAuth } from "../auth/session";
import vaultArtwork from "../../assets/medusa-evidence-vault.webp";
import { setupVault, unlockVault, seal, sealDetails, unseal, sha256 } from "./crypto";
import { catalog, readHeader, readItem, replaceItem, saveNewItem, type VaultHeader } from "./storage";
import { download, validateBytes, validateFile, type EvidenceMime } from "./files";
import {
  categories, disableSync, enableSync, getChoices, openOriginal, removeMetadata, syncMetadata, verifyMetadata,
  type CaseChoice, type Category, type Details, type IncidentChoice, type VaultItem,
} from "./evidence";
import { SafeShare } from "./SafeShare";
import { VAULT_LOCK_EVENT, deviceSetting, idleKey } from "./privacy";
import { RecoveryDraft } from "../offline/RecoveryDraft";
import { useOnline } from "../offline/network";

const AdvancedWorkspace = lazy(() => import("../advanced/AdvancedWorkspace").then((module) => ({ default: module.AdvancedWorkspace })));
const ReportingWorkspace = lazy(() => import("../reporting/ReportingWorkspace").then((module) => ({ default: module.ReportingWorkspace })));
import { DetectionWorkspace } from "../analysis/DetectionWorkspace";

const decoder = new TextDecoder();

function errorText(error: unknown, fallback: string) {
  return error instanceof ApiError || (error instanceof Error &&
    !(error instanceof DOMException) && !(error instanceof TypeError)) ? error.message : fallback;
}

async function readItems(owner: string, key: CryptoKey, signal: AbortSignal) {
  const items: VaultItem[] = [];
  let damaged = 0;
  for (const entry of await catalog(owner)) {
    signal.throwIfAborted();
    try {
      const bytes = await unseal(key, entry, owner, entry.id, "details");
      try {
        items.push({ entry, details: JSON.parse(decoder.decode(bytes)) as Details });
      } finally {
        new Uint8Array(bytes).fill(0);
      }
    } catch {
      damaged++;
    }
  }
  signal.throwIfAborted();
  return { items: items.sort((a, b) => b.details.capturedAt.localeCompare(a.details.capturedAt)), damaged };
}

export function EvidenceVault() {
  const { user } = useAuth();
  const location = useLocation();
  const initialCaseId = typeof location.state?.caseId === "string" ? location.state.caseId : "";
  const initialIncidentId = typeof location.state?.incidentId === "string" ? location.state.incidentId : "";
  return user ? <Vault key={user.id} owner={user.id} initialCaseId={initialCaseId} initialIncidentId={initialIncidentId} /> : null;
}

function Vault({ owner, initialCaseId, initialIncidentId }: { owner: string; initialCaseId: string; initialIncidentId: string }) {
  const [header, setHeader] = useState<VaultHeader | null | undefined>();
  const [ready, setReady] = useState(false);
  const [opening, setOpening] = useState(false);
  const [visiblePassword, setVisiblePassword] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [items, setItems] = useState<VaultItem[]>([]);
  const key = useRef<CryptoKey | null>(null);
  const lifecycle = useRef<AbortController | null>(null);

  const lock = useCallback(() => {
    lifecycle.current?.abort();
    lifecycle.current = null;
    key.current = null;
    setNotice("");
    setError("");
    setItems([]);
    setOpening(false);
    setVisiblePassword(false);
    setReady(false);
  }, []);

  useLayoutEffect(() => {
    window.addEventListener(VAULT_LOCK_EVENT, lock);
    window.addEventListener("pagehide", lock);
    const visibility = () => { if (document.hidden) lock(); };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener(VAULT_LOCK_EVENT, lock);
      window.removeEventListener("pagehide", lock);
      document.removeEventListener("visibilitychange", visibility);
      lifecycle.current?.abort();
      lifecycle.current = null;
      key.current = null;
    };
  }, []);

  useEffect(() => {
    let active = true;
    readHeader(owner).then((value) => { if (active) setHeader(value ?? null); })
      .catch(() => { if (active) { setError("Browser storage is unavailable. Check your site settings and reload."); } });
    return () => { active = false; };
  }, [owner]);


  async function access(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const password = String(new FormData(form).get("passphrase"));
    const repeat = new FormData(form).get("repeat");
    form.reset();
    setVisiblePassword(false);
    setError("");
    if (opening) return;
    if (!header && repeat !== password) { setError("The passphrases do not match."); return; }
    const controller = new AbortController();
    lifecycle.current?.abort();
    lifecycle.current = controller;
    const { signal } = controller;
    setOpening(true);
    try {
      const nextKey = header ? await unlockVault(header, password) : await setupVault(owner, password, signal);
      if (!header) {
        const saved = await readHeader(owner);
        if (!signal.aborted) setHeader(saved ?? null);
      }
      const result = await readItems(owner, nextKey, signal);
      signal.throwIfAborted();
      key.current = nextKey;
      setItems(result.items);
      setReady(true);
      if (result.damaged) setNotice(`${result.damaged} encrypted records could not be read and were preserved.`);
    } catch (failure) {
      if (!signal.aborted) setError(errorText(failure, "Unable to open the vault. Reload if it was created in another tab."));
    } finally {
      if (!signal.aborted) setOpening(false);
    }
  }

  return <div className="page vault-page">
    <header className="vault-banner">
      <div className="vault-artwork"><img src={vaultArtwork} alt="" /></div>
      <div className="vault-banner-copy"><h1>Evidence Vault</h1><p>Originals are encrypted on this device.</p></div>
      {ready && <VaultCountdown lock={lock}/>}
    </header>
    {notice && <p role="status">{notice}</p>}
    {error && <p className="phase-error" role="alert">{error}</p>}
    {ready && key.current && lifecycle.current ?
      <Unlocked owner={owner} vaultKey={key.current} signal={lifecycle.current.signal} items={items} setItems={setItems} initialCaseId={initialCaseId} initialIncidentId={initialIncidentId} /> :
      <section className="panel phase-panel vault-access">
        <h2>{header === null ? "Create a vault" : "Vault locked"}</h2>
        <p>{header === null ? "Create a separate passphrase to protect your screenshots, messages and files." : "Enter your separate vault passphrase to see your saved evidence."}</p>
        <p className="vault-privacy-note">Your evidence stays encrypted in this browser. If you forget the passphrase or lose browser data, the evidence may be unrecoverable.</p>
        {header === undefined && !error && <p role="status">Checking browser storage…</p>}
        {header !== undefined && <form className="phase-form" onSubmit={access}>
          {header === null && <p>Choose at least 12 characters. Keep this phrase separate from your account password.</p>}
          <label>Vault passphrase<input name="passphrase" type={visiblePassword ? "text" : "password"} disabled={opening} autoComplete={header ? "current-password" : "new-password"} minLength={header ? 1 : 12} maxLength={256} required /></label>
          {header === null && <label>Confirm vault passphrase<input name="repeat" type={visiblePassword ? "text" : "password"} disabled={opening} autoComplete="new-password" required minLength={12} maxLength={256} /></label>}
          <button className="soft-button" type="button" disabled={opening} onClick={() => setVisiblePassword((value) => !value)}>{visiblePassword ? "Hide passphrase" : "Show passphrase"}</button>
          <button className="button" disabled={opening}>{opening ? "Opening…" : header ? "Unlock vault" : "Create vault"}</button>
        </form>}
      </section>}
  </div>;
}

type VaultContext = { owner: string; vaultKey: CryptoKey; signal: AbortSignal };
type ItemSetter = React.Dispatch<React.SetStateAction<VaultItem[]>>;

function Unlocked({ owner, vaultKey, signal, items, setItems, initialCaseId, initialIncidentId }: VaultContext & { items: VaultItem[]; setItems: ItemSetter; initialCaseId: string; initialIncidentId: string }) {
  const online = useOnline();
  const [showDraft, setShowDraft] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [scannerItemId, setScannerItemId] = useState("");
  const scannerStart = useRef<HTMLDivElement>(null);

  function openPhotoCheck(itemId = "") {
    setScannerItemId(itemId);
    setShowScanner(true);
    scannerStart.current?.scrollIntoView({ block: "start" });
  }

  useEffect(() => {
    if (showScanner) scannerStart.current?.scrollIntoView({ block: "start" });
  }, [showScanner, scannerItemId]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [cases, setCases] = useState<CaseChoice[]>([]);
  const [caseError, setCaseError] = useState(false);
  const [caseLoading, setCaseLoading] = useState(online);
  const [linkCase, setLinkCase] = useState("");
  const [linkIncident, setLinkIncident] = useState("");
  const [linkIncidents, setLinkIncidents] = useState<IncidentChoice[]>([]);
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkError, setLinkError] = useState(false);
  const initialLink = useRef({ caseId: initialCaseId, incidentId: initialIncidentId });
  const [captureNotice, setCaptureNotice] = useState("");
  const [adding, setAdding] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [source, setSource] = useState<"file" | "text">("file");
  const [addBusy, setAddBusy] = useState(false);
  const [params, setParams] = useSearchParams();
  const incidentFocus = params.get("incident");

  function loadCases() {
    setCaseError(false);
    setCaseLoading(true);
    void getChoices<CaseChoice>("/cases", signal).then((rows) => {
      if (signal.aborted) return;
      setCases(rows);
      const requested = initialLink.current.caseId;
      setLinkCase((current) => rows.some((row) => row.id === requested) ? requested : rows.some((row) => row.id === current) ? current : "");
      initialLink.current.caseId = "";
    }).catch(() => { if (!signal.aborted) setCaseError(true); })
      .finally(() => { if (!signal.aborted) setCaseLoading(false); });
  }

  useEffect(() => { if (online) loadCases(); else setCaseLoading(false); }, [signal, online]);

  useEffect(() => {
    if (!online) {
      setLinkLoading(false);
      return;
    }
    setLinkIncidents([]);
    setLinkError(false);
    setLinkLoading(Boolean(linkCase));
    if (!linkCase) {
      setLinkIncident("");
      return;
    }
    const request = new AbortController();
    const abort = () => request.abort();
    signal.addEventListener("abort", abort, { once: true });
    getChoices<IncidentChoice>(`/cases/${linkCase}/incidents`, request.signal).then((rows) => {
      if (request.signal.aborted) return;
      setLinkIncidents(rows);
      const requested = initialLink.current.incidentId;
      if (requested && !rows.some((row) => row.id === requested)) setLinkError(true);
      setLinkIncident((current) => rows.some((row) => row.id === requested) ? requested :
        rows.some((row) => row.id === current) ? current : "");
      initialLink.current.incidentId = "";
    }).catch(() => { if (!request.signal.aborted) setLinkError(true); })
      .finally(() => { if (!request.signal.aborted) setLinkLoading(false); });
    return () => { request.abort(); signal.removeEventListener("abort", abort); };
  }, [linkCase, online, signal]);

  const item = items.find((row) => row.entry.id === selected);
  const query = search.trim().toLowerCase();
  const visible = items.filter(({ details }) => (!filter || details.category === filter) &&
    (!incidentFocus || details.incidentId === incidentFocus) &&
    [details.title, details.description, details.filename].some((value) => value.toLowerCase().includes(query)));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (addBusy || (Boolean(initialCaseId) && caseLoading) || linkLoading) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const id = crypto.randomUUID();
    let bytes: ArrayBuffer | undefined;
    setAddBusy(true);
    setUploadError("");
    setCaptureNotice("");
    try {
      let mime: EvidenceMime;
      let filename: string;
      if (source === "text") {
        mime = "text/plain";
        filename = "message.txt";
        bytes = new TextEncoder().encode(String(data.get("text"))).buffer;
      } else {
        const input = data.get("file");
        if (!(input instanceof File)) throw new Error("Choose a file.");
        mime = validateFile(input);
        filename = input.name.slice(0, 255);
        bytes = await input.arrayBuffer();
      }
      validateBytes(bytes, mime);
      signal.throwIfAborted();
      const detectedCategory: Category = mime.startsWith("image/") ? "Screenshot" : mime === "text/plain" ? "Message" : "Document";
      const title = String(data.get("title") ?? "").trim() || (source === "file" ? filename.slice(0, 120) : "Saved message");
      const category = data.get("category");
      const details: Details = {
        title, description: String(data.get("description") ?? "").trim(),
        category: categories.includes(category as Category) ? category as Category : detectedCategory, capturedAt: data.get("captured")
          ? new Date(String(data.get("captured"))).toISOString() : new Date().toISOString(),
        filename, mime, size: bytes.byteLength, hash: await sha256(bytes),
        caseId: cases.some((row) => row.id === linkCase) ? linkCase : null,
        incidentId: cases.some((row) => row.id === linkCase) && linkIncidents.some((row) => row.id === linkIncident) ? linkIncident : null,
        sync: "local",
      };
      if (!details.title) throw new Error("Enter an evidence title.");
      const sealed = await seal(vaultKey, owner, id, "original", bytes, signal);
      const entry = await sealDetails(vaultKey, owner, id, details, signal);
      await saveNewItem(entry, sealed, signal);
      signal.throwIfAborted();
      setItems((current) => [{ entry, details }, ...current]);
      setSelected(id);
      if (incidentFocus && details.incidentId !== incidentFocus) {
        setParams((current) => { current.delete("incident"); return current; });
      }
      setCaptureNotice("Evidence saved and encrypted on this device.");
      form.reset();
      setAdding(false);
    } catch (failure) {
      if (!signal.aborted) setUploadError(errorText(failure, "Unable to save locally. Check available browser storage."));
    } finally {
      if (bytes) new Uint8Array(bytes).fill(0);
      if (!signal.aborted) setAddBusy(false);
    }
  }

  return <>
    <section className="panel phase-panel vault-capture-start">
      <h2>Keep a copy of what happened</h2>
      <p>Save a screenshot, message or document privately. Your original stays on this device.</p>
      <button className="button" disabled={addBusy} onClick={() => { setAdding(!adding); setUploadError(""); }}>{adding ? "Close add form" : "Add evidence"}</button>
      {captureNotice && <p role="status">{captureNotice}</p>}
      <details className="vault-more-tools"><summary>More vault tools</summary>
        <div className="vault-row vault-controls">
      <button className="soft-button" disabled={!online} onClick={() => setShowReport(!showReport)}>{showReport ? "Close dossier" : "Prepare dossier with local evidence"}</button>
      <button className="soft-button" disabled={!online} onClick={() => showScanner ? setShowScanner(false) : openPhotoCheck()}>{showScanner ? "Close photo check" : "Check a saved photo"}</button>
      <button className="soft-button" onClick={() => setShowDraft(!showDraft)}>{showDraft ? "Close recovery draft" : "Open recovery draft"}</button>
        </div>
      </details>
    </section>
    {showDraft && <RecoveryDraft owner={owner} vaultKey={vaultKey} signal={signal} cases={cases} />}
    {online && (showScanner || showReport) && <Suspense fallback={<p role="status">Loading workspace…</p>}>
    {showScanner && <div ref={scannerStart} className="vault-photo-check">
      <AdvancedWorkspace key={scannerItemId || "saved-photo"} mode="image"
        vault={{ items, owner, vaultKey, signal, initialItemId: scannerItemId, onClose: () => setShowScanner(false) }} />
    </div>}
    {showReport && <ReportingWorkspace vaultSignal={signal} onClose={() => setShowReport(false)} local={items.map((item) => ({
      id: item.entry.id, caseId: item.details.caseId, title: item.details.title, mime: item.details.mime,
      hash: item.details.hash, capturedAt: item.details.capturedAt, size: item.details.size,
      open: async () => (await openOriginal(owner, vaultKey, item, signal)).blob,
    }))} />}
    </Suspense>}
    {adding && <section className="panel phase-panel"><h2>Add evidence</h2>
      <form className="phase-form" onSubmit={save}>
        <label>Source<select value={source} onChange={(event) => setSource(event.target.value as "file" | "text")}>
          <option value="file">File attachment</option><option value="text">Enter text</option></select></label>
        {source === "file" ? <label>Evidence file<input name="file" type="file" accept=".png,.jpg,.jpeg,.pdf,.txt" required /></label> :
          <label>Evidence text<textarea name="text" maxLength={500_000} required /></label>}
        {source === "file" && <p>PNG, JPEG, PDF or text file, up to 20 MB.</p>}
        <label>Evidence title<input name="title" maxLength={120} placeholder="Optional: give it a name" /></label>
        <p>MEDUSA can choose a title and category for you.</p>
        {linkCase && <p className="vault-privacy-note">Save with: <span data-user-content>{cases.find((row) => row.id === linkCase)?.title}</span>{linkIncident && <> / <span data-user-content>{linkIncidents.find((row) => row.id === linkIncident)?.title}</span></>}</p>}
        {((initialCaseId && !linkCase) || linkError) && !caseLoading && <p role="status">Related records are unavailable. You can still save the evidence on this device.</p>}
        <details><summary>Add details or link a situation (optional)</summary>
          <div className="vault-optional-fields">
            <label>Description<textarea name="description" maxLength={2000} /></label>
            <label>Evidence category<select name="category"><option value="">Choose automatically</option>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
            <label>Collection time (optional)<input name="captured" type="datetime-local" /></label>
            {online && <label>Save with a case<select value={linkCase} disabled={caseLoading || addBusy} onChange={(event) => { initialLink.current = { caseId: "", incidentId: "" }; setLinkCase(event.target.value); setLinkIncident(""); }}>
              <option value="">Keep separate</option>{cases.map((row) => <option data-user-content key={row.id} value={row.id}>{row.title}</option>)}
            </select></label>}
            {linkCase && online && <label>Save with an incident<select value={linkIncident} disabled={linkLoading || addBusy} onChange={(event) => setLinkIncident(event.target.value)}>
              <option value="">No incident</option>{linkIncidents.map((row) => <option data-user-content key={row.id} value={row.id}>{row.title}</option>)}
            </select></label>}
          </div>
        </details>
        {uploadError && <p role="alert">{uploadError}</p>}
        <button className="button" disabled={addBusy || (Boolean(initialCaseId) && caseLoading) || linkLoading}>{addBusy ? "Encrypting…" : "Save evidence"}</button>
      </form>
    </section>}
    <div className="phase-workspace vault-workspace">
      <section className="panel phase-panel">
        <h2>Saved on this device</h2>
        {items.length > 0 && <details><summary>Search or filter evidence</summary><div className="vault-controls vault-row">
      <label>Search evidence<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <label>Category filter<select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="">All categories</option>
        {categories.map((category) => <option key={category}>{category}</option>)}</select></label>

        </div></details>}
        {incidentFocus && <div className="vault-row" role="status">
          <p>Showing evidence linked to the selected incident.</p>
          <button className="soft-button" onClick={() => setParams((current) => { current.delete("incident"); return current; })}>Show all evidence</button>
        </div>}
        {!visible.length && <p>{items.length ? "No evidence matches." : "No evidence has been added."}</p>}
        <ul className="phase-list">{visible.map(({ entry, details }) => <li key={entry.id}>
          <button className="soft-button" aria-pressed={selected === entry.id} onClick={() => setSelected(entry.id)}><span data-user-content>{details.title}</span></button>
          <small>{details.category} · {new Date(details.capturedAt).toLocaleString()}</small>
        </li>)}</ul>
      </section>
      {item && <EvidenceDetail key={item.entry.id} item={item} owner={owner} vaultKey={vaultKey} signal={signal}
        cases={cases} setItems={setItems} caseError={caseError} reloadCases={loadCases}
        onCheckPhoto={online ? () => openPhotoCheck(item.entry.id) : undefined} />}
    </div>
  </>;
}

function EvidenceDetail({
  item, owner, vaultKey, signal, cases, setItems, caseError, reloadCases, onCheckPhoto,
}: VaultContext & { item: VaultItem; cases: CaseChoice[]; setItems: ItemSetter; caseError: boolean; reloadCases: () => void; onCheckPhoto?: () => void }) {
  const { details } = item;
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [caseId, setCaseId] = useState(details.caseId || "");
  const [incidentId, setIncidentId] = useState(details.incidentId || "");
  const [incidents, setIncidents] = useState<IncidentChoice[]>([]);
  const [incidentError, setIncidentError] = useState(false);
  const [original, setOriginal] = useState<Blob | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [analysisExcerpt, setAnalysisExcerpt] = useState<string | null>(null);
  const textPreview = useRef<HTMLPreElement>(null);
  const [confirm, setConfirm] = useState<"delete" | "sync" | "remove" | "original" | "disable" | null>(null);

  useEffect(() => {
    setIncidents([]);
    setIncidentError(false);
    if (!editing || !caseId || details.sync !== "local") return;
    const controller = new AbortController();
    function cancel() { controller.abort(); }
    signal.addEventListener("abort", cancel, { once: true });
    getChoices<IncidentChoice>(`/cases/${caseId}/incidents`, controller.signal).then((rows) => {
      if (!controller.signal.aborted) setIncidents(rows);
    }).catch(() => { if (!controller.signal.aborted) setIncidentError(true); });
    return () => { controller.abort(); signal.removeEventListener("abort", cancel); };
  }, [caseId, editing, details.sync, signal]);

  async function update(current: VaultItem, next: Details) {
    const id = current.entry.id;
    const entry = await sealDetails(vaultKey, owner, id, next, signal);
    await replaceItem(owner, id, current.entry.revision, entry, signal);
    signal.throwIfAborted();
    const revised = { entry, details: next };
    setItems((rows) => rows.map((row) => row.entry.id === id ? revised : row));
    return revised;
  }

  async function run(operation: () => Promise<void>, fallback = "The action failed. Your encrypted original is still on this device.") {
    setError("");
    setNotice("");
    setBusy(true);
    async function currentOperation() {
      signal.throwIfAborted();
      const latest = await readItem(owner, item.entry.id);
      if (latest?.revision !== item.entry.revision) {
        throw new Error("This item changed in another tab. Lock and reopen the vault to refresh it.");
      }
      signal.throwIfAborted();
      await operation();
    }
    try {
      if (navigator.locks) await navigator.locks.request(`medusa-item:${owner}:${item.entry.id}`, { signal }, currentOperation);
      else await currentOperation();
    }
    catch (failure) { if (!signal.aborted) setError(errorText(failure, fallback)); }
    finally { if (!signal.aborted) setBusy(false); }
  }

  function saveDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void run(async () => {
      const title = String(data.get("title")).trim();
      if (!title) throw new Error("Enter an evidence title.");
      const next = { ...details, title, description: String(data.get("description")).trim(),
        category: data.get("category") as Category };
      if (details.sync === "local") {
        next.caseId = caseId || null;
        next.incidentId = caseId ? incidentId || null : null;
      }
      await update(item, next);
      setEditing(false);
      setNotice("Details saved locally.");
    });
  }

  function verify() {
    void run(async () => {
      await openOriginal(owner, vaultKey, item, signal);
      if (details.sync === "local" || !navigator.onLine) { setNotice("Local SHA-256 verified. The saved file matches the recorded fingerprint."); return; }
      try {
        setNotice(await verifyMetadata(item, signal) ? "Local and server SHA-256 verified." : "The server digest does not match. The local digest was verified.");
      } catch (failure) {
        if (failure instanceof ApiError && failure.status === 404) {
          await update(item, { ...details, sync: "local" });
          setNotice("Local SHA-256 verified. Server metadata was missing and has been unlinked locally.");
          return;
        }
        throw failure;
      }
    });
  }

  function confirmed() {
    const action = confirm;
    setConfirm(null);
    void run(async () => {
      if (action === "original") {
        const { blob } = await openOriginal(owner, vaultKey, item, signal);
        signal.throwIfAborted();
        const filename = details.filename.replace(/[\\/\u202a-\u202e\u2066-\u2069]/g, "_");
        download(blob, filename);
      }
      if (action === "sync" && details.caseId) {
        const { iv } = await openOriginal(owner, vaultKey, item, signal);
        const pending = details.sync === "pending" ? item : await update(item, { ...details, sync: "pending" });
        await enableSync(details.caseId, signal);
        await syncMetadata(pending, iv, signal);
        await update(pending, { ...details, sync: "synced" });
        reloadCases();
        setNotice("Evidence metadata synchronized.");
      }
      if (action === "disable" && details.caseId) {
        await disableSync(details.caseId, signal);
        reloadCases();
        setNotice("Future metadata sync is disabled for this case. Existing server metadata can be removed separately.");
      }
      if (action === "remove" || action === "delete") {
        await removeMetadata(item, signal);
        if (action === "remove") {
          await update(item, { ...details, sync: "local" });
          setNotice("Server metadata removed. The encrypted original remains on this device.");
        } else {
          await replaceItem(owner, item.entry.id, item.entry.revision, null, signal);
          signal.throwIfAborted();
          setOriginal(null);
          setPreviewText(null);
          setItems((rows) => rows.filter((row) => row.entry.id !== item.entry.id));
        }
      }
    });
  }

  function preview() {
    void run(async () => {
      const { blob } = await openOriginal(owner, vaultKey, item, signal);
      if (details.mime === "text/plain") {
        const text = await blob.slice(0, 65_536).text();
        signal.throwIfAborted();
        setPreviewText(text);
      } else {
        signal.throwIfAborted();
        setOriginal(blob);
      }
    });
  }

  const linkedCase = cases.find((row) => row.id === details.caseId);
  const label = { delete: "Delete evidence", sync: "Allow metadata sync", remove: "Remove server metadata",
    original: "Download original", disable: "Disable case metadata sync" };
  const explanations = {
    delete: "This permanently removes the encrypted original on this device and attempts to remove any server metadata first.",
    sync: "Allow this case to sync technical evidence metadata, including SHA-256, type, size, and collection time. This action shares this item's metadata and selected incident link.",
    remove: "Remove the server metadata and its incident link. The encrypted local original will remain.",
    original: "This saves a decrypted original outside the vault. It can contain sensitive details and original file metadata.",
    disable: "This stops future sync for this case and revokes case-specific permission. Existing server metadata remains until removed.",
  };

  return <div className="vault-detail">
    <section className="panel phase-panel">
      <h2 data-user-content>{details.title}</h2>
      {details.description && <p data-user-content>{details.description}</p>}
      <p>{details.category} / {Math.max(1, Math.ceil(details.size / 1024)).toLocaleString()} KB</p>
      <p>{details.caseId ? `Case: ${linkedCase?.title ?? "Unavailable or deleted"}` : "No case linked"}{details.incidentId ? " · Incident linked" : ""}</p>
      <p>{details.sync === "local" ? "Stored locally" : details.sync === "pending" ? "Metadata sync incomplete. Retry or remove server metadata." : "Metadata last synchronized"}</p>
      {caseError && <p role="status">Cases are unavailable. Local evidence is still accessible. <button className="soft-button" onClick={reloadCases}>Retry cases</button></p>}
      {editing && <form className="phase-form" onSubmit={saveDetails}>
        <label>Edit evidence title<input name="title" defaultValue={details.title} required maxLength={120} /></label>
        <label>Edit description<textarea name="description" defaultValue={details.description} maxLength={2000} /></label>
        <label>Edit evidence category<select name="category" defaultValue={details.category}>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
        {details.sync === "local" && <>
          <label>Link case<select value={caseId} onChange={(event) => { setCaseId(event.target.value); setIncidentId(""); }}>
            <option value="">No case</option>
            {caseId && !cases.some((row) => row.id === caseId) && <option value={caseId}>Unavailable case</option>}
            {cases.map((row) => <option key={row.id} value={row.id}>{row.title}</option>)}
          </select></label>
          <label>Link incident<select value={incidentId} disabled={!caseId} onChange={(event) => setIncidentId(event.target.value)}>
            <option value="">No incident</option>
            {incidentId && !incidents.some((row) => row.id === incidentId) && <option value={incidentId}>Current incident (unavailable)</option>}
            {incidents.map((row) => <option key={row.id} value={row.id}>{row.title}</option>)}
          </select></label>
          {incidentError && <p role="status">Incidents could not be loaded. Local evidence can still be saved.</p>}
        </>}
        <button className="button" disabled={busy}>Save details</button>
      </form>}
      <div className="vault-row">
        <button className="soft-button" disabled={busy} onClick={() => setEditing(!editing)}>{editing ? "Cancel editing" : "Edit details and links"}</button>
        <button className="soft-button" disabled={busy} onClick={verify}>Verify integrity</button>
        {details.mime.startsWith("image/") && <>
          {onCheckPhoto && <button className="button" disabled={busy} onClick={onCheckPhoto}>Check this photo</button>}
          <button className="soft-button" disabled={busy} onClick={preview}>Open SafeShare</button>
        </>}
        {details.mime === "text/plain" && <button className="soft-button" disabled={busy}
          onClick={() => previewText === null ? preview() : setPreviewText(null)}>{previewText === null ? "Preview text" : "Hide text"}</button>}
        <button className="soft-button" disabled={busy} onClick={() => setConfirm("original")}>Export original</button>
        {details.caseId && details.sync !== "synced" && <button className="soft-button" disabled={busy} onClick={() => setConfirm("sync")}>
          {details.sync === "pending" ? "Retry metadata sync" : "Sync metadata"}
        </button>}
        {details.sync !== "local" && <button className="soft-button" disabled={busy} onClick={() => setConfirm("remove")}>Remove server metadata</button>}
        {linkedCase && linkedCase.storage_mode !== "device_only" &&
          <button className="soft-button" disabled={busy} onClick={() => setConfirm("disable")}>Disable case sync</button>}
        <button className="soft-button" disabled={busy} onClick={() => setConfirm("delete")}>Delete evidence</button>
      </div>
      {confirm && <ConfirmDialog title={label[confirm]} description={explanations[confirm]} danger={confirm === "delete" || confirm === "remove"} onCancel={() => setConfirm(null)} onConfirm={confirmed} />}
      {previewText !== null && <>
        <pre className="vault-text-preview" ref={textPreview}>{previewText}</pre>
        <button className="soft-button" onMouseDown={(event) => event.preventDefault()} onClick={() => {
          const selection = window.getSelection();
          const selected = selection?.anchorNode && selection.focusNode &&
            textPreview.current?.contains(selection.anchorNode) && textPreview.current.contains(selection.focusNode)
            ? selection.toString() : "";
          setAnalysisExcerpt((selected || previewText).slice(0, 4000));
        }}>
          Use text in analysis
        </button>
      </>}
      {notice && <p role="status">{notice}</p>}
      {error && <p className="phase-error" role="alert">{error}</p>}
      {busy && <p role="status">Working…</p>}
    </section>
    {original && <SafeShare original={original} signal={signal} onClose={() => setOriginal(null)} />}
    {analysisExcerpt !== null && <DetectionWorkspace initialExcerpt={analysisExcerpt}
      initialCaseId={details.caseId ?? ""} initialIncidentId={details.incidentId ?? ""} vaultSignal={signal} onClose={() => setAnalysisExcerpt(null)} />}
  </div>;
}


function VaultCountdown({lock}: {lock:()=>void}) {
  const [duration] = useState(()=>{
    const minutes = Number(deviceSetting(idleKey));
    return (minutes === 1 || minutes === 2 ? minutes : 5) * 60;
  });
  const [remaining,setRemaining] = useState(duration);
  useLayoutEffect(()=>{
    let deadline = Date.now() + duration * 1000;
    let timer:number;
    function tick(){
      const left = deadline - Date.now();
      if(left <= 0) {lock(); return;}
      setRemaining(Math.ceil(left / 1000));
      timer = window.setTimeout(tick, left % 1000 || 1000);
    }
    function reset(){
      const now = Date.now();
      if(now >= deadline) {lock(); return;}
      deadline = now + duration * 1000;
      window.clearTimeout(timer);
      tick();
    }
    const events = ["pointerdown","pointermove","keydown","scroll","input"];
    events.forEach(event=>window.addEventListener(event,reset,{passive:true}));
    tick();
    return ()=>{
      window.clearTimeout(timer);
      events.forEach(event=>window.removeEventListener(event,reset));
    };
  },[duration,lock]);
  const time = [Math.floor(remaining/60),remaining%60].map(n=>String(n).padStart(2,"0")).join(":");
  return <div className="vault-countdown">
    <strong>Vault unlocked</strong>
    <div><span>Auto-lock in</span> <b role="timer" dir="ltr">{time}</b></div>
    <small>Activity restarts the timer.</small>
    <button className="soft-button" onClick={lock}>Lock vault</button>
    {remaining<=10 && <div role="alert" className="vault-countdown-warning">Locking soon. Tap or press a key to stay unlocked.</div>}
  </div>;
}
