/**
 * Danger alert: the people and the message, kept on this device only.
 *
 * Phone numbers are stored in this browser's local storage, never on the MEDUSA server, so the alert
 * works offline and without signing in. The message goes out through the phone's own messaging app,
 * which needs mobile signal but not the internet. MEDUSA itself sends nothing.
 */

export type EmergencyContact = { name: string; phone: string };
export type Language = "en" | "si" | "ta";
export type Fix = { latitude: number; longitude: number; accuracy: number; time: number };

const KEY = "medusa-emergency-contacts";
export const MAX_CONTACTS = 5;

export function cleanPhone(value: string) {
  const trimmed = value.trim();
  return (trimmed.startsWith("+") ? "+" : "") + trimmed.replace(/\D/g, "");
}

export function validPhone(value: string) {
  return /^\+?\d{7,15}$/.test(cleanPhone(value));
}

export function loadContacts(): EmergencyContact[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved.filter((item): item is EmergencyContact => typeof item?.name === "string" && typeof item?.phone === "string"
      && validPhone(item.phone)).slice(0, MAX_CONTACTS);
  } catch {
    return [];
  }
}

export function saveContacts(contacts: EmergencyContact[]) {
  if (contacts.length) localStorage.setItem(KEY, JSON.stringify(contacts.slice(0, MAX_CONTACTS)));
  else localStorage.removeItem(KEY);
  window.dispatchEvent(new Event("medusa-emergency-contacts"));
}

const wording: Record<Language, { alert: string; place: string; noPlace: string; detail: string }> = {
  en: {
    alert: "EMERGENCY: I am in danger and need help now. Please call me or come to me.",
    place: "My location:",
    noPlace: "My location could not be found. Please call me.",
    detail: "accuracy about",
  },
  si: {
    alert: "හදිසි අවස්ථාවක්: මම අනතුරක සිටිමි, මට දැන්ම උදව් අවශ්‍යයි. කරුණාකර මට කතා කරන්න හෝ මා ළඟට එන්න.",
    place: "මගේ ස්ථානය:",
    noPlace: "මගේ ස්ථානය සොයාගත නොහැකි විය. කරුණාකර මට කතා කරන්න.",
    detail: "නිරවද්‍යතාව ආසන්න වශයෙන්",
  },
  ta: {
    alert: "அவசரம்: நான் ஆபத்தில் இருக்கிறேன், எனக்கு இப்போதே உதவி தேவை. தயவுசெய்து என்னை அழைக்கவும் அல்லது என்னிடம் வரவும்.",
    place: "என் இருப்பிடம்:",
    noPlace: "என் இருப்பிடத்தைக் கண்டறிய முடியவில்லை. தயவுசெய்து என்னை அழைக்கவும்.",
    detail: "துல்லியம் சுமார்",
  },
};

/** The alert text. Coordinates are written out as well as a map link, so they are useful even without internet. */
export function alertMessage(language: Language, fix: Fix | null) {
  const words = wording[language] ?? wording.en;
  if (!fix) return `${words.alert}\n${words.noPlace}`;
  const latitude = fix.latitude.toFixed(5);
  const longitude = fix.longitude.toFixed(5);
  const time = new Date(fix.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return `${words.alert}\n${words.place} https://maps.google.com/?q=${latitude},${longitude}\n` +
    `(${latitude}, ${longitude}; ${words.detail} ${Math.round(fix.accuracy)} m; ${time})`;
}

/** An sms: link with every recipient and the text filled in. iPhones need a different form for several numbers. */
export function smsLink(contacts: EmergencyContact[], body: string) {
  const numbers = contacts.map((item) => cleanPhone(item.phone)).join(",");
  const text = encodeURIComponent(body);
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return apple ? `sms:/open?addresses=${numbers}&body=${text}` : `sms:${numbers}?body=${text}`;
}
