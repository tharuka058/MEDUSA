import { flushSync } from "react-dom";

export const VAULT_LOCK_EVENT = "medusa-lock-vault";

export function lockEvidenceViews() {
  window.dispatchEvent(new Event(VAULT_LOCK_EVENT));
}

export function quickExit(destination: string) {
  flushSync(lockEvidenceViews);
  const fallback = "https://www.google.com/";
  let target = fallback;
  try {
    const url = new URL(destination);
    if (url.protocol === "https:" && !url.username && !url.password && url.origin !== location.origin) target = url.href;
  } catch {
    // Use the neutral fallback for an invalid saved destination.
  }
  const link = document.createElement("a");
  link.href = target;
  link.rel = "noreferrer";
  // Replace the current vault page with a neutral same-origin URL before leaving the site.
  history.replaceState(history.state, "", "/");
  link.click();
}
