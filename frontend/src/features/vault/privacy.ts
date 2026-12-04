export const VAULT_LOCK_EVENT = "medusa-lock-vault";

export function lockEvidenceViews() {
  window.dispatchEvent(new Event(VAULT_LOCK_EVENT));
}
