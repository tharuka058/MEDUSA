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

export function quickExit(destination: string) {
  flushSync(() => {
    lockEvidenceViews();
    window.dispatchEvent(new Event(QUICK_EXIT_EVENT));
  });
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
  // Replace the current vault page with a neutral same-origin URL before leaving the site.
  history.replaceState(history.state, "", "/");
  link.click();
}
