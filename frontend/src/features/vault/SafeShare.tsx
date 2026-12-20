import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { checkDimensions, download } from "./files";
import { ConfirmDialog } from "../shared/ConfirmDialog";
import { ocrLanguages, recognizeLines, type OcrLanguage } from "./ocr";
import { pad, suggestRedactions, type Suggestion, type SuggestionKind } from "./redactionSuggestions";

type Point = { x: number; y: number };
type Region = { left: number; top: number; right: number; bottom: number };

const kindLabels: Record<SuggestionKind, string> = {
  phone: "Phone number", email: "Email address", handle: "Social media handle", link: "Profile link", name: "Name",
};

function defaultOcrLanguages(): OcrLanguage[] {
  const interfaceLanguage = localStorage.getItem("medusa-language");
  return interfaceLanguage === "si" ? ["eng", "sin"] : interfaceLanguage === "ta" ? ["eng", "tam"] : ["eng"];
}

function SuggestionPanel({ image, dimensions, signal, disabled, suggestions, setSuggestions, focus, setFocus, onApply }: {
  image: () => ImageBitmap | null;
  dimensions: { width: number; height: number };
  signal: AbortSignal;
  disabled: boolean;
  suggestions: Suggestion[];
  setSuggestions: (next: Suggestion[]) => void;
  focus: string;
  setFocus: (id: string) => void;
  onApply: (regions: Region[]) => void;
}) {
  const [languages, setLanguages] = useState<OcrLanguage[]>(defaultOcrLanguages);
  const [names, setNames] = useState("");
  const [state, setState] = useState<"idle" | "running" | "done" | "error">("idle");
  const [progress, setProgress] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const running = useRef<AbortController | null>(null);

  useEffect(() => () => running.current?.abort(), []);

  async function find() {
    const bitmap = image();
    if (!bitmap || !languages.length) return;
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    const both = AbortSignal.any([signal, controller.signal]);
    setState("running");
    setProgress(0);
    setSelected(new Set());
    setSuggestions([]);
    try {
      const lines = await recognizeLines(bitmap, languages, both, setProgress);
      const found = suggestRedactions(lines, names.split(",").map((name) => name.trim()).filter(Boolean));
      if (both.aborted) return;
      setSuggestions(found.map((item, index) => ({
        ...item, id: `s${index}`, box: pad(item.box, dimensions.width, dimensions.height),
      })));
      setState("done");
    } catch {
      if (!both.aborted) setState("error");
    } finally {
      if (running.current === controller) running.current = null;
    }
  }

  function toggle(id: string, on: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(id); else next.delete(id);
      return next;
    });
  }

  function apply() {
    const chosen = suggestions.filter((item) => selected.has(item.id));
    if (!chosen.length) return;
    onApply(chosen.map((item) => item.box));
    setSuggestions(suggestions.filter((item) => !selected.has(item.id)));
    setSelected(new Set());
  }

  return <section className="safeshare-suggest" aria-labelledby="safeshare-suggest-title">
    <h3 id="safeshare-suggest-title">Suggested redactions</h3>
    <p>MEDUSA can look for phone numbers, email addresses, handles, profile links and names in this image. Text recognition runs in this browser and the image is not uploaded. The first use downloads recognition files from MEDUSA.</p>
    <fieldset className="safeshare-languages" disabled={state === "running"}>
      <legend>Text in the image</legend>
      {ocrLanguages.map((language) => <label key={language.code}><input type="checkbox" checked={languages.includes(language.code)}
        onChange={(event) => setLanguages((current) => event.target.checked
          ? [...current, language.code] : current.filter((code) => code !== language.code))} />{language.label}</label>)}
    </fieldset>
    <label>Names to look for (optional)<input value={names} onChange={(event) => setNames(event.target.value)} maxLength={300}
      disabled={state === "running"} autoComplete="off" spellCheck={false} /></label>
    <p className="safeshare-hint">Separate names with commas. They are used only on this device and are not saved.</p>
    <button className="soft-button" disabled={disabled || state === "running" || !languages.length || !dimensions.width}
      onClick={() => void find()}>{state === "running" ? "Reading text…" : "Find suggestions"}</button>
    {state === "running" && <p role="status"><span>Reading text on this device…</span> <span>{Math.round(progress * 100)}%</span></p>}
    {state === "error" && <p role="alert">Text recognition could not run. Check your connection for the first use, or redact manually.</p>}
    {state === "done" && !suggestions.length && <p role="status">No suggestions found. Check the image and redact manually where needed.</p>}
    {!!suggestions.length && <>
      <p role="status"><span>Suggestions found:</span> <strong>{suggestions.length}</strong>. <span>Nothing is redacted until you select suggestions and apply them.</span></p>
      <ul className="safeshare-suggestions">
        {suggestions.map((item) => <li key={item.id} className={focus === item.id ? "is-focused" : ""}
          onMouseEnter={() => setFocus(item.id)} onMouseLeave={() => setFocus("")}>
          <label onFocus={() => setFocus(item.id)} onBlur={() => setFocus("")}>
            <input type="checkbox" checked={selected.has(item.id)} onChange={(event) => toggle(item.id, event.target.checked)} />
            <span className="safeshare-kind">{kindLabels[item.kind]}</span>
            <span className="safeshare-found" data-user-content>{item.text}</span>
            <span className={`safeshare-strength ${item.strength}`}>{item.strength === "likely" ? "Likely" : "Possible"}</span>
          </label>
        </li>)}
      </ul>
      <div className="vault-row">
        <button className="button" disabled={!selected.size || disabled} onClick={apply}>
<span>Apply selected</span>{!!selected.size && <span> ({selected.size})</span>}</button>
        <button className="soft-button" onClick={() => { setSuggestions([]); setSelected(new Set()); setState("idle"); }}>Dismiss suggestions</button>
      </div>
    </>}
    <p className="safeshare-hint">Suggestions can miss text or mark the wrong area. Always check the sanitized preview and add manual redactions where needed.</p>
  </section>;
}

export async function stripPngMetadata(blob: Blob) {
  const bytes = await blob.arrayBuffer();
  const view = new DataView(bytes);
  const chunks: BlobPart[] = [bytes.slice(0, 8)];
  for (let offset = 8; offset + 12 <= bytes.byteLength;) {
    const end = offset + view.getUint32(offset) + 12;
    if (end > bytes.byteLength) break;
    const type = view.getUint32(offset + 4);
    if ([0x49484452, 0x504c5445, 0x49444154, 0x49454e44].includes(type)) chunks.push(bytes.slice(offset, end));
    if (type === 0x49454e44) return new Blob(chunks, { type: "image/png" });
    offset = end;
  }
  throw new Error("The sanitized image could not be encoded.");
}

export function SafeShare({ original, signal, onClose }: { original: Blob; signal: AbortSignal; onClose: () => void }) {
  const before = useRef<HTMLCanvasElement>(null);
  const after = useRef<HTMLCanvasElement>(null);
  const bitmap = useRef<ImageBitmap | null>(null);
  const start = useRef<Point | null>(null);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [regions, setRegions] = useState<Region[]>([]);
  const [draft, setDraft] = useState<Region | null>(null);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [confirmUnmasked, setConfirmUnmasked] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [focus, setFocus] = useState("");

  useEffect(() => {
    let active = true;
    createImageBitmap(original).then((decoded) => {
      if (!active || signal.aborted) { decoded.close(); return; }
      try {
        checkDimensions(decoded.width, decoded.height);
      } catch (failure) {
        decoded.close();
        throw failure;
      }
      bitmap.current = decoded;
      setDimensions({ width: decoded.width, height: decoded.height });
    }).catch(() => { if (active && !signal.aborted) setError("Unable to decode this image."); });
    return () => { active = false; bitmap.current?.close(); bitmap.current = null; };
  }, [original, signal]);

  useLayoutEffect(() => {
    const canvases = [before.current, after.current];
    function clear() {
      for (const canvas of canvases) if (canvas) { canvas.width = 0; canvas.height = 0; }
    }
    signal.addEventListener("abort", clear, { once: true });
    return () => { signal.removeEventListener("abort", clear); clear(); };
  }, [signal]);

  // Outlines show pending suggestions on screen only; export redraws the canvas with masks alone.
  function draw(canvas: HTMLCanvasElement, masks: Region[], outlines: { box: Region; active: boolean }[] = []) {
    if (!bitmap.current || signal.aborted) return;
    canvas.width = dimensions.width;
    canvas.height = dimensions.height;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) return;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap.current, 0, 0);
    context.fillStyle = "#000";
    for (const mask of masks) {
      const left = Math.floor(mask.left);
      const top = Math.floor(mask.top);
      context.fillRect(left, top, Math.ceil(mask.right) - left, Math.ceil(mask.bottom) - top);
    }
    const line = Math.max(2, Math.round(Math.max(canvas.width, canvas.height) / 300));
    for (const { box, active } of outlines) {
      context.lineWidth = active ? line * 2 : line;
      context.strokeStyle = active ? "#86133F" : "#C2185B";
      context.setLineDash(active ? [] : [line * 3, line * 2]);
      context.strokeRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
    }
    context.setLineDash([]);
  }

  useLayoutEffect(() => {
    if (before.current) draw(before.current, []);
    if (after.current) draw(after.current, draft ? [...regions, draft] : regions,
      suggestions.map((item) => ({ box: item.box, active: item.id === focus })));
  });

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(dimensions.width, Math.max(0, ((event.clientX - rect.left) / rect.width) * dimensions.width)),
      y: Math.min(dimensions.height, Math.max(0, ((event.clientY - rect.top) / rect.height) * dimensions.height)),
    };
  }

  function rectangle(origin: Point, end: Point) {
    return { left: Math.min(origin.x, end.x), right: Math.max(origin.x, end.x),
      top: Math.min(origin.y, end.y), bottom: Math.max(origin.y, end.y) };
  }

  function addCoordinates(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const left = Number(data.get("x"));
    const top = Number(data.get("y"));
    const right = Math.min(dimensions.width, left + Number(data.get("width")));
    const bottom = Math.min(dimensions.height, top + Number(data.get("height")));
    if (right > left && bottom > top) setRegions((current) => [...current, { left, top, right, bottom }]);
  }

  async function exportCopy() {
    if (!after.current || !bitmap.current || signal.aborted || draft) return;
    const canvas = after.current;
    setExporting(true);
    setError("");
    try {
      draw(canvas, regions);
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
        (image) => image ? resolve(image) : reject(new Error("Image export failed.")), "image/png",
      ));
      const sanitized = await stripPngMetadata(blob);
      signal.throwIfAborted();
      download(sanitized, "safeshare.png");
    } catch {
      if (!signal.aborted) setError("Unable to export the sanitized copy.");
    } finally {
      if (!signal.aborted) setExporting(false);
    }
  }

  return <section className="panel phase-panel safeshare" aria-label="SafeShare">
    <div className="vault-row"><h2>SafeShare</h2><button className="soft-button" onClick={onClose}>Close SafeShare</button></div>
    <p>Draw over names, faces or private details on the sanitized preview. The original stays unchanged. Review the copy before exporting.</p>
    {!!suggestions.length && <p className="safeshare-hint">Dashed outlines are suggestions. They are not part of the export until you apply them.</p>}
    <div className="safeshare-previews">
      <figure><figcaption>Original preview</figcaption><canvas ref={before} aria-label="Original image preview" /></figure>
      <figure><figcaption>Sanitized preview</figcaption><canvas ref={after} aria-label="Redaction canvas"
        onPointerDown={(event) => {
          if (!dimensions.width || !event.isPrimary || event.button !== 0 || exporting) return;
          start.current = point(event);
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => { if (start.current && event.isPrimary) setDraft(rectangle(start.current, point(event))); }}
        onPointerUp={(event) => {
          if (!start.current || !event.isPrimary) return;
          const rect = rectangle(start.current, point(event));
          if (rect.right - rect.left >= 1 && rect.bottom - rect.top >= 1) setRegions((items) => [...items, rect]);
          start.current = null;
          setDraft(null);
        }}
        onPointerCancel={() => { start.current = null; setDraft(null); }}
        onLostPointerCapture={() => { start.current = null; setDraft(null); }} /></figure>
    </div>
    {!!dimensions.width && <details><summary>Precise redaction (optional)</summary><form className="vault-coordinates" onSubmit={addCoordinates}>
      <label>X (px)<input name="x" type="number" min={0} max={dimensions.width - 1} required /></label>
      <label>Y (px)<input name="y" type="number" min={0} max={dimensions.height - 1} required /></label>
      <label>Width (px)<input name="width" type="number" min={1} max={dimensions.width} required /></label>
      <label>Height (px)<input name="height" type="number" min={1} max={dimensions.height} required /></label>
      <button className="soft-button" disabled={exporting}>Add redaction</button>
    </form></details>}
    {!!dimensions.width && <SuggestionPanel image={() => bitmap.current} dimensions={dimensions} signal={signal}
      disabled={exporting} suggestions={suggestions} setSuggestions={setSuggestions} focus={focus} setFocus={setFocus}
      onApply={(boxes) => setRegions((items) => [...items, ...boxes])} />}
    {error && <p role="alert">{error}</p>}
    {!dimensions.width && !error && <p role="status">Opening image…</p>}
    {dimensions.width > 0 && <p role="status">{regions.length ? <><span>Covered areas:</span> {regions.length}</> : "No areas are covered yet. Visible information remains in the image."}</p>}
    <p>Export creates a PNG copy with embedded metadata removed. Review the image yourself before sharing it.</p>
    <div className="vault-row">
      <button className="soft-button" disabled={!regions.length || exporting} onClick={() => setRegions((items) => items.slice(0, -1))}>Undo redaction</button>
      <button className="button" disabled={!dimensions.width || exporting || !!draft} onClick={() => { if (regions.length === 0) setConfirmUnmasked(true); else void exportCopy(); }}>Export sanitized PNG</button>
    </div>
    {confirmUnmasked && <ConfirmDialog title="Export without covering anything?" description="Embedded image metadata will be removed, but names, faces and other visible details will remain in the image." confirmLabel="Export copy" danger={false} onCancel={() => setConfirmUnmasked(false)} onConfirm={() => { setConfirmUnmasked(false); void exportCopy(); }} />}
  </section>;
}
