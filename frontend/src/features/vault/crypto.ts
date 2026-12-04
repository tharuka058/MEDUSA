import { createHeader, reserveNonce, type SealedItem, type VaultHeader } from "./storage";

const encoder = new TextEncoder();
const version = 1;
const iterations = 600_000;

function associatedData(owner: string, id: string, purpose: string) {
  return encoder.encode(JSON.stringify(["MEDUSA", version, owner, id, purpose]));
}

export async function derivePasswordKey(
  password: string, salt: Uint8Array<ArrayBuffer>, usages: KeyUsage[],
) {
  const secret = encoder.encode(password);
  try {
    const material = await crypto.subtle.importKey("raw", secret, "PBKDF2", false, ["deriveKey"]);
    return await crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations, hash: "SHA-256" }, material,
      { name: "AES-GCM", length: 256 }, false, usages,
    );
  } finally {
    secret.fill(0);
  }
}

function deriveWrappingKey(password: string, salt: Uint8Array<ArrayBuffer>) {
  return derivePasswordKey(password, salt, ["wrapKey", "unwrapKey"]);
}

export async function setupVault(owner: string, password: string, signal: AbortSignal) {
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrappingKey = await deriveWrappingKey(password, salt);
  signal.throwIfAborted();
  const temporary = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const ciphertext = await crypto.subtle.wrapKey("raw", temporary, wrappingKey, {
    name: "AES-GCM", iv, additionalData: associatedData(owner, "", "vault-key"),
  });
  const header = { owner, version, salt, wrapped: { iv, ciphertext } } as const;
  const key = await unwrap(header, wrappingKey);
  await createHeader(header, signal);
  return key;
}

function unwrap(header: VaultHeader, wrappingKey: CryptoKey) {
  return crypto.subtle.unwrapKey("raw", header.wrapped.ciphertext, wrappingKey, {
    name: "AES-GCM", iv: header.wrapped.iv, additionalData: associatedData(header.owner, "", "vault-key"),
  }, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function unlockVault(header: VaultHeader, password: string) {
  if (header.version !== version || header.salt.length !== 32 || header.wrapped.iv.length !== 12) {
    throw new Error("Unsupported vault format.");
  }
  try {
    return await unwrap(header, await deriveWrappingKey(password, header.salt));
  } catch {
    throw new Error("Unable to unlock. Check the vault passphrase. The vault may also be damaged.");
  }
}

export async function seal(
  key: CryptoKey, owner: string, id: string, purpose: "details" | "original" | "recovery-draft",
  data: BufferSource, signal: AbortSignal,
): Promise<SealedItem> {
  const iv = await reserveNonce(owner, signal);
  const ciphertext = await crypto.subtle.encrypt({
    name: "AES-GCM", iv, additionalData: associatedData(owner, id, purpose),
  }, key, data);
  signal.throwIfAborted();
  return { owner, id, version, iv, ciphertext };
}

export async function unseal(
  key: CryptoKey, item: SealedItem, owner: string, id: string, purpose: "details" | "original" | "recovery-draft",
) {
  if (item.version !== version || item.owner !== owner || item.id !== id || item.iv.length !== 12) {
    throw new Error("Evidence record does not match the vault.");
  }
  try {
    return await crypto.subtle.decrypt({
      name: "AES-GCM", iv: item.iv, additionalData: associatedData(owner, id, purpose),
    }, key, item.ciphertext);
  } catch {
    throw new Error("Evidence authentication failed. The encrypted data may have changed.");
  }
}

export async function sha256(bytes: BufferSource) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function sealDetails(
  key: CryptoKey, owner: string, id: string, details: unknown, signal: AbortSignal,
) {
  const data = encoder.encode(JSON.stringify(details));
  try {
    return { ...await seal(key, owner, id, "details", data, signal), revision: crypto.randomUUID() };
  } finally {
    data.fill(0);
  }
}
