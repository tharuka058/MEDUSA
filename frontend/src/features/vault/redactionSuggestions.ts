// Finds likely identifiers in OCR output. Pure functions only: no DOM, network or storage access.

export type Box = { left: number; top: number; right: number; bottom: number };
export type OcrWord = { text: string; box: Box; confidence: number };
export type OcrLine = { words: OcrWord[] };
export type SuggestionKind = "phone" | "email" | "handle" | "link" | "name";
export type Suggestion = {
  id: string;
  kind: SuggestionKind;
  text: string;
  box: Box;
  strength: "likely" | "possible";
};

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const HANDLE = /(?<![\w.@])@[A-Za-z0-9_](?:[A-Za-z0-9_.]{0,28}[A-Za-z0-9_])?/g;
const PROFILE_LINK = /(?:https?:\/\/)?(?:www\.|m\.)?(?:facebook\.com|fb\.com|fb\.me|instagram\.com|tiktok\.com|twitter\.com|x\.com|t\.me|wa\.me|youtube\.com|linkedin\.com\/in|snapchat\.com\/add|threads\.net)\/[^\s,;]+/gi;
const PHONE = /(?<![\w+])\+?\(?\d[\d\s().\-–]{6,22}\d(?!\w)/g;
// Labels that usually precede a name, in English, Sinhala and Tamil.
const NAME_CUES = new Set(["name", "from", "to", "sender", "dear", "hi", "hello", "contact", "නම", "සිට", "වෙත", "பெயர்", "அனுப்புநர்", "இருந்து"]);
const NOT_NAMES = new Set([
  "I", "A", "The", "This", "That", "These", "Those", "It", "You", "We", "They", "He", "She", "My", "Your", "Our",
  "Me", "Us", "Him", "Her", "Them", "If", "And", "But", "Or", "So", "Not", "No", "Yes", "Ok", "Okay", "Hi", "Hello",
  "Dear", "From", "To", "Name", "Sender", "Contact", "Call", "Phone", "Email", "Message", "Reply", "Sent", "Seen",
  "Delivered", "Today", "Yesterday", "Tomorrow", "Now", "Online", "Typing", "Photo", "Video", "Voice", "Am", "Pm",
  "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday",
  "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December",
  "Please", "Thanks", "Thank", "Sorry", "Why", "What", "When", "Where", "Who", "How", "Don't", "Do", "Did", "Will",
  "Can", "Is", "Are", "Was", "Be", "Have", "Has", "Just", "All", "Everyone", "Delete", "Send", "Post", "Share",
]);

const JOINING_WORDS = new Set(["and", "or", "is", "the", "to", "on", "in", "at", "for", "of", "if", "so", "but", "was", "now", "said", "says"]);

type Text = { text: string; starts: number[]; ends: number[] };

function lineText(line: OcrLine): Text {
  const starts: number[] = [];
  const ends: number[] = [];
  let text = "";
  for (const word of line.words) {
    if (text) text += " ";
    starts.push(text.length);
    text += word.text;
    ends.push(text.length);
  }
  return { text, starts, ends };
}

function union(boxes: Box[]): Box {
  return {
    left: Math.min(...boxes.map((box) => box.left)), top: Math.min(...boxes.map((box) => box.top)),
    right: Math.max(...boxes.map((box) => box.right)), bottom: Math.max(...boxes.map((box) => box.bottom)),
  };
}

/** Grow a box so that anti-aliased glyph edges are covered too. */
export function pad(box: Box, width: number, height: number): Box {
  const margin = Math.max(2, Math.round((box.bottom - box.top) * 0.2));
  return {
    left: Math.max(0, box.left - margin), top: Math.max(0, box.top - margin),
    right: Math.min(width, box.right + margin), bottom: Math.min(height, box.bottom + margin),
  };
}

function overlaps(a: Box, b: Box) {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

function clean(word: string) {
  // Keep combining marks: Sinhala and Tamil vowel signs and the virama are part of the word.
  return word.normalize("NFC").replace(/^[^\p{L}\p{N}\p{M}]+|[^\p{L}\p{N}\p{M}]+$/gu, "");
}

function phoneStrength(match: string): Suggestion["strength"] | null {
  const digits = match.replace(/\D/g, "");
  if (digits.length < 9 || digits.length > 15) return null;
  // Dates and times are not phone numbers.
  if (/\b(?:\d{4}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4})\b/.test(match)) return null;
  // Sri Lankan mobile and landline formats, with or without the country code.
  if (/^(?:94|0094|0)?[1-9]\d{8}$/.test(digits) && /^(?:\+?94|0094|0)/.test(match.replace(/[\s().\-–]/g, ""))) return "likely";
  return "possible";
}

/**
 * Suggest regions to redact. `names` are names the user typed in; they never leave the device.
 * Every suggestion is only a proposal: the caller must ask the user before applying it.
 */
export function suggestRedactions(lines: OcrLine[], names: string[] = []): Omit<Suggestion, "id">[] {
  const wanted = new Set(names.flatMap((name) => name.split(/\s+/)).map((part) => clean(part).toLocaleLowerCase())
    .filter((part) => part.length >= 2));
  const found: Omit<Suggestion, "id">[] = [];

  for (const line of lines) {
    if (!line.words.length) continue;
    const { text, starts, ends } = lineText(line);
    const claimed = new Set<number>();
    function wordsIn(start: number, end: number) {
      const indexes: number[] = [];
      starts.forEach((wordStart, index) => { if (wordStart < end && ends[index] > start) indexes.push(index); });
      return indexes;
    }
    function add(kind: SuggestionKind, indexes: number[], strength: Suggestion["strength"]) {
      if (!indexes.length) return;
      indexes.forEach((index) => claimed.add(index));
      found.push({
        kind, strength,
        text: indexes.map((index) => line.words[index].text).join(" "),
        box: union(indexes.map((index) => line.words[index].box)),
      });
    }
    function scan(pattern: RegExp, kind: SuggestionKind, strength: (match: string) => Suggestion["strength"] | null,
      extend = false) {
      for (const match of text.matchAll(pattern)) {
        const level = strength(match[0]);
        if (!level) continue;
        const indexes = wordsIn(match.index, match.index + match[0].length).filter((index) => !claimed.has(index));
        if (extend) {
          // OCR often reads an underscore in a handle as a space ("@name_two" becomes "@name" "two").
          // Cover a closely following handle-like word too; the user still confirms the box.
          const next = (indexes.at(-1) ?? -1) + 1;
          const word = line.words[next];
          if (indexes.length && word && !claimed.has(next) && /^[_a-z0-9.]+$/.test(word.text) && !JOINING_WORDS.has(word.text)) {
            const previous = line.words[next - 1].box;
            if (word.box.left - previous.right <= previous.bottom - previous.top) indexes.push(next);
          }
        }
        add(kind, indexes, level);
      }
    }

    scan(EMAIL, "email", () => "likely");
    scan(PROFILE_LINK, "link", () => "likely");
    scan(HANDLE, "handle", () => "likely", true);
    scan(PHONE, "phone", phoneStrength);

    // Names the user asked for, then words after a name label, then runs of capitalised words.
    let run: number[] = [];
    const flush = (strength: Suggestion["strength"]) => { if (run.length) add("name", run, strength); run = []; };
    line.words.forEach((word, index) => {
      if (!claimed.has(index) && wanted.has(clean(word.text).toLocaleLowerCase())) run.push(index);
      else flush("likely");
    });
    flush("likely");

    line.words.forEach((word, index) => {
      const label = clean(word.text).toLocaleLowerCase();
      if (!NAME_CUES.has(label)) return;
      const following: number[] = [];
      for (let next = index + 1; next < line.words.length && following.length < 3; next++) {
        const candidate = clean(line.words[next].text);
        if (claimed.has(next) || !candidate || /\d/.test(candidate) || NOT_NAMES.has(candidate)) break;
        // Latin script needs a capital letter; Sinhala and Tamil have no case.
        if (/^[A-Za-z]/.test(candidate) && !/^[A-Z]/.test(candidate)) break;
        following.push(next);
      }
      add("name", following, "possible");
    });

    line.words.forEach((word, index) => {
      const candidate = clean(word.text);
      if (!claimed.has(index) && /^[A-Z][a-z]+(?:[-'][A-Z]?[a-z]+)?$/.test(candidate) && !NOT_NAMES.has(candidate)) run.push(index);
      else {
        if (run.length >= 2) add("name", run, "possible");
        run = [];
      }
    });
    if (run.length >= 2) add("name", run, "possible");
    run = [];
  }

  // Drop a weaker duplicate covering the same area.
  return found.filter((item, index) => !found.some((other, otherIndex) => otherIndex !== index &&
    overlaps(item.box, other.box) && other.kind === item.kind &&
    ((other.strength === "likely" && item.strength === "possible") || (other.strength === item.strength && otherIndex < index))));
}
