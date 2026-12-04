export type Box = { iv: Uint8Array<ArrayBuffer>; ciphertext: ArrayBuffer };
export type VaultHeader = { owner: string; version: 1; salt: Uint8Array<ArrayBuffer>; wrapped: Box };
export type SealedItem = Box & { owner: string; id: string; version: 1 };
export type CatalogItem = SealedItem & { revision: string };

let database: Promise<IDBDatabase> | undefined;

function openDatabase(): Promise<IDBDatabase> {
  if (!database) {
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("medusa-evidence", 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore("headers", { keyPath: "owner" });
        db.createObjectStore("catalog", { keyPath: ["owner", "id"] }).createIndex("owner", "owner");
        db.createObjectStore("payloads", { keyPath: ["owner", "id"] });
        db.createObjectStore("nonces", { keyPath: ["owner", "nonce"] });
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("Close other MEDUSA tabs and reopen the vault."));
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); database = undefined; };
        resolve(db);
      };
    }).catch((error) => { database = undefined; throw error; });
  }
  return database;
}

async function transaction<T>(
  stores: string[], mode: IDBTransactionMode, run: (tx: IDBTransaction) => IDBRequest<T>,
  signal?: AbortSignal,
): Promise<T> {
  const db = await openDatabase();
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const cancel = () => tx.abort();
    signal?.addEventListener("abort", cancel, { once: true });
    const cleanup = () => signal?.removeEventListener("abort", cancel);
    tx.onabort = () => { cleanup(); reject(tx.error ?? new DOMException("Transaction cancelled", "AbortError")); };
    try {
      const request = run(tx);
      tx.oncomplete = () => { cleanup(); resolve(request.result); };
    } catch (error) {
      cleanup();
      tx.abort();
      reject(error);
    }
  });
}

export const readHeader = (owner: string) =>
  transaction<VaultHeader | undefined>(["headers"], "readonly", (tx) => tx.objectStore("headers").get(owner));

export const createHeader = (header: VaultHeader, signal: AbortSignal) =>
  transaction(["headers"], "readwrite", (tx) => tx.objectStore("headers").add(header), signal);

export const catalog = (owner: string) =>
  transaction<CatalogItem[]>(["catalog"], "readonly", (tx) => tx.objectStore("catalog").index("owner").getAll(owner));

export const payload = (owner: string, id: string) =>
  transaction<SealedItem | undefined>(["payloads"], "readonly", (tx) => tx.objectStore("payloads").get([owner, id]));

export const readItem = (owner: string, id: string) =>
  transaction<CatalogItem | undefined>(["catalog"], "readonly", (tx) => tx.objectStore("catalog").get([owner, id]));

export async function reserveNonce(owner: string, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const nonce = Array.from(iv, (byte) => byte.toString(16).padStart(2, "0")).join("");
    try {
      // Reserve before encryption. A cancelled write burns the IV instead of ever reusing it.
      await transaction(["nonces"], "readwrite", (tx) => tx.objectStore("nonces").add({ owner, nonce }), signal);
      return iv;
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== "ConstraintError") throw error;
    }
  }
  throw new Error("A fresh encryption nonce could not be reserved.");
}

export function saveNewItem(entry: CatalogItem, bytes: SealedItem, signal: AbortSignal) {
  return transaction(["catalog", "payloads"], "readwrite", (tx) => {
    tx.objectStore("payloads").add(bytes);
    return tx.objectStore("catalog").add(entry);
  }, signal);
}

/** Compare encrypted record revisions inside the write transaction to prevent stale tabs from overwriting each other. */
export async function replaceItem(
  owner: string, id: string, expected: string, next: CatalogItem | null, signal: AbortSignal,
) {
  let applied = false;
  await transaction<CatalogItem | undefined>(["catalog", "payloads"], "readwrite", (tx) => {
    const store = tx.objectStore("catalog");
    const request = store.get([owner, id]);
    request.onsuccess = () => {
      if (request.result?.revision !== expected) return;
      applied = true;
      if (next) store.put(next);
      else {
        store.delete([owner, id]);
        tx.objectStore("payloads").delete([owner, id]);
      }
    };
    return request;
  }, signal);
  if (!applied) throw new Error("This item changed in another tab. Lock and reopen the vault to refresh it.");
}
