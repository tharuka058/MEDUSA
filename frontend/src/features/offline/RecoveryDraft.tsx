import { useEffect, useState } from "react";
import { api, ApiError } from "../auth/session";
import { seal, unseal } from "../vault/crypto";
import { readRecoveryDraft, replaceRecoveryDraft } from "../vault/storage";
import { useOnline } from "./network";

const steps = {
  password: "Review passwords", sessions: "Review active sessions", two_factor: "Review two-step verification",
  privacy: "Review privacy settings", preserve: "Preserve evidence", block_report: "Consider blocking or reporting",
};
type Step = keyof typeof steps;
type Plan = { checklist: Partial<Record<Step, boolean>>; next_step: string };
type Draft = Plan & { caseId: string; baseline: string; pending: boolean };
type Snapshot = { baseline: string; plan: Plan };
const empty: Draft = { checklist: {}, next_step: "", caseId: "", baseline: "", pending: false };
const draftId = "recovery";

export function RecoveryDraft({ owner, vaultKey, signal, cases }: {
  owner: string; vaultKey: CryptoKey; signal: AbortSignal; cases: { id: string; title: string }[];
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [revision, setRevision] = useState<string>();
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState<Snapshot | null>(null);
  const [dirty, setDirty] = useState(false);
  const online = useOnline();
  useEffect(() => {
    let active = true;
    readRecoveryDraft(owner, signal).then(async (row) => {
      if (!row) { if (active && !signal.aborted) setDraft(empty); return; }
      const bytes = new Uint8Array(await unseal(vaultKey, row, owner, draftId, "recovery-draft"));
      try {
        const value = JSON.parse(new TextDecoder().decode(bytes));
        if (active && !signal.aborted) { setDraft(value); setRevision(row.revision); }
      } finally { bytes.fill(0); }
    }).catch(() => { if (active && !signal.aborted) setError("The encrypted recovery draft could not be opened."); });
    return () => { active = false; };
  }, [owner, vaultKey, signal]);

  async function persist(value: Draft) {
    const next = crypto.randomUUID();
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    try {
      const box = await seal(vaultKey, owner, draftId, "recovery-draft", bytes, signal);
      await replaceRecoveryDraft(owner, revision, { ...box, revision: next }, signal);
      signal.throwIfAborted();
      setRevision(next); setDraft(value); setDirty(false);
    } finally { bytes.fill(0); }
  }

  async function operate(action: () => Promise<void>) {
    setBusy(true); setError(""); setStatus("");
    try { await action(); }
    catch (failure) { if (!signal.aborted) setError(failure instanceof Error ? failure.message : "The draft action failed."); }
    finally { if (!signal.aborted) setBusy(false); }
  }

  if (!draft) return <section className="panel phase-panel"><h2>Offline recovery draft</h2>
    {error ? <p role="alert">{error}</p> : <p role="status">Loading encrypted draft…</p>}</section>;
  const current = draft;
  const endpoint = (id: string) => `/cases/${id}/recovery-draft`;
  function bind(caseId: string) {
    if (!caseId) return;
    void operate(async () => {
      const snapshot = await api<Snapshot>(endpoint(caseId), { signal });
      signal.throwIfAborted();
      if (current.pending || dirty) {
        setConflict(snapshot);
        setDraft({ ...current, caseId, baseline: "" }); setDirty(true);
      } else {
        await persist({ checklist: snapshot.plan.checklist, next_step: snapshot.plan.next_step,
          caseId, baseline: snapshot.baseline, pending: false });
        setStatus("Current case plan loaded for drafting.");
      }
    });
  }

  function sync() {
    void operate(async () => {
      // Confirm the local draft has not changed before sending. The API verifies the owner and baseline again.
      const saved = await readRecoveryDraft(owner, signal);
      if (saved?.revision !== revision) throw new Error("The draft changed in another tab. Reopen it before syncing.");
      try {
        const updated = await api<Snapshot>(endpoint(current.caseId), {
          method: "PATCH", signal, body: JSON.stringify({
            checklist: current.checklist, next_step: current.next_step, baseline: current.baseline,
          }),
        });
        await persist({ ...current, baseline: updated.baseline, pending: false });
        setStatus("Recovery draft synchronized.");
      } catch (failure) {
        if (failure instanceof ApiError && failure.status === 409) {
          const snapshot = await api<Snapshot>(endpoint(current.caseId), { signal });
          signal.throwIfAborted();
          setConflict(snapshot);
        }
        throw failure;
      }
    });
  }

  return <section className="panel phase-panel phase-form"><h2>Offline recovery draft</h2>
    <p>Store changes encrypted in this vault. Review the target case plan before synchronizing. Nothing synchronizes automatically.</p>
    <label>Draft case<select value={current.caseId} disabled={busy || !online || !!conflict}
      onChange={(event) => bind(event.target.value)}><option value="">Choose a case online</option>
      {cases.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
      {current.caseId && !cases.some((item) => item.id === current.caseId) && <option value={current.caseId}>Linked case</option>}
    </select></label>
    <fieldset disabled={busy || !!conflict}><legend>Recovery checklist</legend>
      {(Object.entries(steps) as [Step, string][]).map(([step, label]) => <label className="report-check" key={step}>
        <input type="checkbox" checked={!!current.checklist[step]} onChange={(event) => {
          setDraft({ ...current, checklist: { ...current.checklist, [step]: event.target.checked } }); setDirty(true);
        }} />{label}</label>)}
      <label>Draft next step<textarea maxLength={500} value={current.next_step} onChange={(event) => {
        setDraft({ ...current, next_step: event.target.value }); setDirty(true);
      }} /></label>
    </fieldset>
    {conflict && <section aria-label="Current server recovery plan"><h3>Review the current server plan</h3>
      <p>{conflict.plan.next_step || "No next step saved on the server."}</p>
      <ul>{Object.entries(steps).filter(([key]) => conflict.plan.checklist[key as Step]).map(([key, label]) => <li key={key}>{label}</li>)}</ul>
      <button className="soft-button" disabled={busy} onClick={() => void operate(async () => {
        await persist({ ...current, baseline: conflict.baseline, pending: true }); setConflict(null);
        setStatus("Draft kept. Sync again to apply it to the reviewed plan.");
      })}>Keep my draft after review</button>
      <button className="soft-button" disabled={busy} onClick={() => void operate(async () => {
        await persist({ ...current, ...conflict.plan, baseline: conflict.baseline, pending: false }); setConflict(null);
        setStatus("Server plan copied to this vault.");
      })}>Use the server plan</button>
    </section>}
    <div className="vault-row">
      <button className="button" disabled={busy || !dirty || !!conflict}
        onClick={() => void operate(async () => { await persist({ ...current, pending: true }); setStatus("Encrypted draft saved."); })}>Save encrypted draft</button>
      <button className="soft-button" disabled={busy || dirty || !online || !current.pending || !current.baseline || !!conflict}
        onClick={sync}>Synchronize recovery draft</button>
    </div>
    {dirty ? <p role="status">Unsaved draft changes.</p> : current.pending && <p role="status">Draft pending synchronization.</p>}
    {error && <p role="alert">{error}</p>}{status && <p role="status">{status}</p>}
  </section>;
}
