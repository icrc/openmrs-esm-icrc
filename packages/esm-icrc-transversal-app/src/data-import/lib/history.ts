export interface HistoryEntry {
  at: string;
  user?: string;
  file: string;
  exportedBy?: string;
  location?: string;
  sent: number;
  failed: number;
}

const KEY = 'icrc-data-import-history';
const MAX = 50;

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

export function readHistory(storage: Storage = window.localStorage): HistoryEntry[] {
  try {
    const list = JSON.parse(storage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function addHistory(entry: HistoryEntry, storage: Storage = window.localStorage): HistoryEntry[] {
  const list = [entry, ...readHistory(storage)].slice(0, MAX);
  try {
    storage.setItem(KEY, JSON.stringify(list));
  } catch {}
  return list;
}
