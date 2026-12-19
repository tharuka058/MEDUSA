import { useEffect, useState, type FormEvent } from "react";
import { api } from "../auth/session";
import { readPack, unreachable, type LibraryPack } from "../offline/library";
import { ReviewNotice, SavedCopyNotice } from "../offline/LibraryPanel";

type Language = "en" | "si" | "ta";
type Lesson = { slug: string; title: string; objective: string; content: string; scenario: string;
  questions: { prompt: string; options: string[] }[] };
type Progress = { completed: boolean; best_score: number; version: string };
type Grade = { score: number; progress: Progress; results: { correct: boolean; explanation: string }[] };

export function Academy({ initialLanguage = "en" }: { initialLanguage?: Language }) {
  const [language, setLanguage] = useState<Language>(initialLanguage);
  const [items, setItems] = useState<Lesson[] | null>(null);
  const [progress, setProgress] = useState<Record<string, Progress>>({});
  const [version, setVersion] = useState("");
  const [selected, setSelected] = useState("");
  const [grade, setGrade] = useState<Grade | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<LibraryPack | null>(null);
  useEffect(() => {
    const request = new AbortController();
    setSaved(null);
    Promise.all([api<{ version: string; items: Lesson[] }>(`/academy/lessons?language=${language}`, { signal: request.signal }),
      api<{ items: Record<string, Progress> }>("/academy/progress", { signal: request.signal })])
      .then(([lessons, attempts]) => {
        if (!request.signal.aborted) { setItems(lessons.items); setVersion(lessons.version); setProgress(attempts.items); }
      }).catch(async (failure) => {
        if (request.signal.aborted) return;
        const pack = unreachable(failure) ? await readPack(language).catch(() => null) : null;
        if (request.signal.aborted) return;
        if (pack) { setSaved(pack); setItems(pack.lessons); setVersion(""); }
        else setError("The lessons could not be loaded.");
      });
    return () => request.abort();
  }, [language]);
  const lesson = items?.find((item) => item.slug === selected);
  const complete = Object.values(progress).filter((row) => row.completed && row.version === version).length;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!lesson) return;
    const fields = new FormData(event.currentTarget);
    const answers = lesson.questions.map((_question, index) => Number(fields.get(`answer-${index}`)));
    setBusy(true); setGrade(null); setError("");
    try {
      const result = await api<Grade>(`/academy/lessons/${lesson.slug}/quiz?language=${language}`, {
        method: "POST", body: JSON.stringify({ answers }),
      });
      setGrade(result); setProgress((previous) => ({ ...previous, [lesson.slug]: result.progress }));
    } catch { setError("Your answers could not be checked. Try again."); }
    finally { setBusy(false); }
  }
  return <div className="page reporting-workspace"><h1>Cyber Safety Academy</h1>
    <p>Practice at your own pace with fictional situations. Complete a lesson by answering both questions correctly.</p>
    <label>Lesson language<select value={language} disabled={busy} onChange={(event) => {
      setItems(null); setGrade(null); setError(""); setSaved(null); setLanguage(event.target.value as Language);
    }}><option value="en">English</option><option value="si">සිංහල</option><option value="ta">தமிழ்</option></select></label>
    <ReviewNotice language={language} />
    {saved && <SavedCopyNotice pack={saved} />}
    {saved && <p>Answers can be checked and progress saved when you are back online.</p>}
    {items && !saved && <p role="status">{complete} of {items.length} lessons completed{complete === items.length ? " · Academy completion badge earned" : ""}</p>}
    {!items && !error && <p role="status">Loading lessons…</p>}
    {error && <p role="alert">{error}</p>}
    <div className="recovery-grid">{items?.map((item) => <button className="soft-button" lang={language} key={item.slug}
      disabled={busy} aria-pressed={selected === item.slug} onClick={() => { setSelected(item.slug); setGrade(null); }}>
      {item.title}{progress[item.slug]?.completed && progress[item.slug].version === version && " ✓"}
    </button>)}</div>
    {lesson && <section lang={language} className="panel phase-panel">
      <h2>{lesson.title}</h2><p><strong>{lesson.objective}</strong></p>
      <p>{lesson.content}</p><p>{lesson.scenario}</p>
      <form className="phase-form" key={`${language}-${lesson.slug}`} onSubmit={submit}>
        {lesson.questions.map((question, index) => <fieldset key={question.prompt} disabled={busy}>
          <legend>{question.prompt}</legend>
          {question.options.map((option, optionIndex) => <label className="report-check" key={option}>
            <input type="radio" name={`answer-${index}`} value={optionIndex} required onChange={() => setGrade(null)} />{option}
          </label>)}
          {grade && <p>{grade.results[index].correct ? "✓" : "↻"} {grade.results[index].explanation}</p>}
        </fieldset>)}
        <button className="button" disabled={busy || !!saved}>{busy ? "Checking…" : "Check answers"}</button>
        {grade && <p role="status">{grade.score} of {lesson.questions.length} correct.</p>}
      </form>
    </section>}
  </div>;
}
