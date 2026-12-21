export type Kind = "email" | "phone" | "address" | "identification" | "handle" | "location" | "metadata";
export type Finding = { kind: Kind; start: number; end: number };
export const categories: Record<Kind, string> = {
  email: "Email address", phone: "Phone number", address: "Possible address",
  identification: "Possible ID number", handle: "Account username or link",
  location: "Possible location", metadata: "Hidden photo details",
};

const patterns: [Kind, RegExp][] = [
  ["email", /[\p{L}\d._%+-]+@[a-z\d-]+(?:\.[a-z\d-]+)+/giu],
  ["identification", /\b(?:\d{9}[VX]|(?:NIC|passport|ID(?: number)?)\s*[:#]?\s*[A-Z]?\d{6,12})\b/gi],
  ["location", /(?:[+-]?\d{1,2}\.\d{3,})\s*,\s*(?:[+-]?\d{1,3}\.\d{3,})|(?:\blocation|\blocated in|ස්ථානය|இடம்)\s*[:：]\s*[^\n,;]{2,80}/giu],
  ["address", /\b(?:No\.\s*)?\d{1,6}[A-Za-z]?\s+(?:[\p{L}\d.'-]+[ \t]+){1,6}(?:street|st\.|road|rd\.|avenue|lane|drive|court|mawatha)\b/giu],
  ["handle", /(?:@|(?:instagram\.com|tiktok\.com|facebook\.com|t\.me)\/@?)[A-Za-z0-9_.-]{2,40}/gi],
  ["phone", /(?:\+?\d[ \t().-]*){8,15}/g],
];

export function inspectText(text: string): Finding[] {
  const matches: Finding[] = [];
  for (const [kind, pattern] of patterns) {
    for (const match of text.matchAll(pattern)) {
      const start = match.index ?? 0;
      const end = start + match[0].trimEnd().length;
      if ((kind === "phone" && (/\d/.test(text[start - 1] ?? "") || /\d/.test(text[end] ?? ""))) ||
          matches.some((existing) => start < existing.end && end > existing.start)) continue;
      matches.push({ kind, start, end });
      if (matches.length >= 100) return matches.sort((a, b) => a.start - b.start);
    }
  }
  return matches.sort((a, b) => a.start - b.start);
}

function inspectExif(view: DataView, start: number, end: number, tags: Set<string>) {
  tags.add("The photo may contain hidden details about when, where or how it was taken.");
  if (start + 8 > end) return;
  const order = view.getUint16(start);
  if (order !== 0x4949 && order !== 0x4d4d) return;
  const little = order === 0x4949;
  if (view.getUint16(start + 2, little) !== 42) return;
  const offset = start + view.getUint32(start + 4, little);
  if (offset < start + 8 || offset + 2 > end) return;
  const count = view.getUint16(offset, little);
  for (let i = 0; i < count && offset + 2 + (i + 1) * 12 <= end; i++) {
    const tag = view.getUint16(offset + 2 + i * 12, little);
    if (tag === 0x8825) tags.add("The photo contains saved location information.");
    if ([0x010f, 0x0110, 0x0131].includes(tag)) tags.add("The photo contains information about the device or app used.");
    if ([0x010e, 0x013b, 0x8298].includes(tag)) tags.add("The photo contains descriptions or information about who made it.");
  }
}

export function inspectImage(bytes: ArrayBuffer, mime: "image/png" | "image/jpeg"): string[] {
  const view = new DataView(bytes);
  const magic = (offset: number, token: string) =>
    offset + token.length <= view.byteLength && Array.from(token).every((char, index) => view.getUint8(offset + index) === char.charCodeAt(0));
  const tags = new Set<string>();
  if (mime === "image/png") {
    for (let offset = 8; offset + 12 <= view.byteLength;) {
      const size = view.getUint32(offset);
      const kind = offset + 4;
      const start = offset + 8;
      const end = start + size;
      if (end + 4 > view.byteLength || magic(kind, "IEND")) break;
      if (magic(kind, "eXIf")) inspectExif(view, start, end, tags);
      if (["iTXt", "tEXt", "zTXt"].some((token) => magic(kind, token))) tags.add("The photo contains hidden notes that may include private details.");
      offset = end + 4;
    }
  } else {
    for (let offset = 2; offset + 4 <= view.byteLength;) {
      if (view.getUint8(offset++) !== 0xff) break;
      while (offset < view.byteLength && view.getUint8(offset) === 0xff) offset++;
      if (offset + 3 > view.byteLength) break;
      const marker = view.getUint8(offset++);
      if (marker === 0xda || marker === 0xd9) break;
      const size = view.getUint16(offset);
      const start = offset + 2;
      const end = offset + size;
      if (size < 2 || end > view.byteLength) break;
      if (marker === 0xe1 && size >= 8 && magic(start, "Exif\0\0")) inspectExif(view, start + 6, end, tags);
      else if (marker === 0xe1 || marker === 0xed || marker === 0xfe) tags.add("The photo may contain hidden notes or app details.");
      offset = end;
    }
  }
  return [...tags];
}
