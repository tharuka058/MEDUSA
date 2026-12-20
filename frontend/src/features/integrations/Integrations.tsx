import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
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
const SCOPE_NAMES: Record<string, string> = {
  local_storage: "Local storage", metadata_sync: "Evidence metadata sync", ai_text_analysis: "Text analysis",
  ai_image_screening: "Image screening", trusted_circle_share: "Trusted Circle sharing",
  emergency_sms_location: "Emergency message location",
};

function date(value: string | null | undefined) {
  return value ? new Date(value).toLocaleDateString() : "";
}

export function Integrations() {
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
    setStatus(next);
    setReceipts(history);
    setPacks(saved);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).catch(() => {
      if (!controller.signal.aborted) setError("Integration settings could not be loaded.");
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
      setError("The change could not be saved. Nothing was changed. Try again.");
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
          return "External text analysis is on. Each request still asks for your approval.";
        });
      case "external-off":
        return run(async () => {
          const result = await api<{ consents_revoked: number }>("/integrations/external-ai", {
            method: "PUT", body: JSON.stringify({ enabled: false }),
          });
          return result.consents_revoked ? "External text analysis is off. Related consents were withdrawn."
            : "External text analysis is off.";
        });
      case "sync-on":
        return run(async () => { await enableSync(action.item.case_id, signal); return "Metadata sync is on for this case."; });
      case "sync-off":
        return run(async () => {
          await api("/integrations/metadata-sync/disable", { method: "POST", body: JSON.stringify({ case_id: action.item.case_id }) });
          return "Metadata sync is off for this case.";
        });
      case "sync-off-all":
        return run(async () => {
          await api("/integrations/metadata-sync/disable", { method: "POST", body: JSON.stringify({}) });
          return "Metadata sync is off for all cases.";
        });
      case "library-remove":
        return run(async () => { await removePack(action.language); return "The offline library was removed from this device."; });
    }
  }

  async function revoke(receipt: Receipt) {
    await run(async () => {
      await api(`/consent/${receipt.id}/revoke`, { method: "POST" });
      return "Consent withdrawn.";
    });
  }

  if (loading) return <div className="page"><p role="status">Loading integrations…</p></div>;

  const external = status?.external_ai;
  const syncCases = status?.metadata_sync.cases ?? [];
  const syncing = syncCases.filter((item) => item.enabled);
  const savedLanguages = libraryLanguages.filter((language) => language in packs);
  const caseTitle = (id: string | null) => id ? syncCases.find((item) => item.case_id === id)?.case_title ?? null : null;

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

  return <div className="page">
    <header className="phase-heading">
      <span className="page-eyebrow">Settings</span>
      <h1>Optional features</h1>
      <p>Optional features that send information beyond this device or keep extra copies on it. Each one stays off until you turn it on, and you can turn it off here at any time.</p>
      <p>MEDUSA has no integrations that contact platforms, police or emergency services. Nothing is sent to them for you.</p>
    </header>
    {error && <p className="phase-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}

    <div className="integration-grid">
      <section className="panel phase-panel integration-card" aria-labelledby="external-heading">
        <div className="integration-head">
          <h2 id="external-heading">External text analysis</h2>
          <span className={`integration-state ${external?.enabled ? "is-on" : ""}`}>{external?.enabled ? "On" : "Off"}</span>
        </div>
        <p>Lets Check messages send text you choose to an outside service for a second opinion. The local check always works without it.</p>
        <dl className="integration-facts">
          <div><dt>Server status</dt><dd>{external?.available ? "Available" : "Not configured on this server"}</dd></div>
          {external?.available && <div><dt>Provider</dt><dd>OpenAI · {external.model}</dd></div>}
          <div><dt>Active consents</dt><dd>{external?.active_consents.length ?? 0}</dd></div>
        </dl>
        {!!external?.active_consents.length && <ul className="phase-list">{external.active_consents.map((row) => <li key={row.id}>
          {row.case_id ? <span data-user-content>{row.case_title ?? caseTitle(row.case_id)}</span> : <span>Account opt-in</span>}
          <small><span>Granted</span> {date(row.granted_at)}</small>
        </li>)}</ul>}
        {external?.enabled
          ? <button className="soft-button" disabled={busy} onClick={() => ask({ kind: "external-off" })}>Turn off external text analysis</button>
          : external?.available
            ? <button className="button" disabled={busy} onClick={() => ask({ kind: "external-on" })}>Turn on external text analysis</button>
            : <p className="incident-log-hint">An administrator must configure the provider before this can be turned on.</p>}
        {confirmPanel("external-on", <>
          <p>When you choose external analysis for a message, MEDUSA shows you the minimized excerpt first. Handles, emails and phone numbers are masked. Only after you approve that exact excerpt and give consent for the case is it sent to OpenAI.</p>
          <p>Nothing is sent when you turn this on. Evidence files and vault originals are never sent.</p>
        </>, "Turn on", true)}
        {confirmPanel("external-off", <p>This stops new external requests and withdraws every external analysis consent, including any request that has not been sent yet. Results already saved to your cases stay until you delete them.</p>,
          "Turn off")}
      </section>

      <section className="panel phase-panel integration-card" aria-labelledby="sync-heading">
        <div className="integration-head">
          <h2 id="sync-heading">Evidence metadata sync</h2>
          <span className={`integration-state ${syncing.length ? "is-on" : ""}`}>{syncing.length ? "On" : "Off"}</span>
        </div>
        <p>Saves an evidence item's fingerprint (SHA-256), type, size and collection time to your account, per case. Originals, titles and descriptions stay encrypted on this device.</p>
        {!syncCases.length && <p>No cases yet. <Link to="/app">Create a case from your dashboard</Link></p>}
        <ul className="integration-cases">{syncCases.map((item) => <li key={item.case_id}>
          <div>
            <strong data-user-content>{item.case_title}</strong>
            <small>{item.enabled ? <><span>On</span> · <span>Consent granted</span> {date(item.consent_granted_at)}</> : <span>Off</span>}</small>
            <small><span>Synced evidence references</span>: {item.synced_references}</small>
          </div>
          {item.enabled
            ? <button className="soft-button" disabled={busy} onClick={() => ask({ kind: "sync-off", item })}>Turn off for this case</button>
            : <button className="soft-button" disabled={busy} onClick={() => ask({ kind: "sync-on", item })}>Turn on for this case</button>}
          {(confirm?.kind === "sync-off" || confirm?.kind === "sync-on") && confirm.item.case_id === item.case_id &&
            confirmPanel(confirm.kind, confirm.kind === "sync-on"
              ? <p>Technical metadata for evidence you choose to sync from this case will be saved to your account. You still choose each item in the Evidence Vault.</p>
              : <p>New evidence from this case will stay on this device only, and the sync consent is withdrawn. References already synced stay until you remove them in the Evidence Vault or delete the case.</p>,
            confirm.kind === "sync-on" ? "Turn on" : "Turn off")}
        </li>)}</ul>
        {syncing.length > 1 && <button className="soft-button" disabled={busy} onClick={() => ask({ kind: "sync-off-all" })}>Turn off for all cases</button>}
        {confirmPanel("sync-off-all", <p>Every case returns to device-only storage and every metadata sync consent is withdrawn. Synced references stay until you remove them.</p>, "Turn off for all cases")}
      </section>

      <section className="panel phase-panel integration-card" aria-labelledby="library-heading">
        <div className="integration-head">
          <h2 id="library-heading">Offline public library</h2>
          <span className={`integration-state ${savedLanguages.length ? "is-on" : ""}`}>{savedLanguages.length ? "Saved" : "Not saved"}</span>
        </div>
        <p>A copy of public Academy lessons and the legal resource directory, kept in this browser for offline reading. It contains no account or case information and nothing is sent when you read it.</p>
        <ul className="integration-cases">{libraryLanguages.map((language) => <li key={language}>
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
        </li>)}</ul>
        <div className="vault-row">
          <Link className="soft-button" to="/offline">Download or refresh the library</Link>
          {savedLanguages.length > 1 && <button className="soft-button" disabled={busy} onClick={() => ask({ kind: "library-remove" })}>Remove all languages</button>}
        </div>
        {confirm?.kind === "library-remove" && !confirm.language &&
          confirmPanel("library-remove", <p>Every saved language is deleted from this browser.</p>, "Remove all")}
      </section>
    </div>

    <section className="panel phase-panel" aria-labelledby="history-heading">
      <h2 id="history-heading">Consent history</h2>
      <p>Every consent you have given, including withdrawn ones. Withdrawing a consent stops future processing under it.</p>
      {!receipts.length ? <p>No consents recorded.</p> : <ul className="phase-list">{receipts.map((receipt) => <li key={receipt.id} className="integration-receipt">
        <div>
          <strong>{SCOPE_NAMES[receipt.scope] ?? receipt.scope}</strong>
          <small>{receipt.case_id ? <span data-user-content>{caseTitle(receipt.case_id) ?? ""}</span> : <span>Whole account</span>}
            {receipt.provider_disclosed && <> · <span data-user-content>{receipt.provider_disclosed}</span></>}</small>
          <small><span>Granted</span> {date(receipt.granted_at)}{receipt.revoked_at && <> · <span>Withdrawn</span> {date(receipt.revoked_at)}</>}
            {!receipt.granted && <> · <span>Declined</span></>}</small>
        </div>
        {receipt.granted && !receipt.revoked_at &&
          <button className="soft-button" disabled={busy} onClick={() => {
            // Withdrawing the account opt-in uses the full off switch, so case consents for OpenAI go too.
            if (receipt.scope === "ai_text_analysis" && receipt.provider_disclosed === "openai" && !receipt.case_id) {
              ask({ kind: "external-off" });
              document.getElementById("external-heading")?.scrollIntoView({ block: "center" });
            } else void revoke(receipt);
          }}>Withdraw consent</button>}
      </li>)}</ul>}
    </section>
  </div>;
}
