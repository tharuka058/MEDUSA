// On-device text recognition for SafeShare suggestions.
// tesseract.js is loaded only when the user asks for suggestions. Its worker, WebAssembly core and
// language data are served by MEDUSA itself (copied into /ocr at build time), so no third party is
// contacted and the image is only passed to a Web Worker in this browser.
import type { OcrLine } from "./redactionSuggestions";

export type OcrLanguage = "eng" | "sin" | "tam";
export const ocrLanguages: { code: OcrLanguage; label: string }[] = [
  { code: "eng", label: "English" }, { code: "sin", label: "Sinhala" }, { code: "tam", label: "Tamil" },
];

const MAX_SIDE = 3000;
const MIN_SIDE = 1200;

/** Scale small screenshots up and very large photos down before recognition. */
export function ocrScale(width: number, height: number) {
  const longest = Math.max(width, height);
  if (longest < MIN_SIDE) return Math.min(2, MIN_SIDE / longest);
  if (longest > MAX_SIDE) return MAX_SIDE / longest;
  return 1;
}

export async function recognizeLines(
  image: ImageBitmap, languages: OcrLanguage[], signal: AbortSignal, onProgress: (fraction: number) => void,
): Promise<OcrLine[]> {
  signal.throwIfAborted();
  const { createWorker } = await import("tesseract.js");
  signal.throwIfAborted();
  const scale = ocrScale(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Canvas unavailable");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  const worker = await createWorker(languages, 1, {
    workerPath: "/ocr/worker.min.js",
    corePath: "/ocr/core",
    langPath: "/ocr/lang",
    workerBlobURL: false,
    gzip: true,
    // Do not keep language data in IndexedDB: no lasting trace that OCR was used.
    cacheMethod: "none",
    logger: (message) => { if (message.status === "recognizing text") onProgress(message.progress); },
  });
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    worker.terminate().catch(() => undefined);
  };
  signal.addEventListener("abort", stop, { once: true });
  try {
    signal.throwIfAborted();
    const result = await worker.recognize(canvas, {}, { blocks: true, text: false });
    signal.throwIfAborted();
    const lines: OcrLine[] = [];
    for (const block of result.data.blocks ?? []) {
      for (const paragraph of block.paragraphs) {
        for (const line of paragraph.lines) {
          lines.push({
            words: line.words.filter((word) => word.text.trim()).map((word) => ({
              text: word.text,
              confidence: word.confidence,
              box: {
                left: word.bbox.x0 / scale, top: word.bbox.y0 / scale,
                right: word.bbox.x1 / scale, bottom: word.bbox.y1 / scale,
              },
            })),
          });
        }
      }
    }
    return lines;
  } finally {
    signal.removeEventListener("abort", stop);
    stop();
    canvas.width = 0;
    canvas.height = 0;
  }
}
