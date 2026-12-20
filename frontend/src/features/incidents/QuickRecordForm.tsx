import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api } from "../auth/session";
import type { CaseChoice } from "../vault/evidence";

export type QuickRecordResult = {
  case: CaseChoice & { case_code: string };
  incident: { id: string; title: string; incident_type: string; platform: string | null };
};

export function QuickRecordForm({
  cases, loading, caseLoadError, disabled, onBusyChange, onSaved, showLogLink = true, initialCaseId = "",
}: {
  cases: CaseChoice[]; loading: boolean; caseLoadError: boolean; disabled?: boolean;
  onBusyChange?: (busy: boolean) => void; onSaved: (item: QuickRecordResult) => void; showLogLink?: boolean;
  initialCaseId?: string;
}) {
  const [saving, setSaving] = useState(false);
  const [quickError, setQuickError] = useState("");
  const [quickSaved, setQuickSaved] = useState<QuickRecordResult | null>(null);
  const [relatedCaseId, setRelatedCaseId] = useState(initialCaseId);
  const busy = saving || Boolean(disabled);

  useEffect(() => setRelatedCaseId(initialCaseId), [initialCaseId]);

  async function quickRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const title = String(data.get("title")).trim();
    setQuickError("");
    setQuickSaved(null);
    if (!title) {
      setQuickError("Write a short description of what happened.");
      return;
    }
    setSaving(true);
    onBusyChange?.(true);
    try {
      const item = await api<QuickRecordResult>("/incidents/quick-record", {
        method: "POST", body: JSON.stringify({
          title, incident_type: data.get("type"), platform: String(data.get("platform")).trim() || null,
          case_id: data.get("case_id") || null,
        }),
      });
      onSaved(item);
      setQuickSaved(item);
      form.reset();
    } catch (error) {
      setQuickError(error instanceof Error ? error.message : "Unable to save the incident.");
    } finally {
      setSaving(false);
      onBusyChange?.(false);
    }
  }

  return (
    <section className="panel phase-panel dashboard-quick-record" aria-labelledby="quick-record-heading">
      <h2 id="quick-record-heading">Record what happened</h2>
      <p>Start with a few words. MEDUSA will organize the incident for you.</p>
      <form className="phase-form" onSubmit={quickRecord} aria-busy={busy}>
        <label>What happened?<input name="title" required maxLength={160} placeholder="For example: Someone sent me unwanted messages" /></label>
        <p className="quick-record-hint">Use a short description. Leave out names or personal details if you prefer.</p>
        <details open={Boolean(initialCaseId)}>
          <summary>Add details (optional)</summary>
          {caseLoadError && <p role="status">Your existing situations could not be loaded. You can still start a new one.</p>}
          <div className="quick-record-details">
            <label>Related situation<select name="case_id" value={relatedCaseId}
              onChange={(event) => setRelatedCaseId(event.target.value)} disabled={loading || caseLoadError}>
              <option value="">Start a new situation</option>
              {cases.map((item) => <option data-user-content key={item.id} value={item.id}>{item.title}</option>)}
            </select></label>
            <label>What kind of incident?<select name="type" defaultValue="other">
              <option value="other">Not sure yet</option><option value="harassment">Harassment</option>
              <option value="threat">Threats</option><option value="unwanted_contact">Unwanted contact</option>
              <option value="blackmail">Blackmail</option><option value="impersonation">Fake profile or impersonation</option>
              <option value="coercion">Pressure or coercion</option><option value="doxxing">Sharing private information</option>
            </select></label>
            <label>Where did it happen? (optional)<input name="platform" maxLength={64} placeholder="For example: Instagram" /></label>
          </div>
        </details>
        <button className="button" disabled={busy}>{busy ? "Saving..." : "Save what happened"}</button>
        {quickError && <p role="alert" className="phase-error">{quickError}</p>}
      </form>
      {quickSaved && <div className="quick-record-success">
        <p role="status">Saved. You can return to this record anytime.</p>
        <div className="vault-row">
          {initialCaseId && <Link className="button" to={`/app/attack-chain?case=${encodeURIComponent(quickSaved.case.id)}`}>Return to Connect incidents</Link>}
          <Link className="soft-button" to="/app/vault" state={{ caseId: quickSaved.case.id, incidentId: quickSaved.incident.id }}>Save evidence privately</Link>
          <Link className="soft-button" to="/app/detection" state={{ caseId: quickSaved.case.id, incidentId: quickSaved.incident.id }}>Check a message</Link>
          {showLogLink && <Link className="soft-button" to="/app/module/incident-log">View your incident log</Link>}
        </div>
      </div>}
    </section>
  );
}
