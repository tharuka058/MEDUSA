import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useDiscreetMode } from "../vault/PrivacyControls";
import { api } from "../auth/session";
import { enableSync, getChoices } from "../vault/evidence";
import { libraryLanguages, removePack, savedPacks, shortDate, type LibraryLanguage, type SavedPack } from "../offline/library";

type ExternalStatus = {
  available: boolean; provider: string | null; model: string | null; enabled: boolean;
  active_consents: { id: string; case_id: string | null; case_title: string | null; granted_at: string }[];
};
type SyncCase = {
  case_id: string; case_title: string; storage_mode: string; consent_granted_at: string | null;
  enabled: boolean; synced_references: number;
};
type Status = { external_ai: ExternalStatus; metadata_sync: { cases: SyncCase[] } };
type Receipt = {
  id: string; case_id: string | null; scope: string; purpose: string; provider_disclosed: string | null;
  granted: boolean; granted_at: string; revoked_at: string | null;
};
type Confirm =
  | { kind: "external-on" } | { kind: "external-off" }
  | { kind: "sync-on"; item: SyncCase } | { kind: "sync-off"; item: SyncCase } | { kind: "sync-off-all" }
  | { kind: "library-remove"; language?: LibraryLanguage };

const LANGUAGE_NAMES: Record<LibraryLanguage, string> = { en: "English", si: "Sinhala", ta: "Tamil" };
function permissionLabel(row: Receipt) {
  switch (row.scope) {
    case "local_storage": return "Save on this device";
    case "metadata_sync": return "Save evidence details";
    case "ai_image_screening": return "Check a photo";
    case "trusted_circle_share": return "Share with a trusted contact";
    case "emergency_sms_location": return "Include location in a help message";
    case "ai_text_analysis":
      if (row.provider_disclosed === "openai") return "Check text with OpenAI";
      if (row.provider_disclosed === "medusa_pattern_rules")
        return row.purpose.includes("profile") ? "Check a profile" : "Check a conversation";
      return "Check a message";
    default: return "Other permission";
  }
}

function groupPermissions(rows: Receipt[]) {
  const groups = new Map<string, Receipt[]>();
  for (const row of rows) {
    const key = JSON.stringify([row.scope, permissionLabel(row), row.case_id, row.provider_disclosed]);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return Array.from(groups);
}

function permissionTime(value: string) {
  return new Date(value).toLocaleString(document.documentElement.lang || "en", {
    dateStyle: "medium", timeStyle: "medium"
  });
}

function date(value: string | null | undefined) {
  return value ? new Date(value).toLocaleDateString() : "";
}

export function Integrations() {
  const discreet = useDiscreetMode();
  const [caseNumbers, setCaseNumbers] = useState(new Map<string, number>());
  const [manage, setManage] = useState(false);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(5);
  type Info = {id:string; created_at:string};
  const [info, setInfo] = useState(new Map<string, Info>());
  useEffect(() => {
    if (!manage) return;
    const controller = new AbortController();
    getChoices<Info>("/cases",controller.signal).then(rows=>{
      if (!controller.signal.aborted) setInfo(new Map(rows.map(row=>[row.id,row])));
    }).catch(()=>{ /* Case controls still work without dates. */ });
    return ()=>controller.abort();
  },[manage]);
  const [status, setStatus] = useState<Status | null>(null);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [packs, setPacks] = useState<Partial<Record<LibraryLanguage, SavedPack>>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [understood, setUnderstood] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    const controller = signal ?? new AbortController().signal;
    const [next, history, saved] = await Promise.all([
      api<Status>("/integrations", { signal: controller }),
      getChoices<Receipt>("/consent", controller),
      savedPacks().catch(() => ({})),
    ]);
    if (controller.aborted) return;
    setCaseNumbers(previous => {
      const numbers = new Map(previous);
      for (const item of next.metadata_sync.cases) {
        if (!numbers.has(item.case_id)) numbers.set(item.case_id, numbers.size + 1);
      }
      return numbers;
    });
    setStatus(next);
    setReceipts(history);
    setPacks(saved);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).catch(() => {
      if (!controller.signal.aborted) setError("We could not open your settings. Please try again.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [load]);

  function ask(next: Confirm) {
    setConfirm(next);
    setUnderstood(false);
    setNotice("");
    setError("");
  }

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setError("");
    try {
      const message = await action();
      setConfirm(null);
      await load();
      setNotice(message);
    } catch {
      setError("Could not confirm this change. Reload to check your settings.");
    } finally {
      setBusy(false);
    }
  }

  async function apply(action: Confirm) {
    const signal = new AbortController().signal;
    switch (action.kind) {
      case "external-on":
        return run(async () => {
          await api("/integrations/external-ai", { method: "PUT", body: JSON.stringify({ enabled: true }) });
          return "Second opinions are on. You approve each message before sending it.";
        });
      case "external-off":
        return run(async () => {
          const result = await api<{ consents_revoked: number }>("/integrations/external-ai", {
            method: "PUT", body: JSON.stringify({ enabled: false }),
          });
          return result.consents_revoked ? "Second opinions are off. All related permissions were removed."
            : "Second opinions are off.";
        });
      case "sync-on":
        return run(async () => { await enableSync(action.item.case_id, signal); return "You can now save evidence details for this case."; });
      case "sync-off":
        return run(async () => {
          await api("/integrations/metadata-sync/disable", { method: "POST", body: JSON.stringify({ case_id: action.item.case_id }) });
          return "New details for this case will stay on this device.";
        });
      case "sync-off-all":
        return run(async () => {
          await api("/integrations/metadata-sync/disable", { method: "POST", body: JSON.stringify({}) });
          return "New details for all cases will stay on this device.";
        });
      case "library-remove":
        return run(async () => { await removePack(action.language); return "The offline library was removed from this device."; });
    }
  }

  async function revoke(receipt: Receipt) {
    await run(async () => {
      await api(`/consent/${receipt.id}/revoke`, { method: "POST" });
      return "Permission removed.";
    });
  }

  useEffect(()=>{
    if (!loading && location.hash === "#sync-heading") document.getElementById("sync-heading")?.scrollIntoView();
  },[loading]);
  if (loading) return <div className="page"><p role="status">Loading settings…</p></div>;

  const external = status?.external_ai;
  const syncCases = status?.metadata_sync.cases ?? [];
  const syncing = syncCases.filter((item) => item.enabled);
  const savedLanguages = libraryLanguages.filter((language) => language in packs);
  const caseTitle = (id:string) => {
    const item = syncCases.find(row=>row.case_id===id);
    if (!item) return <span>Case unavailable</span>;
    return discreet ? <><span>Case</span> {caseNumbers.get(id)}</> : <span data-user-content>{item.case_title}</span>;
  };
  const matches = syncCases.filter(item => {
    const search = query.trim().toLowerCase();
    return !search || (discreet ? String(caseNumbers.get(item.case_id)) === search : item.case_title.toLowerCase().includes(search));
  });
  function resetCases(value:string) {
    setQuery(value);
    setLimit(5);
    if (confirm?.kind.startsWith("sync-")) setConfirm(null);
  }

  const confirmPanel = (target: Confirm["kind"], body: ReactNode, actionLabel: string, needsAck = false) =>
    confirm?.kind === target && <div className="integration-confirm" role="group" aria-label="Confirm change">
      {body}
      {needsAck && <label className="report-check"><input type="checkbox" checked={understood}
        onChange={(event) => setUnderstood(event.target.checked)} />I understand what will be shared.</label>}
      <div className="vault-row">
        <button className="button" disabled={busy || (needsAck && !understood)} onClick={() => void apply(confirm)}>{actionLabel}</button>
        <button className="soft-button" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button>
      </div>
    </div>;

  if (!status) return <div className="page"><p role="alert">{error}</p>
    <button className="button" onClick={()=>location.reload()}>Retry</button></div>;
  return <div className="page sharing-settings">
    <header className="phase-heading">
      <Link to="/app/privacy">Privacy settings</Link>
      <h1>Optional features</h1>
      <p>You choose what to share. You can change your mind at any time.</p>
    </header>
    {error && <p className="phase-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}

    <div className="integration-grid">
      <section className="panel phase-panel integration-card" aria-labelledby="external-heading">
        <div className="integration-head">
          <h2 id="external-heading">Get a second opinion</h2>
          <span className={`integration-state ${external?.enabled && external.available ? "is-on" : ""}`}>{!external?.available ? "Unavailable" : external.enabled ? "On" : "Off"}</span>
        </div>
        {external?.available ? <p>Get a second opinion from OpenAI. You review and approve the text before it leaves MEDUSA.</p> :
          <><p>You can still check messages with MEDUSA.</p>
          <Link className="soft-button" to="/app/detection">Check a message</Link></>}
        <details><summary>Learn more</summary>
        {!external?.available && <p>Get a second opinion from OpenAI. You review and approve the text before it leaves MEDUSA.</p>}
        {!!external?.active_consents.length && <ul className="phase-list">{external.active_consents.map((row) => <li key={row.id}>
          {row.case_id ? caseTitle(row.case_id) : <span>Whole account</span>}
          <small><span>Granted</span> {date(row.granted_at)}</small>
        </li>)}</ul>}
        <p>Nothing is sent when you turn this on. Evidence files and vault originals are never sent.</p>
        </details>
        {external?.enabled
          ? <button className="soft-button" disabled={busy} onClick={() => ask({ kind: "external-off" })}>Stop getting second opinions</button>
          : external?.available
            ? <button className="button" disabled={busy} onClick={() => ask({ kind: "external-on" })}>Allow second opinions</button>
            : null}
        {confirmPanel("external-on", <>
          <p>MEDUSA hides usernames, emails and phone numbers it finds. Check the remaining text carefully. OpenAI only receives it after you approve the case and the text.</p>
          <p>Nothing is sent when you turn this on. Evidence files and vault originals are never sent.</p>
        </>, "Turn on", true)}
        {confirmPanel("external-off", <p>This removes all permissions to send text to OpenAI, including messages waiting to be sent. Saved results stay in your cases.</p>,
          "Turn off")}
      </section>

      <section className="panel phase-panel integration-card" aria-labelledby="sync-heading">
        <div className="integration-head">
          <h2 id="sync-heading">Save evidence details</h2>
          <span className={`integration-state ${syncing.length ? "is-on" : ""}`}>{syncing.length ? "On" : "Off"}</span>
        </div>
        <p>Save basic details for evidence you choose. Original files stay on this device. This is not a backup.</p>
        {!!syncCases.length && <p>Choose a case below, then pick the files in your vault.</p>}
        {!!syncing.length && <Link className="soft-button" to="/app/vault">Open Evidence Vault</Link>}
        <strong><span>Cases you selected</span> · {syncing.length} / {syncCases.length}</strong>
        <details><summary>What gets saved?</summary>
          <p>We save a code that identifies the file, its type, size and collection time. The file, title and description stay on this device.</p>
        </details>
        {!syncCases.length && <p>No cases yet. <Link to="/app">Create a case from your dashboard</Link></p>}
        {!!syncCases.length && <button className="soft-button" disabled={busy} aria-expanded={manage}
          onClick={()=>{resetCases("");setManage(!manage);}}>{manage ? "Hide cases" : "Manage cases"}</button>}
        {manage && <>
        <label className="sync-search">Search cases<input type="search" autoComplete="off" disabled={busy} value={query}
          onChange={event=>resetCases(event.target.value)}/></label>
        {discreet && <p>Names are hidden. Search by the number shown below.</p>}
        {!matches.length && <p role="status">No matching cases.</p>}
        <ul className="integration-cases">{matches.slice(0,limit).map((item) => <li key={item.case_id}>
          <div id={"case-"+item.case_id}>
            <strong>{caseTitle(item.case_id)}</strong>
            <small data-user-content>{date(info.get(item.case_id)?.created_at)}</small>
            {!!item.synced_references && <small><span>Saved evidence details</span>: {item.synced_references}</small>}
          </div>
          <button className="soft-button sync-switch" role="switch" aria-checked={item.enabled} disabled={busy} aria-describedby={"case-"+item.case_id}
            onClick={()=>ask({kind:item.enabled ? "sync-off":"sync-on",item})}>
            <span>{item.enabled ? "Turn off for this case" : "Turn on for this case"}</span></button>
          {(confirm?.kind === "sync-off" || confirm?.kind === "sync-on") && confirm.item.case_id === item.case_id &&
            confirmPanel(confirm.kind, confirm.kind === "sync-on"
              ? <p>We save a code that identifies the file, its type, size and collection time. The file, title and description stay on this device.</p>
              : <p>New details stay on this device. Details already saved in your account stay there until you remove them or delete the case.</p>,
            confirm.kind === "sync-on" ? "Turn on" : "Turn off")}
        </li>)}</ul>
        {matches.length>limit && <button className="soft-button" onClick={()=>setLimit(limit+5)}>Load more</button>}
        </>}
        {syncing.length > 1 && <button className="soft-button" disabled={busy} onClick={() => ask({ kind: "sync-off-all" })}>Turn off for all cases</button>}
        {confirmPanel("sync-off-all", <p>This stops saving new details to your account for all cases. Previously saved details remain.</p>, "Turn off for all cases")}
      </section>

      <section className="panel phase-panel integration-card" aria-labelledby="library-heading">
        <div className="integration-head">
          <h2 id="library-heading">Read without internet</h2>
          <span className={`integration-state ${savedLanguages.length ? "is-on" : ""}`}>{savedLanguages.length ? "Saved" : "Not saved"}</span>
        </div>
        <p>Save lessons and support contacts to read without internet. Your cases are never included.</p>
        {!!savedLanguages.length && <ul className="integration-cases">{savedLanguages.map((language) => <li key={language}>
          <div>
            <strong>{LANGUAGE_NAMES[language]}</strong>
            {packs[language]
              ? <><small><span>Saved on this device</span> <span data-user-content>{shortDate(packs[language]!.saved_at)}</span></small>
                <small><span>Content last updated</span> <span data-user-content>{shortDate(packs[language]!.content_updated)}</span></small>
                {language !== "en" && <small className="review-badge">Pending native-speaker review</small>}</>
              : <small><span>Not saved</span></small>}
          </div>
          {language in packs && <button className="soft-button" disabled={busy} onClick={() => ask({ kind: "library-remove", language })}>Remove from this device</button>}
          {confirm?.kind === "library-remove" && confirm.language === language &&
            confirmPanel("library-remove", <p>The saved copy is deleted from this browser. You can download it again while online.</p>, "Remove")}
        </li>)}</ul>}
        <div className="vault-row">
          <Link className="soft-button" to="/offline">Get lessons and contacts</Link>
          {savedLanguages.length > 1 && <button className="soft-button" disabled={busy} onClick={() => ask({ kind: "library-remove" })}>Remove all languages</button>}
        </div>
        {confirm?.kind === "library-remove" && !confirm.language &&
          confirmPanel("library-remove", <p>Every saved language is deleted from this browser.</p>, "Remove all")}
      </section>
    </div>

    <details className="panel phase-panel">
      <summary>Your permissions</summary>
      <p>Each time you give permission, it appears here. Open a group to see each choice.</p>
      <p>Removing a permission stops future use. Past results stay saved.</p>
      {!receipts.length ? <p>You have not made any choices yet.</p> : <ul className="permission-list">
        {groupPermissions(receipts).map(([key, rows]) => {
          const first = rows[0];
          const label = <span className="permission-name">
            <strong>{permissionLabel(first)}</strong>
            <small>{first.case_id ? caseTitle(first.case_id) : <span>Whole account</span>}</small>
          </span>;
          const entries = rows.map(receipt => <div key={receipt.id} className="integration-receipt">
            <div>
              <span>{receipt.granted ? "Allowed" : "Declined"}</span> <time dateTime={receipt.granted_at}>{permissionTime(receipt.granted_at)}</time>
              {receipt.revoked_at && <small><span>Withdrawn</span> <time dateTime={receipt.revoked_at}>{permissionTime(receipt.revoked_at)}</time></small>}
            </div>
            {receipt.granted && !receipt.revoked_at &&
              <button className="soft-button" disabled={busy} onClick={() => {
                if (receipt.scope === "ai_text_analysis" && receipt.provider_disclosed === "openai" && !receipt.case_id) {
                  ask({ kind: "external-off" });
                  document.getElementById("external-heading")?.scrollIntoView({ block: "center" });
                } else void revoke(receipt);
              }}>Remove permission</button>}
          </div>);
          return <li key={key}>{rows.length === 1 ? <>{label}{entries}</> :
            <details>
              <summary>{label}<span className="permission-count"><span>View choices</span> ({rows.length})</span></summary>
              {entries}
            </details>}
          </li>;
        })}
      </ul>}
    </details>
    <p>MEDUSA does not contact social networks, police or emergency services for you.</p>
  </div>;
}
