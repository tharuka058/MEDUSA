import { flushSync } from "react-dom";
import { lockLocalSession } from "../auth/session";

export const calculatorKey = "medusa-exit-calculator";
export const idleKey = "medusa-vault-minutes";
export function deviceSetting(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

export const VAULT_LOCK_EVENT = "medusa-lock-vault";
export const QUICK_EXIT_EVENT = "medusa-quick-exit";

export function lockEvidenceViews() {
  window.dispatchEvent(new Event(VAULT_LOCK_EVENT));
}

/*
 * Temporary photo and file previews use blob: URLs. They are noted here so Quick Wipe can release every one that
 * is still open. Nothing saved is touched: the URLs point at copies held in memory for this tab only.
 */
const openPreviews = new Set<string>();
if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
  const create = URL.createObjectURL.bind(URL);
  const release = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (item: Blob | MediaSource) => { const url = create(item); openPreviews.add(url); return url; };
  URL.revokeObjectURL = (url: string) => { openPreviews.delete(url); release(url); };
}

/** Set for this tab only, so a page brought back with the Back button after a wipe is not shown again. */
export const WIPED_KEY = "medusa-wiped";

function neutralPlace() {
  return deviceSetting(calculatorKey) === "1" ? "/calculator.html" : "/";
}

if (typeof window !== "undefined") {
  window.addEventListener("pageshow", (event) => {
    let wiped = false;
    try { wiped = sessionStorage.getItem(WIPED_KEY) === "1"; sessionStorage.removeItem(WIPED_KEY); } catch { /* storage blocked */ }
    // A page restored from the browser's back-forward cache still holds what was on screen: load a fresh one instead.
    if (event.persisted && wiped) location.replace(neutralPlace());
  });
}

/**
 * Clears what is only on screen or in memory: open windows, unsaved typing, photo previews and their blob URLs.
 * It never deletes saved evidence, cases, incidents, contacts, emergency contacts, settings or the offline library.
 */
export function clearTemporaryViews() {
  document.querySelectorAll<HTMLDialogElement>("dialog[open]").forEach((dialog) => dialog.close());
  document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    "textarea, input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=button]):not([type=submit])",
  ).forEach((field) => { field.value = ""; });
  document.querySelectorAll("img[src^='blob:'], video[src^='blob:'], a[href^='blob:']").forEach((element) =>
    element.removeAttribute(element.tagName === "A" ? "href" : "src"));
  openPreviews.forEach((url) => URL.revokeObjectURL(url));
  openPreviews.clear();
  try { sessionStorage.setItem(WIPED_KEY, "1"); } catch { /* storage blocked */ }
}

/**
 * Quick Exit and Quick Wipe: lock the vault, close and clear every temporary view, then leave at once for the
 * chosen neutral website, the calculator, or the cached neutral page when offline. No confirmation, no delay.
 */
export function quickExit(destination: string) {
  flushSync(() => {
    lockEvidenceViews();
    window.dispatchEvent(new Event(QUICK_EXIT_EVENT));
  });
  clearTemporaryViews();
  if (deviceSetting(calculatorKey) === "1") {
    lockLocalSession();
    location.replace("/calculator.html");
    return;
  }
  const fallback = "https://www.google.com/";
  let target = fallback;
  try {
    const url = new URL(destination);
    if (url.protocol === "https:" && !url.username && !url.password && url.origin !== location.origin) target = url.href;
  } catch {
    // Use the neutral fallback for an invalid saved destination.
  }
  const link = document.createElement("a");
  link.href = navigator.onLine ? target : "/offline-exit.html";
  link.rel = "noreferrer";
  // Replace the current page with a neutral same-origin URL before leaving, so Back does not return to it.
  history.replaceState(null, "", "/");
  link.click();
}

export const quickWipe = quickExit;
