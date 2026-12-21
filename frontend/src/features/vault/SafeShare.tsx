import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { checkDimensions, download } from "./files";
import { ConfirmDialog } from "../shared/ConfirmDialog";
import { ocrLanguages, recognizeLines, type OcrLanguage } from "./ocr";
import { pad, suggestRedactions, type Suggestion, type SuggestionKind } from "./redactionSuggestions";

type Point = { x: number; y: number };
type Region = { left: number; top: number; right: number; bottom: number };

const kindLabels: Record<SuggestionKind, string> = {
  phone: "Phone number", email: "Email address", handle: "Account username", link: "Profile link", name: "Name",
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
    <h3 id="safeshare-suggest-title">Find private details</h3>
    <p>MEDUSA can help find phone numbers, emails, account names and names written in your photo. The photo stays on your device. The first check may need an internet connection.</p>
    <fieldset className="safeshare-languages" disabled={state === "running"}>
      <legend>Languages in the photo</legend>
      {ocrLanguages.map((language) => <label key={language.code}><input type="checkbox" checked={languages.includes(language.code)}
        onChange={(event) => setLanguages((current) => event.target.checked
          ? [...current, language.code] : current.filter((code) => code !== language.code))} />{language.label}</label>)}
    </fieldset>
    <label>Names to look for (optional)<input value={names} onChange={(event) => setNames(event.target.value)} maxLength={300}
      disabled={state === "running"} autoComplete="off" spellCheck={false} /></label>
    <p className="safeshare-hint">Separate names with commas. They are used only on this device and are not saved.</p>
    <button className="soft-button" disabled={disabled || state === "running" || !languages.length || !dimensions.width}
      onClick={() => void find()}>{state === "running" ? "Reading text…" : "Find private details"}</button>
    {state === "running" && <p role="status"><span>Looking for private details…</span> <span>{Math.round(progress * 100)}%</span></p>}
    {state === "error" && <p role="alert">We couldn't check the words in this photo. Try again when you are connected, or cover private details yourself.</p>}
    {state === "done" && !suggestions.length && <p role="status">We found no obvious private details. Look at the photo yourself and cover anything you want to keep private.</p>}
    {!!suggestions.length && <>
      <p role="status"><span>Suggestions found:</span> <strong>{suggestions.length}</strong>. <span>Choose the details you want to cover.</span></p>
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
<span>Cover selected details</span>{!!selected.size && <span> ({selected.size})</span>}</button>
        <button className="soft-button" onClick={() => { setSuggestions([]); setSelected(new Set()); setState("idle"); }}>Clear suggestions</button>
      </div>
    </>}
    <p className="safeshare-hint">MEDUSA may miss something. Look at your copy and cover anything else you want hidden.</p>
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
  const [cover, setCover] = useState<Region | null>(null);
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
    }).catch(() => { if (active && !signal.aborted) setError("We couldn't open this photo."); });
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
    const pending = cover ?? draft;
    if (after.current) draw(after.current, pending ? [...regions, pending] : regions,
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

  function placeCover() {
    const width = Math.max(1, Math.round(dimensions.width / 3));
    const height = Math.max(1, Math.round(dimensions.height / 3));
    const left = Math.floor((dimensions.width - width) / 2);
    const top = Math.floor((dimensions.height - height) / 2);
    setCover({ left, top, right: left + width, bottom: top + height });
  }

  const horizontalStep = Math.max(1, Math.round(dimensions.width / 10));
  const verticalStep = Math.max(1, Math.round(dimensions.height / 10));

  function moveCover(x: number, y: number) {
    setCover((current) => {
      if (!current) return null;
      const width = current.right - current.left;
      const height = current.bottom - current.top;
      const left = Math.max(0, Math.min(dimensions.width - width, current.left + x));
      const top = Math.max(0, Math.min(dimensions.height - height, current.top + y));
      return { left, top, right: left + width, bottom: top + height };
    });
  }

  function resizeCover(x: number, y: number) {
    setCover((current) => {
      if (!current) return null;
      const width = Math.max(1, Math.min(dimensions.width, current.right - current.left + x));
      const height = Math.max(1, Math.min(dimensions.height, current.bottom - current.top + y));
      const left = Math.max(0, Math.min(dimensions.width - width, Math.floor((current.left + current.right - width) / 2)));
      const top = Math.max(0, Math.min(dimensions.height - height, Math.floor((current.top + current.bottom - height) / 2)));
      return { left, top, right: left + width, bottom: top + height };
    });
  }

  async function exportCopy() {
    if (!after.current || !bitmap.current || signal.aborted || draft || cover) return;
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
      if (!signal.aborted) setError("We couldn't download the photo copy. Please try again.");
    } finally {
      if (!signal.aborted) setExporting(false);
    }
  }

  return <section className="panel phase-panel safeshare" aria-label="SafeShare">
    <div className="vault-row"><h2>Cover private details</h2><button className="soft-button" onClick={onClose}>Close photo editor</button></div>
    <p>On the picture labelled Your copy, drag across anything you want to hide, such as a face or name. You can also place a cover using buttons.</p>
    {!!suggestions.length && <p className="safeshare-hint">The outlines show suggested areas. Select the details you want to cover.</p>}
    <div className="safeshare-previews">
      <figure><figcaption>Original photo</figcaption><canvas ref={before} aria-label="Original image preview" /></figure>
      <figure><figcaption>Your copy</figcaption><canvas ref={after} className="safeshare-editable" aria-label="Photo copy to cover details"
        onPointerDown={(event) => {
          if (!dimensions.width || !event.isPrimary || event.button !== 0 || exporting || cover) return;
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
    {!!dimensions.width && <div className="safeshare-cover-controls">
      {!cover ? <button className="soft-button" disabled={exporting || !!draft} onClick={placeCover}>Place a cover instead</button> : <>
        <p>Move the black cover to the part you want to hide. Make it wider or taller if needed. Then keep it or cancel.</p>
        <div className="safeshare-cover-buttons" role="group" aria-label="Move cover">
          <button className="soft-button" onClick={() => moveCover(-horizontalStep, 0)}>Move left</button>
          <button className="soft-button" onClick={() => moveCover(horizontalStep, 0)}>Move right</button>
          <button className="soft-button" onClick={() => moveCover(0, -verticalStep)}>Move up</button>
          <button className="soft-button" onClick={() => moveCover(0, verticalStep)}>Move down</button>
        </div>
        <div className="safeshare-cover-buttons" role="group" aria-label="Resize cover">
          <button className="soft-button" onClick={() => resizeCover(-horizontalStep, 0)}>Narrower</button>
          <button className="soft-button" onClick={() => resizeCover(horizontalStep, 0)}>Wider</button>
          <button className="soft-button" onClick={() => resizeCover(0, -verticalStep)}>Shorter</button>
          <button className="soft-button" onClick={() => resizeCover(0, verticalStep)}>Taller</button>
        </div>
        <div className="vault-row">
          <button className="button" onClick={() => { setRegions((items) => [...items, cover]); setCover(null); }}>Keep this cover</button>
          <button className="soft-button" onClick={() => setCover(null)}>Cancel cover</button>
        </div>
      </>}
    </div>}
    {!!dimensions.width && <details><summary>Help me find private details (optional)</summary><SuggestionPanel image={() => bitmap.current} dimensions={dimensions} signal={signal}
      disabled={exporting || !!cover} suggestions={suggestions} setSuggestions={setSuggestions} focus={focus} setFocus={setFocus}
      onApply={(boxes) => setRegions((items) => [...items, ...boxes])} /></details>}
    {error && <p role="alert">{error}</p>}
    {!dimensions.width && !error && <p role="status">Opening image…</p>}
    {dimensions.width > 0 && <p role="status">{regions.length ? <><span>Covered areas:</span> {regions.length}</> : "No areas are covered yet. Visible information remains in the image."}</p>}
    <p>Your downloaded copy leaves out hidden information from the original photo. Check the visible details before sharing.</p>
    <div className="vault-row">
      <button className="soft-button" disabled={!regions.length || exporting || !!cover} onClick={() => setRegions((items) => items.slice(0, -1))}>Undo last cover</button>
      <button className="button" disabled={!dimensions.width || exporting || !!draft || !!cover} onClick={() => { if (regions.length === 0) setConfirmUnmasked(true); else void exportCopy(); }}>Download photo copy</button>
    </div>
    {confirmUnmasked && <ConfirmDialog title="Download without covering anything?" description="The copy leaves out hidden information. Any names, faces and other visible details will still appear." confirmLabel="Download copy" danger={false} onCancel={() => setConfirmUnmasked(false)} onConfirm={() => { setConfirmUnmasked(false); void exportCopy(); }} />}
  </section>;
}
