// Builds a neutral calendar reminder (RFC 5545) entirely on the device. Nothing is stored or sent.
// The file never names MEDUSA, a contact, a case or a reason, so a shared calendar reveals nothing.

export type Repeat = "none" | "daily" | "weekly";
export const neutralTitles = ["Check-in", "Call a friend", "Personal reminder"] as const;
export const discreetTitle = "Reminder";

function escapeText(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, " ");
}

function utc(date: Date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

export function cleanTitle(title: string) {
  return title.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}

export function buildReminder({ title, start, repeat, now = new Date(), uid }: {
  title: string; start: Date; repeat: Repeat; now?: Date; uid?: string;
}) {
  const summary = escapeText(cleanTitle(title) || discreetTitle);
  if (Number.isNaN(start.getTime())) throw new Error("Choose a valid date and time.");
  const id = uid ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Personal//Reminder//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${id}@reminder.invalid`,
    `DTSTAMP:${utc(now)}`,
    `DTSTART:${utc(start)}`,
    "DURATION:PT15M",
    ...(repeat === "none" ? [] : [`RRULE:FREQ=${repeat === "daily" ? "DAILY" : "WEEKLY"}`]),
    `SUMMARY:${summary}`,
    "TRANSP:TRANSPARENT",
    "CLASS:PRIVATE",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "TRIGGER:PT0M",
    `DESCRIPTION:${summary}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.join("\r\n")}\r\n`;
}
