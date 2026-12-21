/**
 * What is kept in this browser so the page can be reloaded without starting again: the export file
 * exactly as it was received (still sealed with its PIN, which is never kept) and what the user did
 * to the batch (what was removed, which patients were identified). Nothing decrypted is stored.
 */
export interface SavedSession {
  name: string;
  /** The file as received: sealed with the PIN. */
  bytes: Uint8Array;
  savedAt: string;
  removed: string[];
  identified: { key: string; serverId: string; label: string }[];
}

export interface SessionStorage {
  load(): Promise<SavedSession | null>;
  save(session: SavedSession): Promise<void>;
  clear(): Promise<void>;
}

const DB = 'icrc-data-import';
const STORE = 'session';
const KEY = 'current';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = work(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

export function indexedDbStorage(): SessionStorage {
  const available = typeof indexedDB !== 'undefined';
  return {
    async load() {
      if (!available) return null;
      try {
        return ((await run('readonly', (s) => s.get(KEY))) as SavedSession | undefined) ?? null;
      } catch {
        return null;
      }
    },
    async save(session) {
      if (!available) return;
      try {
        await run('readwrite', (s) => s.put(session, KEY));
      } catch {
        // storage blocked or full: the page still works, it only cannot be resumed
      }
    },
    async clear() {
      if (!available) return;
      try {
        await run('readwrite', (s) => s.delete(KEY));
      } catch {
        // nothing to clear
      }
    },
  };
}
