import { ApiError, publicResource } from "../auth/session";
import { parsePack, type LibraryLanguage, type LibraryPack, type SavedPack } from "./libraryFormat";

export { parsePack, shortDate } from "./libraryFormat";
export type { LibraryLanguage, LibraryPack, PublicLesson, PublicResource, SavedPack } from "./libraryFormat";

/** Public reference packs live in this Cache Storage bucket on the device only. */
export const packCache = "medusa-public-library-v2";
const legacyCache = "medusa-public-reference-v1";
/** Same-origin keys. The service worker answers them from the saved copy and never from the network. */
export const packUrl = (language: LibraryLanguage) => `/public-library/${language}.json`;
export const libraryLanguages: LibraryLanguage[] = ["en", "si", "ta"];

const supported = () => typeof window !== "undefined" && "caches" in window;

async function dropLegacy() {
  if (supported()) await caches.delete(legacyCache).catch(() => false);
}

export async function downloadPack(language: LibraryLanguage, signal?: AbortSignal) {
  return parsePack(await publicResource(`/public-library?language=${language}`, signal), language, new Date().toISOString());
}

/**
 * Downloads every language first and only then replaces the saved copies, so a failed refresh
 * never leaves a mix of old and new packs. Returns the languages whose text changed.
 */
export async function saveLibrary(signal?: AbortSignal) {
  if (!supported()) throw new Error("This browser cannot keep an offline copy.");
  const before = await savedPacks();
  const packs = await Promise.all(libraryLanguages.map((language) => downloadPack(language, signal)));
  signal?.throwIfAborted();
  const cache = await caches.open(packCache);
  await Promise.all(packs.map((pack) => cache.put(packUrl(pack.language), new Response(JSON.stringify(pack), {
    headers: { "Content-Type": "application/json" },
  }))));
  await dropLegacy();
  return packs.filter((pack) => before[pack.language]?.version !== pack.version).map((pack) => pack.language);
}

/** Reads the saved copy, through the service worker when it controls the page. */
export async function readPack(language: LibraryLanguage): Promise<LibraryPack | null> {
  if (!supported()) return null;
  let response: Response | undefined;
  if (navigator.serviceWorker?.controller) {
    try {
      const served = await fetch(packUrl(language), { cache: "no-store" });
      if (served.ok && served.headers.get("content-type")?.startsWith("application/json")) response = served;
    } catch { /* fall back to Cache Storage below */ }
  }
  response ??= await (await caches.open(packCache)).match(packUrl(language));
  if (!response) return null;
  try { return parsePack(await response.json(), language); } catch { return null; }
}

export async function savedPacks(): Promise<Partial<Record<LibraryLanguage, SavedPack>>> {
  if (!supported()) return {};
  await dropLegacy();
  const saved: Partial<Record<LibraryLanguage, SavedPack>> = {};
  for (const language of libraryLanguages) {
    const pack = await readPack(language);
    if (pack) saved[language] = { saved_at: pack.saved_at, content_updated: pack.content_updated, version: pack.version };
  }
  return saved;
}

export async function removePack(language?: LibraryLanguage) {
  if (!supported()) return;
  await dropLegacy();
  if (!language) {
    await caches.delete(packCache);
    return;
  }
  await (await caches.open(packCache)).delete(packUrl(language));
}

/** Only an offline device or an unavailable server falls back to the saved copy. A refused request stays an error. */
export function unreachable(failure: unknown) {
  return !(failure instanceof ApiError) || failure.status >= 500;
}
