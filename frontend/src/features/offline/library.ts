export type LibraryLanguage = "en" | "si" | "ta";

/** Public reference packs live in this Cache Storage bucket on the device only. */
export const packCache = "medusa-public-reference-v1";
export const packUrl = (language: LibraryLanguage) => `/public-reference/${language}.json`;
export const libraryLanguages: LibraryLanguage[] = ["en", "si", "ta"];

export async function savedPacks(): Promise<Partial<Record<LibraryLanguage, string>>> {
  if (!("caches" in window)) return {};
  const cache = await caches.open(packCache);
  const saved: Partial<Record<LibraryLanguage, string>> = {};
  for (const language of libraryLanguages) {
    const response = await cache.match(packUrl(language));
    if (!response) continue;
    try {
      const { downloaded } = await response.json() as { downloaded?: unknown };
      saved[language] = typeof downloaded === "string" ? downloaded : "";
    } catch {
      saved[language] = "";
    }
  }
  return saved;
}

export async function removePack(language?: LibraryLanguage) {
  if (!("caches" in window)) return;
  if (!language) {
    await caches.delete(packCache);
    return;
  }
  await (await caches.open(packCache)).delete(packUrl(language));
}
