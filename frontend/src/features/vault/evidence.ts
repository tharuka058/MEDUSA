import { api, ApiError } from "../auth/session";
import { sha256, unseal } from "./crypto";
import { validateBytes, type EvidenceMime } from "./files";
import { payload, type CatalogItem } from "./storage";

export const categories = ["Screenshot", "Message", "Document", "Other"] as const;
export type Category = typeof categories[number];

export type Details = {
  title: string;
  description: string;
  category: Category;
  capturedAt: string;
  filename: string;
  hash: string;
  mime: EvidenceMime;
  size: number;
  caseId: string | null;
  incidentId: string | null;
  sync: "local" | "pending" | "synced";
};

export type VaultItem = { entry: CatalogItem; details: Details };
export type CaseChoice = { id: string; title: string; storage_mode: string };
export type IncidentChoice = { id: string; title: string };
type SyncConsent = { id: string; case_id: string | null; scope: string; granted: boolean; revoked_at: string | null };
type Page<T> = { items: T[]; pagination: { next_cursor: string | null } };

export async function getChoices<T>(path: string, signal: AbortSignal): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | null = "0";
  while (cursor !== null) {
    const result: Page<T> = await api(`${path}?limit=100&cursor=${cursor}`, { signal });
    items.push(...result.items);
    cursor = result.pagination.next_cursor;
  }
  return items;
}

export async function openOriginal(owner: string, key: CryptoKey, item: VaultItem, signal: AbortSignal) {
  const id = item.entry.id;
  const sealed = await payload(owner, id);
  if (!sealed) throw new Error("The encrypted original is missing on this device.");
  signal.throwIfAborted();
  const bytes = await unseal(key, sealed, owner, id, "original");
  try {
    if (await sha256(bytes) !== item.details.hash) throw new Error("The evidence digest does not match the original.");
    signal.throwIfAborted();
    validateBytes(bytes, item.details.mime);
    return { blob: new Blob([bytes], { type: item.details.mime }), iv: sealed.iv };
  } finally {
    new Uint8Array(bytes).fill(0);
  }
}

function evidencePath(item: VaultItem) {
  return `/cases/${item.details.caseId}/evidence/${item.entry.id}`;
}

export async function syncMetadata(item: VaultItem, iv: Uint8Array<ArrayBuffer>, signal: AbortSignal) {
  const { details, entry } = item;
  const modality = details.mime.startsWith("image/") ? "image" : details.mime === "text/plain" ? "message" : "document";
  await api(`/cases/${details.caseId}/evidence`, {
    method: "POST", signal,
    body: JSON.stringify({
      id: entry.id, modality, mime_type: details.mime, byte_size: details.size, sha256_hash: details.hash,
      encryption_iv_b64: btoa(String.fromCharCode(...iv)), local_vault_key_ref: entry.id,
      captured_at: details.capturedAt, encryption_alg: "AES-256-GCM", exif_stripped: false,
    }),
  });
  if (details.incidentId) {
    await api(`/cases/${details.caseId}/incidents/${details.incidentId}/evidence/${entry.id}`, { method: "POST", signal });
  }
}

export async function removeMetadata(item: VaultItem, signal: AbortSignal) {
  if (item.details.sync === "local" || !item.details.caseId) return;
  try {
    await api(evidencePath(item), { method: "DELETE", signal });
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error;
  }
}

export async function verifyMetadata(item: VaultItem, signal: AbortSignal) {
  const result = await api<{ matches: boolean }>(`${evidencePath(item)}/verify`, {
    method: "POST", signal, body: JSON.stringify({ sha256_hash: item.details.hash }),
  });
  return result.matches;
}

export async function enableSync(caseId: string, signal: AbortSignal) {
  const current = await api<CaseChoice>(`/cases/${caseId}`, { signal });
  const receipts = await getChoices<SyncConsent>("/consent", signal);
  if (!receipts.some((receipt) => receipt.case_id === caseId && receipt.scope === "metadata_sync" &&
    receipt.granted && !receipt.revoked_at)) {
    await api("/consent", {
      method: "POST", signal,
      body: JSON.stringify({
        case_id: caseId, scope: "metadata_sync", purpose: "Sync evidence hashes and technical metadata only.",
        granted: true, provider_disclosed: "medusa_postgres", policy_version: "vault-v1",
      }),
    });
  }
  if (current.storage_mode === "device_only") {
    await api(`/cases/${caseId}`, { method: "PATCH", signal, body: JSON.stringify({ storage_mode: "metadata_sync" }) });
  }
}

export async function disableSync(caseId: string, signal: AbortSignal) {
  await api(`/cases/${caseId}`, { method: "PATCH", signal, body: JSON.stringify({ storage_mode: "device_only" }) });
  for (const receipt of await getChoices<SyncConsent>("/consent", signal)) {
    if (receipt.case_id === caseId && receipt.scope === "metadata_sync" && receipt.granted && !receipt.revoked_at) {
      await api(`/consent/${receipt.id}/revoke`, { method: "POST", signal });
    }
  }
}
