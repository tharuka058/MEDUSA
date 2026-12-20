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
const plainExplanations: Record<Category, string> = {
  cyberbullying: "This message may contain an insult or an attempt to humiliate someone.",
  sexual_harassment: "This message may contain an unwanted sexual comment or demand.",
  threats: "This message may be threatening someone with harm.",
  blackmail: "Someone may be threatening to share private information unless a demand is met.",
  coercion: "Someone may be using pressure or threats to make another person do something.",
  identity_based_abuse: "Someone may be targeting another person because of who they are.",
  stalking_indicators: "This message may describe unwanted monitoring or contact.",
  grooming_indicators: "This message may encourage secrecy or test someone's boundaries. Age and intent remain unknown.",
};
type Finding = { category: Category; quote?: string; explanation: string; source: string };
type Decision = { category: Category; status: "accepted" | "edited" | "rejected"; replacement_category?: Category };
type Result = {
  detected_language: string; language_support: string; outcome: string; findings: Finding[];
  source: string; model_version: string; analysis_timestamp: string; uncertainty_level: string;
  fallback_reason: string | null; limitations: string[]; missing_context: string[]; suggested_next_steps: string[];
};
type Run = {
  run_id: string; status: string; case_id: string; incident_id?: string | null; created_at: string; findings: Result | Record<string, never>;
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

const contextQuestions = [
  { id: "safety", text: "Do you feel safe right now?" },
  { id: "repeated", text: "Has this person contacted or threatened you more than once?" },
  { id: "reach", text: "Are you worried this person could find or approach you in person?" },
] as const;
type ContextQuestion = (typeof contextQuestions)[number]["id"];
type ContextAnswer = "yes" | "no" | "unsure" | "skip";

function ContextCheckIn({ caseId }: { caseId: string }) {
  const [step, setStep] = useState(-1);
  const [answers, setAnswers] = useState<Partial<Record<ContextQuestion, ContextAnswer>>>({});
  const question = contextQuestions[step];
  const safetyConcern = answers.safety === "no" || answers.safety === "unsure" ||
    answers.reach === "yes" || answers.reach === "unsure";
  const planPath = caseId ? `/app/recovery?case=${caseId}` : "/app/recovery";

  function answer(value: ContextAnswer) {
    if (!question) return;
    setAnswers((current) => ({ ...current, [question.id]: value }));
    setStep((current) => current + 1);
  }

  function clear() {
    setAnswers({});
    setStep(-1);
  }

  return <section className="analysis-context-check" aria-labelledby="context-check-title">
    <h3 id="context-check-title">Would you like help choosing your next step?</h3>
    <p>Answer a few optional questions about your situation. Your answers stay in this page and are cleared when you leave.</p>
    {step === -1 && <button className="soft-button" onClick={() => setStep(0)}>Answer a few questions</button>}
    {safetyConcern && <div className="analysis-context-support">
      <p>Give your immediate safety priority. If you need urgent help, you can find local support options here.</p>
      <div className="vault-row">
        <Link className="button" to="/app/module/legal-resources">Find support resources</Link>
        <Link className="soft-button" to={planPath}>Open a safety plan</Link>
      </div>
    </div>}
    {question && <fieldset className="analysis-context-question">
      <legend>{question.text}</legend>
      <div className="analysis-context-options">
        <button className="soft-button" onClick={() => answer("yes")}>Yes</button>
        <button className="soft-button" onClick={() => answer("no")}>No</button>
        <button className="soft-button" onClick={() => answer("unsure")}>Not sure</button>
        <button className="soft-button" onClick={() => answer("skip")}>Prefer not to answer</button>
      </div>
      <button className="soft-button" onClick={clear}>Skip questions</button>
    </fieldset>}
    {step === contextQuestions.length && <div role="status">
      <p>Thank you for sharing. Choose only the next step that feels appropriate to you.</p>
      {answers.repeated === "yes" && <p>Repeated contact can be easier to understand when you keep separate records. <Link to="/app/module/incident-log">Review your incident log</Link>.</p>}
      {!safetyConcern && <Link className="soft-button" to={planPath}>Explore support and safety planning</Link>}
      <button className="soft-button" onClick={clear}>Clear answers</button>
    </div>}
  </section>;
}

export function DetectionWorkspace({
  initialExcerpt = "", initialCaseId = "", initialIncidentId = "", onClose, vaultSignal,
}: { initialExcerpt?: string; initialCaseId?: string; initialIncidentId?: string; onClose?: () => void; vaultSignal?: AbortSignal }) {
  const controller = useRef<AbortController | null>(null);
  const initialIncident = useRef(initialIncidentId);
  const resultHeading = useRef<HTMLHeadingElement | null>(null);
  const [excerpt, setExcerpt] = useState(initialExcerpt.slice(0, 4000));
  const [caseId, setCaseId] = useState(initialCaseId);
  const [cases, setCases] = useState<CaseChoice[]>([]);
  const [incidents, setIncidents] = useState<{ id: string; title: string }[]>([]);
  const [incidentId, setIncidentId] = useState("");
  const [loadingCases, setLoadingCases] = useState(true);
  const [loadingIncidents, setLoadingIncidents] = useState(false);
  const [creating, setCreating] = useState<"case" | "incident" | null>(null);
  const [recordTitle, setRecordTitle] = useState("");
  const [language, setLanguage] = useState("auto");
  const [mode, setMode] = useState<"local_rules" | "openai">("local_rules");
  const [externalAvailable, setExternalAvailable] = useState(false);
  const [externalConfigured, setExternalConfigured] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [quickResult, setQuickResult] = useState<Result | null>(null);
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
    setLoadingCases(true);
    getChoices<CaseChoice>("/cases", current.signal).then((options) => {
      if (!current.signal.aborted) {
        setCases(options);
        setCaseId((id) => options.some((item) => item.id === id) ? id : "");
      }
    }).catch(() => { if (!current.signal.aborted) { setCaseId(""); setError("Cases could not be loaded."); } })
      .finally(() => { if (!current.signal.aborted) setLoadingCases(false); });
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
    setLoadingIncidents(Boolean(caseId));
    if (!caseId || loadingCases) return;
    const request = new AbortController();
    getChoices<{ id: string; title: string }>(`/cases/${caseId}/incidents`, request.signal)
      .then((items) => {
        if (request.signal.aborted) return;
        setIncidents(items);
        if (caseId === initialCaseId && items.some((item) => item.id === initialIncident.current)) {
          setIncidentId(initialIncident.current);
        }
        initialIncident.current = "";
      })
      .catch(() => { if (!request.signal.aborted) setError("Incidents could not be loaded."); })
      .finally(() => { if (!request.signal.aborted) setLoadingIncidents(false); });
    api<{ items: Run[] }>(`/cases/${caseId}/ai-runs`, { signal: request.signal })
      .then(({ items }) => { if (!request.signal.aborted) setRecent(items); })
      .catch(() => { if (!request.signal.aborted) setError("Recent analyses could not be loaded."); });
    return () => request.abort();
  }, [caseId, loadingCases, initialCaseId]);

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
  const result = quickResult ?? (run && hasResult(run.findings) ? run.findings : null);

  useEffect(() => {
    if (result) {
      resultHeading.current?.focus({ preventScroll: true });
      resultHeading.current?.scrollIntoView({ block: "start" });
    }
  }, [result]);

  function clearResult() {
    setRun(null);
    setQuickResult(null);
    setDecisions({});
    setPreview(null);
    setNotice("");
  }

  function chooseCreation(kind: "case" | "incident" | null) {
    setCreating(kind);
    setRecordTitle("");
    setError("");
  }

  function createRecord() {
    const title = recordTitle.trim();
    if (!creating || !title || busy) return;
    void operate(async (signal) => {
      if (creating === "case") {
        const item = await api<CaseChoice>("/cases", {
          method: "POST", signal, body: JSON.stringify({ title }),
        });
        signal.throwIfAborted();
        setCases((items) => [item, ...items.filter((entry) => entry.id !== item.id)]);
        setCaseId(item.id);
        clearResult();
        setNotice("Case created. Your message is ready to check.");
      } else {
        const item = await api<{ id: string; title: string }>(`/cases/${caseId}/incidents`, {
          method: "POST", signal, body: JSON.stringify({ title, incident_type: "other" }),
        });
        signal.throwIfAborted();
        setIncidents((items) => [item, ...items.filter((entry) => entry.id !== item.id)]);
        setIncidentId(item.id);
        clearResult();
        setNotice("Incident created. Your message is ready to check.");
      }
      chooseCreation(null);
    });
  }

  function selectRun(item: Run) {
    setQuickResult(null);
    setRun(item);
    setDecisions(Object.fromEntries((item.review.decisions ?? []).map((decision) => [decision.category, decision])));
  }

  function start() {
    void operate(async (signal) => {
      const receipt = await api<{ id: string }>("/consent", {
        method: "POST", signal, body: JSON.stringify({
          scope: "ai_text_analysis", ...(caseId ? { case_id: caseId } : {}), granted: true, provider_disclosed: mode,
          purpose: mode === "openai" ? "Send reviewed, minimized text to OpenAI for classification." :
            "Analyze an explicitly selected text excerpt on the MEDUSA server with local rules.",
          policy_version: caseId ? "analysis-v1" : "quick-check-v1",
        }),
      });
      if (!caseId) {
        const checked = await api<Result>("/analysis/quick-check", {
          method: "POST", signal, body: JSON.stringify({
            approved_excerpt: excerpt, input_language: language, consent_receipt_id: receipt.id,
          }),
        });
        signal.throwIfAborted();
        setQuickResult(checked);
        return;
      }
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
    if (creating || busy || (caseId && (loadingCases || loadingIncidents)) || !excerpt.trim() || (mode === "openai" && !caseId)) return;
    clearResult();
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
    <div className="vault-row"><h1>Check messages</h1>{onClose && <button className="soft-button" onClick={onClose}>Close text analysis</button>}</div>
    <p>Paste a message that worries you. MEDUSA can look for possible signs of harm.</p>
    <form className="phase-form" onSubmit={submit}>
      {initialExcerpt.length > 4000 && <p>Only the first 4,000 characters from the selected evidence are included. Edit the excerpt before checking.</p>}
      <label>Message to check<textarea maxLength={4000} required value={excerpt} disabled={busy}
        onChange={(event) => { setExcerpt(event.target.value); clearResult(); }} /></label>
      <p className="analysis-hint">Remove details you do not need checked. <span>{excerpt.length}/4000</span></p>
      <div className="analysis-saving">
        {caseId ? <>
          <p><strong>Save findings to:</strong> <span data-user-content>{cases.find((item) => item.id === caseId)?.title ?? "Loading case..."}</span></p>
          {incidentId && <p><strong>Incident:</strong> <span data-user-content>{incidents.find((item) => item.id === incidentId)?.title}</span></p>}
          <p>The original message is not saved.</p>
        </> : <p>Check without saving. Only your permission to run the check is recorded.</p>}
      </div>
      <details className="analysis-settings">
        <summary>Change saving or language (optional)</summary>
        <div className="analysis-settings-fields">
      <label>Analysis case<select value={creating === "case" ? "new" : caseId} disabled={busy || loadingCases} onChange={(event) => {
        if (event.target.value === "new") { chooseCreation("case"); return; }
        chooseCreation(null);
        initialIncident.current = "";
        clearResult();
        setIncidentId("");
        setCaseId(event.target.value);
        if (!event.target.value) setMode("local_rules");
      }}><option value="">Check without saving</option>{cases.map((item) => <option data-user-content key={item.id} value={item.id}>{item.title}</option>)}
        <option value="new">Create a new case</option></select></label>
      {loadingCases && <p role="status">Loading your cases...</p>}
      {creating === "case" ? <div className="analysis-record-form">
        <p>A case keeps information about one situation together. Use a short title of your choice.</p>
        <label>New case title<input value={recordTitle} maxLength={160} disabled={busy} onChange={(event) => setRecordTitle(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); createRecord(); } }} /></label>
        <div className="vault-row"><button className="button" type="button" disabled={busy || !recordTitle.trim()} onClick={createRecord}>Create case</button><button className="soft-button" type="button" disabled={busy} onClick={() => chooseCreation(null)}>Cancel</button></div>
      </div> : null}
      {caseId && creating !== "case" && <>
        <label>Analysis incident (optional)<select value={creating === "incident" ? "new" : incidentId} disabled={busy || loadingIncidents} onChange={(event) => {
          if (event.target.value === "new") { chooseCreation("incident"); return; }
          chooseCreation(null);
          setIncidentId(event.target.value); clearResult();
        }}><option value="">No incident</option>{incidents.map((item) =>
          <option data-user-content key={item.id} value={item.id}>{item.title}</option>)}
          <option value="new">Create a new incident</option></select></label>
        {loadingIncidents && <p role="status">Loading incidents...</p>}
        {creating === "incident" && <div className="analysis-record-form">
          <p>An incident is one thing that happened. You can add more details in the Incident Log later.</p>
          <label>New incident title<input value={recordTitle} maxLength={180} disabled={busy} onChange={(event) => setRecordTitle(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); createRecord(); } }} /></label>
          <div className="vault-row"><button className="button" type="button" disabled={busy || !recordTitle.trim()} onClick={createRecord}>Create incident</button><button className="soft-button" type="button" disabled={busy} onClick={() => chooseCreation(null)}>Cancel</button></div>
        </div>}
      </>}
      <label>Message language<select value={language} disabled={busy} onChange={(event) => {
        setLanguage(event.target.value); clearResult();
      }}>{Object.entries(languages).filter(([key]) => key !== "unknown").map(([key, label]) =>
        <option key={key} value={key}>{label}</option>)}</select></label>
      {externalAvailable && caseId && <label>Analysis method<select value={mode} disabled={busy} onChange={(event) => {
        setMode(event.target.value as typeof mode); clearResult();
      }}><option value="local_rules">Local rules</option><option value="openai">External OpenAI</option></select></label>}
      {!externalAvailable && (externalConfigured
        ? <p>External analysis is turned off for your account. <Link to="/app/module/integrations">Manage it in Optional features</Link></p>
        : <p>External analysis is unavailable. Sinhala, Tamil, Romanized and mixed-language rules are experimental.</p>)}
        </div>
      </details>
      <div className="vault-row analysis-actions">
        <button className="button" disabled={busy || !!creating || (Boolean(caseId) && (loadingCases || loadingIncidents)) || !excerpt.trim() || (mode === "openai" && !caseId)}>{mode === "local_rules" ? "Check message" : "Preview external request"}</button>
        <button className="soft-button" type="button" disabled={busy || (!excerpt && !result && !run)} onClick={() => { setExcerpt(""); clearResult(); setError(""); }}>Clear message and results</button>
      </div>
      <p className="analysis-hint">This check can miss harm or misunderstand context. You know your situation best.</p>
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
    {notice && !result && <p role="status">{notice}</p>}
    {result && <section aria-label="Analysis results">
      <h2 ref={resultHeading} tabIndex={-1}>Analysis results</h2>
      {result.findings.length > 0 && <p role="status">Possible signs of harm found. These are suggestions for you to review.</p>}
      {quickResult && <p>Nothing from this check was saved to a case. To keep findings, choose a case and check the message again.</p>}
      <details><summary>About this check</summary><p>{sourceLabel(result.source)} · {result.model_version} · {languages[result.detected_language] ?? "Unknown"} ({result.language_support.replace(/_/g, " ")})</p>
      <p>{new Date(result.analysis_timestamp).toLocaleString()} · Uncertainty: {result.uncertainty_level}</p>
      </details>
      {result.fallback_reason && <p role="status">The optional classifier was unavailable or its output was rejected. Local rules are shown.</p>}
      {!result.findings.length && <p>No pattern matched, or there is insufficient context to draw a conclusion.</p>}
      {result.findings.map((finding) => {
        const decision = decisions[finding.category];
        return <article className="analysis-finding" key={finding.category}>
          <h3>{categories[finding.category]} {finding.source !== "local_rules" && <small>{sourceLabel(finding.source)}</small>}</h3>
          <p>{plainExplanations[finding.category] ?? finding.explanation}</p>
          {finding.quote ? <blockquote data-user-content><mark>{finding.quote}</mark></blockquote> : <p>The excerpt was not stored with the case.</p>}
          {run?.status === "completed" && <div className="analysis-review">
            <label>Review {categories[finding.category]}<select value={decision?.status ?? ""} disabled={busy}
              onChange={(event) => {
                const status = event.target.value as Decision["status"];
                setDecisions((current) => ({ ...current, [finding.category]: status ? { category: finding.category, status } : undefined }));
              }}><option value="">Does this fit?</option><option value="accepted">Yes, this fits</option>
              <option value="edited">Change the category</option><option value="rejected">This does not fit</option></select></label>
            {decision?.status === "edited" && <label>Corrected category<select disabled={busy} value={decision.replacement_category ?? ""}
              onChange={(event) => setDecisions((current) => ({ ...current,
                [finding.category]: { ...decision, replacement_category: event.target.value as Category } }))}>
              <option value="">Select category</option>{Object.entries(categories).filter(([key]) => key !== finding.category)
                .map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>}
          </div>}
        </article>;
      })}
      {run?.status === "completed" && !!result.findings.length && <button className="button" disabled={busy ||
        result.findings.some(({ category }) => !decisions[category] ||
          (decisions[category]?.status === "edited" && !decisions[category]?.replacement_category))}
        onClick={saveReview}>Save review to case</button>}
      {notice && <p role="status">{notice}</p>}
      <details><summary>Limitations and context</summary><p>{result.limitations.join(" ")}</p><p>Context to review: {result.missing_context.join(" ")}</p></details>
      <ContextCheckIn key={run?.run_id ?? result.analysis_timestamp} caseId={caseId} />
      <h3>What you can do next</h3>
      <ul>{result.suggested_next_steps.map((step) => <li key={step}>{step}</li>)}</ul>
      <div className="vault-row"><Link className="soft-button" to="/app/vault" state={{ caseId: run?.case_id ?? caseId, incidentId: run ? run.incident_id ?? "" : incidentId }}>Save evidence privately</Link><Link className="soft-button" to="/app/recovery">Get support</Link><Link className="soft-button" to="/app/module/account-monitor">Privacy checklist</Link></div>

    </section>}
    {run && !result && <p role="status">The check did not finish. You can try again.</p>}
    {!!recent.length && <section aria-label="Recent case analyses"><h2>Recent case analyses</h2>
      <ul>{recent.map((item) => <li key={item.run_id}>
        <button className="soft-button" disabled={busy} onClick={() => void operate(async (signal) => {
          const current = await api<Run>(`${base}/${item.run_id}`, { signal });
          if (!signal.aborted) selectRun(current);
        })}>{item.status === "completed" ? (item.review.status === "reviewed" ? "Reviewed check" : "Check ready to review") : "Incomplete check"} · {new Date(item.created_at).toLocaleString()}</button>
      </li>)}</ul>
    </section>}
  </section>;
}
