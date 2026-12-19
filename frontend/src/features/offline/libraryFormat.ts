// The offline library format. Pure functions only, so tests can import it without a browser.

export type LibraryLanguage = "en" | "si" | "ta";
export type PublicLesson = {
  slug: string; title: string; objective: string; content: string; scenario: string;
  questions: { prompt: string; options: string[] }[];
};
export type PublicResource = {
  slug: string; kind: string; name: string; source: string; url: string; jurisdiction: string;
  last_verified: string; status: string; explanation: string; limitations: string;
};
export type LibraryPack = {
  language: LibraryLanguage; version: string; content_updated: string; directory_verified: string;
  translation_status: "source" | "pending_native_review"; lessons: PublicLesson[]; resources: PublicResource[];
  saved_at: string;
};
export type SavedPack = Pick<LibraryPack, "saved_at" | "content_updated" | "version">;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const invalid = () => new Error("Public resource format unavailable.");

function text(value: unknown, max = 10_000): string {
  if (typeof value !== "string" || value.length > max) throw invalid();
  return value;
}

function array(value: unknown, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) throw invalid();
  return value;
}

function records<T>(value: unknown, read: (row: Record<string, unknown>) => T, max = 100): T[] {
  return array(value, max).map((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw invalid();
    return read(row as Record<string, unknown>);
  });
}

function date(value: unknown) {
  const result = text(value, 10);
  if (!DATE.test(result)) throw invalid();
  return result;
}

/** Keeps only the expected fields, so nothing unexpected from the network is stored or rendered. */
export function parsePack(input: unknown, language: LibraryLanguage, savedAt?: string): LibraryPack {
  if (!input || typeof input !== "object") throw invalid();
  const raw = input as Record<string, unknown>;
  const status = raw.translation_status;
  if (raw.language !== language || (status !== "source" && status !== "pending_native_review") ||
      (language === "en") !== (status === "source")) {
    throw invalid();
  }
  const saved = text(savedAt ?? raw.saved_at, 40);
  if (Number.isNaN(Date.parse(saved))) throw invalid();
  return {
    language, version: text(raw.version, 64), content_updated: date(raw.content_updated),
    directory_verified: date(raw.directory_verified), translation_status: status,
    lessons: records(raw.lessons, (row) => ({
      slug: text(row.slug, 80), title: text(row.title), objective: text(row.objective), content: text(row.content),
      scenario: text(row.scenario),
      questions: records(row.questions, (question) => ({
        prompt: text(question.prompt), options: array(question.options, 10).map((option) => text(option, 1_000)),
      }), 10),
    })),
    resources: records(raw.resources, (row) => ({
      slug: text(row.slug, 80), kind: text(row.kind, 40), name: text(row.name), source: text(row.source), url: text(row.url, 2_000),
      jurisdiction: text(row.jurisdiction, 200), last_verified: date(row.last_verified), status: text(row.status, 40),
      explanation: text(row.explanation), limitations: text(row.limitations),
    })).filter((item) => item.url.startsWith("https://")),
    saved_at: saved,
  };
}

/** Formats a stored ISO date or timestamp for display without shifting a calendar date across time zones. */
export function shortDate(value: string) {
  const parsed = DATE.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toLocaleDateString();
}
