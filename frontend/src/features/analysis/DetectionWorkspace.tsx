import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api } from "../auth/session";
import { getChoices, type CaseChoice } from "../vault/evidence";

const categories = {
  cyberbullying: "Cyberbullying", sexual_harassment: "Sexual harassment", threats: "Threats",
  blackmail: "Blackmail", coercion: "Coercion", identity_based_abuse: "Identity-based abuse",
  stalking_indicators: "Stalking indicators", grooming_indicators: "Grooming indicators",
} as const;
type Category = keyof typeof categories;
type Finding = { category: Category; quote?: string; explanation: string; source: string };
type Decision = { category: Category; status: "accepted" | "edited" | "rejected"; replacement_category?: Category };
type Result = {
  detected_language: string; language_support: string; outcome: string; findings: Finding[];
  source: string; model_version: string; analysis_timestamp: string; uncertainty_level: string;
  fallback_reason: string | null; limitations: string[]; missing_context: string[]; suggested_next_steps: string[];
};
type Run = {
  run_id: string; status: string; case_id: string; findings: Result | Record<string, never>;
  review: { status?: string; decisions?: Decision[] };
};
type Preview = { provider: string; model: string; purpose: string; minimized_excerpt: string; preview_digest: string };
const languages: Record<string, string> = {
  auto: "Detect automatically", en: "English", si: "Sinhala", ta: "Tamil",
  singlish: "Romanized Sinhala (Singlish)", tanglish: "Romanized Tamil (Tanglish)", mixed: "Mixed", unknown: "Unknown",
};

function hasResult(value: Run["findings"]): value is Result {
  return Array.isArray(value.findings);
}

function sourceLabel(source: string) {
  return source === "local_rules" ? "Local rules" : source === "openai" ? "External OpenAI" : "Local trained model";
}

export function DetectionWorkspace({
  initialExcerpt = "", initialCaseId = "", onClose, vaultSignal,
}: { initialExcerpt?: string; initialCaseId?: string; onClose?: () => void; vaultSignal?: AbortSignal }) {
  const controller = useRef<AbortController | null>(null);
  const [excerpt, setExcerpt] = useState(initialExcerpt.slice(0, 4000));
  const [caseId, setCaseId] = useState(initialCaseId);
  const [cases, setCases] = useState<CaseChoice[]>([]);
  const [incidents, setIncidents] = useState<{ id: string; title: string }[]>([]);
  const [incidentId, setIncidentId] = useState("");
  const [language, setLanguage] = useState("auto");
  const [mode, setMode] = useState<"local_rules" | "openai">("local_rules");
  const [externalAvailable, setExternalAvailable] = useState(false);
  const [externalConfigured, setExternalConfigured] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [recent, setRecent] = useState<Run[]>([]);
  const [decisions, setDecisions] = useState<Partial<Record<Category, Decision>>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const current = new AbortController();
    const lock = () => current.abort();
    vaultSignal?.addEventListener("abort", lock, { once: true });
    controller.current = current;
    getChoices<CaseChoice>("/cases", current.signal).then((options) => {
      if (!current.signal.aborted) {
        setCases(options);
        setCaseId((id) => options.some((item) => item.id === id) ? id : options[0]?.id ?? "");
      }
    }).catch(() => { if (!current.signal.aborted) setError("Cases could not be loaded."); });
    api<{ external: unknown; external_enabled?: boolean }>("/analysis/providers", { signal: current.signal })
      .then((status) => {
        if (current.signal.aborted) return;
        setExternalConfigured(Boolean(status.external));
        setExternalAvailable(Boolean(status.external) && status.external_enabled === true);
      })
      .catch(() => undefined);
    return () => { vaultSignal?.removeEventListener("abort", lock); current.abort(); controller.current = null; };
  }, [vaultSignal]);

  useEffect(() => {
    setRecent([]);
    setIncidents([]);
    setIncidentId("");
    if (!caseId) return;
    const request = new AbortController();
    getChoices<{ id: string; title: string }>(`/cases/${caseId}/incidents`, request.signal)
      .then((items) => { if (!request.signal.aborted) setIncidents(items); })
      .catch(() => { if (!request.signal.aborted) setError("Incidents could not be loaded."); });
    api<{ items: Run[] }>(`/cases/${caseId}/ai-runs`, { signal: request.signal })
      .then(({ items }) => { if (!request.signal.aborted) setRecent(items); })
      .catch(() => { if (!request.signal.aborted) setError("Recent analyses could not be loaded."); });
    return () => request.abort();
  }, [caseId]);

  async function operate(action: (signal: AbortSignal) => Promise<void>) {
    const signal = controller.current?.signal;
    if (!signal || signal.aborted) return;
    setError("");
    setNotice("");
    setBusy(true);
    try { await action(signal); }
    catch (failure) {
      if (!signal.aborted) setError(failure instanceof Error ? failure.message : "Analysis could not be completed.");
    } finally { if (!signal.aborted) setBusy(false); }
  }

  const base = `/cases/${caseId}/ai-runs`;
  const result = run && hasResult(run.findings) ? run.findings : null;

  function selectRun(item: Run) {
    setRun(item);
    setDecisions(Object.fromEntries((item.review.decisions ?? []).map((decision) => [decision.category, decision])));
  }

  function start() {
    void operate(async (signal) => {
      const receipt = await api<{ id: string }>("/consent", {
        method: "POST", signal, body: JSON.stringify({
          scope: "ai_text_analysis", case_id: caseId, granted: true, provider_disclosed: mode,
          purpose: mode === "openai" ? "Send reviewed, minimized text to OpenAI for classification." :
            "Analyze an explicitly selected text excerpt on the MEDUSA server with local rules.",
          policy_version: "analysis-v1",
        }),
      });
      const response = await api<Run>(base, {
        method: "POST", signal, body: JSON.stringify({
          approved_excerpt: excerpt, input_language: language, provider: mode, consent_receipt_id: receipt.id,
          ...(incidentId ? { incident_id: incidentId } : {}),
          ...(preview ? { preview_digest: preview.preview_digest } : {}),
        }),
      });
      signal.throwIfAborted();
      selectRun(response);
      setRecent((items) => [response, ...items.filter((item) => item.run_id !== response.run_id)]);
      setPreview(null);
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!caseId || !excerpt.trim()) return;
    if (mode === "local_rules") { start(); return; }
    void operate(async (signal) => {
      const response = await api<Preview>(`${base}/preview`, {
        method: "POST", signal, body: JSON.stringify({ approved_excerpt: excerpt, input_language: language }),
      });
      signal.throwIfAborted();
      setPreview(response);
    });
  }

  function saveReview() {
    if (!run || !result) return;
    void operate(async (signal) => {
      const saved = await api<Run>(`${base}/${run.run_id}/review`, {
        method: "PATCH", signal, body: JSON.stringify({ decisions: Object.values(decisions) }),
      });
      signal.throwIfAborted();
      setRun({ ...saved, findings: run.findings });
      setRecent((items) => items.map((item) => item.run_id === saved.run_id ? saved : item));
      setNotice("Review saved to the case.");
    });
  }

  return <section className="panel phase-panel analysis-panel">
    <div className="vault-row"><h1>Harassment detection</h1>{onClose && <button className="soft-button" onClick={onClose}>Close text analysis</button>}</div>
    <p>Review possible cues in an excerpt. Local rules run on the MEDUSA server and do not send text to a model provider.</p>
    <p>Review the conversation around each cue. The rules can flag quoted speech and miss indirect or unfamiliar wording. An empty result cannot establish safety.</p>
    <form className="phase-form" onSubmit={submit}>
      <label>Analysis case<select required value={caseId} disabled={busy} onChange={(event) => {
        setCaseId(event.target.value); setRun(null); setPreview(null);
      }}><option value="">Select a case</option>{cases.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
      <label>Analysis incident (optional)<select value={incidentId} disabled={busy || !caseId} onChange={(event) => {
        setIncidentId(event.target.value); setPreview(null);
      }}><option value="">No incident</option>{incidents.map((item) =>
        <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
      <label>Text excerpt<textarea maxLength={4000} required value={excerpt} disabled={busy}
        onChange={(event) => { setExcerpt(event.target.value); setPreview(null); }} /></label>
      <label>Message language<select value={language} disabled={busy} onChange={(event) => {
        setLanguage(event.target.value); setPreview(null);
      }}>{Object.entries(languages).filter(([key]) => key !== "unknown").map(([key, label]) =>
        <option key={key} value={key}>{label}</option>)}</select></label>
      <label>Analysis method<select value={mode} disabled={busy} onChange={(event) => {
        setMode(event.target.value as typeof mode); setPreview(null);
      }}><option value="local_rules">Local rules</option>
        {externalAvailable && <option value="openai">External OpenAI</option>}</select></label>
      {!externalAvailable && (externalConfigured
        ? <p>External analysis is turned off for your account. <Link to="/app/module/integrations">Manage it in Integrations</Link></p>
        : <p>External analysis is unavailable. Sinhala, Tamil, Romanized and mixed-language rules are experimental.</p>)}
      <button className="button" disabled={busy || !caseId}>{mode === "local_rules" ? "Analyze with local rules" : "Preview external request"}</button>
    </form>
    {preview && <section className="phase-panel" aria-label="External analysis consent">
      <h2>Approve external analysis</h2>
      <p>{preview.provider} · {preview.model} · {preview.purpose}. Review the full text below for remaining identifiers before sending.</p>
      <pre className="vault-text-preview">{preview.minimized_excerpt}</pre>
      <div className="vault-row"><button className="soft-button" disabled={busy} onClick={() => { setPreview(null); setMode("local_rules"); }}>Decline</button>
        <button className="button" disabled={busy} onClick={start}>Approve and send</button></div>
    </section>}
    {busy && <p role="status">Working…</p>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {result && <section aria-label="Analysis results">
      <h2>Analysis results</h2>
      <p>{sourceLabel(result.source)} · {result.model_version} · {languages[result.detected_language] ?? "Unknown"} ({result.language_support.replace(/_/g, " ")})</p>
      <p>{new Date(result.analysis_timestamp).toLocaleString()} · Uncertainty: {result.uncertainty_level}</p>
      {result.fallback_reason && <p role="status">The optional classifier was unavailable or its output was rejected. Local rules are shown.</p>}
      {!result.findings.length && <p>No pattern matched, or there is insufficient context to draw a conclusion.</p>}
      {result.findings.map((finding) => {
        const decision = decisions[finding.category];
        return <article className="analysis-finding" key={finding.category}>
          <h3>{categories[finding.category]} · {sourceLabel(finding.source)}</h3>
          <p>{finding.explanation}</p>
          {finding.quote ? <blockquote><mark>{finding.quote}</mark></blockquote> : <p>The excerpt was not stored with the case.</p>}
          {run?.status === "completed" && <div className="vault-row">
            <label>Review {categories[finding.category]}<select value={decision?.status ?? ""} disabled={busy}
              onChange={(event) => {
                const status = event.target.value as Decision["status"];
                setDecisions((current) => ({ ...current, [finding.category]: status ? { category: finding.category, status } : undefined }));
              }}><option value="">Choose a decision</option><option value="accepted">Accept</option>
              <option value="edited">Edit category</option><option value="rejected">Reject</option></select></label>
            {decision?.status === "edited" && <label>Corrected category<select value={decision.replacement_category ?? ""}
              onChange={(event) => setDecisions((current) => ({ ...current,
                [finding.category]: { ...decision, replacement_category: event.target.value as Category } }))}>
              <option value="">Select category</option>{Object.entries(categories).filter(([key]) => key !== finding.category)
                .map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>}
          </div>}
        </article>;
      })}
      <p>{result.limitations.join(" ")}</p><p>Context to review: {result.missing_context.join(" ")}</p>
      <ul>{result.suggested_next_steps.map((step) => <li key={step}>{step}</li>)}</ul>
      {run?.status === "completed" && !!result.findings.length && <button className="button" disabled={busy ||
        result.findings.some(({ category }) => !decisions[category] ||
          (decisions[category]?.status === "edited" && !decisions[category]?.replacement_category))}
        onClick={saveReview}>Save review to case</button>}
    </section>}
    {run && !result && <p role="status">Analysis status: {run.status}.</p>}
    {!!recent.length && <section aria-label="Recent case analyses"><h2>Recent case analyses</h2>
      <ul>{recent.map((item) => <li key={item.run_id}>
        <button className="soft-button" disabled={busy} onClick={() => void operate(async (signal) => {
          const current = await api<Run>(`${base}/${item.run_id}`, { signal });
          if (!signal.aborted) selectRun(current);
        })}>{item.status} · {item.review.status ?? "suggested"} · {item.run_id.slice(0, 8)}</button>
      </li>)}</ul>
    </section>}
  </section>;
}
