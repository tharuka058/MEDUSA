import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { checkDimensions, download } from "./files";

type Point = { x: number; y: number };
type Region = { left: number; top: number; right: number; bottom: number };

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

  function draw(canvas: HTMLCanvasElement, masks: Region[]) {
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
  }

  useLayoutEffect(() => {
    if (before.current) draw(before.current, []);
    if (after.current) draw(after.current, draft ? [...regions, draft] : regions);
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
    <p>Draw over faces or other sensitive regions, or enter pixel coordinates. Review the blacked-out copy before export.</p>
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
    {!!dimensions.width && <form className="vault-coordinates" onSubmit={addCoordinates}>
      <label>X (px)<input name="x" type="number" min={0} max={dimensions.width - 1} required /></label>
      <label>Y (px)<input name="y" type="number" min={0} max={dimensions.height - 1} required /></label>
      <label>Width (px)<input name="width" type="number" min={1} max={dimensions.width} required /></label>
      <label>Height (px)<input name="height" type="number" min={1} max={dimensions.height} required /></label>
      <button className="soft-button" disabled={exporting}>Add redaction</button>
    </form>}
    {error && <p role="alert">{error}</p>}
    {!dimensions.width && !error && <p role="status">Opening image…</p>}
    <div className="vault-row">
      <button className="soft-button" disabled={!regions.length || exporting} onClick={() => setRegions((items) => items.slice(0, -1))}>Undo redaction</button>
      <button className="button" disabled={!dimensions.width || exporting || !!draft} onClick={() => void exportCopy()}>Export sanitized PNG</button>
    </div>
  </section>;
}
