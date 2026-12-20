import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router";
import { api } from "../auth/session";
import { useOnline } from "../offline/network";
import { QuickExit } from "../vault/PrivacyControls";
import { VAULT_LOCK_EVENT } from "../vault/privacy";

type Guide = { id: string; title: string; path: string; steps: string[] };
type Answer = { answer: string; source: "platform_guide" | "openai"; guides: Guide[]; fallback: boolean };
type Message = { role: "user" | "assistant"; text: string; result?: Answer };
type Payload = { message: string; history: { role: "user" | "assistant"; text: string }[]; page: string; language: "en" | "si" | "ta" };
type Preview = { payload: Payload; preview_token: string; provider: string; model: string };
type Status = { ai_available: boolean; provider: string | null; model: string | null };
const prompts = ["How do I get started?", "How do I check an image?", "How do I save evidence?", "How do I prepare a report?"];
const post = (value: unknown, signal: AbortSignal) => ({ method: "POST", body: JSON.stringify(value), signal });

export function Companion({ language }: { language: "en" | "si" | "ta" }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [mode, setMode] = useState<"guide" | "ai">("guide");
  const [status, setStatus] = useState<Status | null>(null);
  const [pending, setPending] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  const online = useOnline();
  const location = useLocation();

  function clear(close = false) {
    request.current?.abort();
    request.current = null;
    setMessages([]); setDraft(""); setPending(null); setBusy(false); setError(""); setMode("guide");
    if (close) { setOpen(false); dialog.current?.close(); }
    else input.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    dialog.current?.showModal();
    input.current?.focus();
    const controller = new AbortController();
    setStatus(null);
    api<Status>("/companion/status", { signal: controller.signal }).then(setStatus)
      .catch(() => { if (!controller.signal.aborted) setError("Companion availability could not be checked. You can still try the platform guide."); });
    return () => controller.abort();
  }, [open]);

  useEffect(() => {
    const lock = () => clear(true);
    const hide = () => { if (document.hidden) clear(true); };
    window.addEventListener(VAULT_LOCK_EVENT, lock);
    document.addEventListener("visibilitychange", hide);
    return () => {
      request.current?.abort();
      window.removeEventListener(VAULT_LOCK_EVENT, lock);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);

  useEffect(() => { if (!online) clear(true); }, [online]);
  useEffect(() => {
    const container = transcript.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(pending ? ".companion-approval" : ".companion-message:last-of-type");
    if (target && !busy) container.scrollTo({ top: container.scrollTop + target.getBoundingClientRect().top - container.getBoundingClientRect().top });
    else if (busy) container.scrollTo({ top: container.scrollHeight });
  }, [messages, pending, busy]);

  function append(payload: Payload, result: Answer) {
    setMessages((previous) => [...previous, { role: "user", text: payload.message },
      { role: "assistant", text: result.answer, result }].slice(-12) as Message[]);
    setDraft(""); setPending(null);
    input.current?.focus();
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (busy || pending || !draft.trim() || !online) return;
    const controller = new AbortController();
    request.current = controller;
    const payload: Payload = {
      message: draft.trim(), history: messages.slice(-6).map(({ role, text }) => ({ role, text })),
      page: location.pathname, language,
    };
    setBusy(true); setError("");
    try {
      if (mode === "ai") {
        const preview = await api<Preview>("/companion/preview", post(payload, controller.signal));
        if (!controller.signal.aborted) setPending(preview);
      } else {
        const result = await api<Answer>("/companion/chat", post({ ...payload, mode: "guide" }, controller.signal));
        if (!controller.signal.aborted) append(payload, result);
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "The companion could not answer. Try again.");
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }

  async function approve() {
    if (!pending || busy || !online) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setError("");
    try {
      const result = await api<Answer>("/companion/chat", post({
        ...pending.payload, mode: "ai", approved: true, preview_token: pending.preview_token,
      }, controller.signal));
      if (!controller.signal.aborted) append(pending.payload, result);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "AI chat could not answer. Try the platform guide.");
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }

  return <>
    <button ref={launcher} className="companion-launcher" type="button" disabled={!online}
      aria-haspopup="dialog" aria-controls="medusa-companion" onClick={() => setOpen(true)}>
      <span aria-hidden="true">✦</span> <span className="companion-launcher-text">Ask MEDUSA</span>
    </button>
    <dialog ref={dialog} id="medusa-companion" className="companion-dialog" aria-labelledby="companion-title"
      onCancel={(event) => { event.preventDefault(); clear(true); }}
      onClose={() => { setOpen(false); launcher.current?.focus(); }}>
      <header className="companion-header">
        <div><span className="page-eyebrow">Your platform companion</span><h2 id="companion-title">Ask MEDUSA</h2></div>
        <QuickExit />
        <button className="soft-button" type="button" aria-label="Close companion" onClick={() => clear(true)}>Close</button>
      </header>
      <div className="companion-controls">
        <label>Answer mode<select value={mode} disabled={busy} onChange={(event) => {
          setMode(event.target.value as "guide" | "ai"); setPending(null); setError("");
        }}><option value="guide">Platform guide · no external AI</option>
          <option value="ai" disabled={!status?.ai_available}>AI chat · {status?.provider || "not configured"}</option></select></label>
        <button className="soft-button" type="button" onClick={() => clear()}>Clear chat</button>
      </div>
      <details className="companion-privacy"><summary>About this chat and your privacy</summary>
        <p>Ask how to use MEDUSA. This chat cannot read your cases or vault, or perform actions.
        Chat stays in memory and clears when closed, hidden, locked, or signed out. Avoid names, passwords and evidence.</p>
      </details>
      {status && !status.ai_available && <p className="companion-hint">Using the platform guide. AI chat is not configured.</p>}
      {mode === "guide" && language !== "en" && <p className="companion-hint">Platform guide instructions are currently in English.</p>}
      <div ref={transcript} className="companion-transcript" role="log" aria-label="Companion conversation" aria-live="polite" aria-relevant="additions">
        {!messages.length && !pending && <div className="companion-welcome"><h3>What would you like to do?</h3>
          <p>I can walk you through checking an image, saving evidence or preparing a report.</p>
          <div className="companion-prompts">{prompts.map((prompt) => <button key={prompt} className="soft-button" type="button"
            disabled={busy} onClick={() => { setDraft(prompt); input.current?.focus(); }}>{prompt}</button>)}</div>
        </div>}
        {messages.map((message, index) => <article key={index} className={`companion-message companion-${message.role}`}>
          <strong>{message.role === "user" ? "You" : message.result?.source === "openai" ? "MEDUSA · AI answer" : "MEDUSA · Platform guide"}</strong>
          <p className="companion-text" data-user-content>{message.text}</p>
          {message.result?.guides.map((guide) => <section className="companion-guide" key={guide.id}>
            <h3>{guide.title}</h3><ol>{guide.steps.map((step) => <li key={step}>{step}</li>)}</ol>
            <Link className="soft-button" to={guide.path} onClick={() => clear(true)}>Open: {guide.title}</Link>
          </section>)}
        </article>)}
        {pending && <section className="companion-approval" aria-label="External AI preview">
          <h3>Review before sending</h3><p>{pending.provider} · {pending.model}</p>
          <p>The question, up to six recent chat messages, language and page shown below will be sent with MEDUSA's platform instructions. Common identifiers are masked, but this may miss personal details. OpenAI processes the approved text under its API data policies. MEDUSA does not save this chat.</p>
          <pre data-user-content>{JSON.stringify(pending.payload, null, 2)}</pre>
          <div className="vault-row"><button className="button" type="button" disabled={busy} onClick={() => void approve()}>Approve and send to OpenAI</button>
            <button className="soft-button" type="button" disabled={busy} onClick={() => { setPending(null); input.current?.focus(); }}>Cancel preview</button></div>
        </section>}
        {busy && <p role="status">{pending ? "Asking AI…" : mode === "ai" ? "Preparing your text preview…" : "Finding platform instructions…"}</p>}
      </div>
      {error && <p className="companion-error" role="alert">{error}</p>}
      <form className="companion-compose" onSubmit={(event) => void send(event)}>
        <label htmlFor="companion-question">Your question</label>
        <textarea ref={input} id="companion-question" value={draft} maxLength={1000} rows={2}
          placeholder="For example: How do I check whether an image is manipulated?" disabled={busy || !!pending}
          onChange={(event) => setDraft(event.target.value)} />
        <div><small>{draft.length}/1000 · General platform help</small>
          <button className="button" disabled={!draft.trim() || busy || !!pending || !online}>{mode === "ai" ? "Preview AI request" : "Ask guide"}</button></div>
      </form>
    </dialog>
  </>;
}
