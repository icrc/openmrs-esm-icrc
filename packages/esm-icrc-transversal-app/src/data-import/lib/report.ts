import { BatchItem } from './batch';
import { Failure } from './errors';
import { ItemStatus } from './upload';

export interface FailureGroup extends Failure {
  keys: string[];
}

export function failureGroups(items: Iterable<BatchItem>, status: (key: string) => ItemStatus): FailureGroup[] {
  const groups = new Map<string, FailureGroup>();
  for (const item of items) {
    const s = status(item.key);
    if (s.state !== 'failed') continue;
    const group = groups.get(s.message) ?? { message: s.message, code: s.code, detail: s.detail, keys: [] };
    group.keys.push(item.key);
    groups.set(s.message, group);
  }
  return [...groups.values()].sort((a, b) => b.keys.length - a.keys.length || a.message.localeCompare(b.message));
}

/** A cell that a spreadsheet would run as a formula is written as text. */
function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: string[][]): string {
  return rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** The words of the report: in the user's language on screen, English by default. */
export interface ReportWords {
  headers: string[];
  status: Record<ItemStatus['state'], string>;
  blockedBy: (key: string) => string;
  failure: (failure: Failure) => string;
}

export const ENGLISH_REPORT: ReportWords = {
  headers: ['Type', 'Id', 'Method', 'Description', 'Status', 'Message', 'Server id'],
  status: {
    pending: 'Waiting',
    uploading: 'Uploading',
    done: 'Uploaded',
    exists: 'Already on the server',
    failed: 'Failed',
    blocked: 'Blocked',
    'missing-original': 'Original not on server',
  },
  blockedBy: (key) => `Blocked by ${key}`,
  failure: (failure) => failure.message,
};

export function reportRows(
  items: Iterable<BatchItem>,
  status: (key: string) => ItemStatus,
  label: (item: BatchItem) => string,
  words: ReportWords = ENGLISH_REPORT,
): string[][] {
  const rows = [words.headers];
  for (const item of items) {
    const s = status(item.key);
    rows.push([
      item.type,
      item.id,
      item.method,
      label(item),
      words.status[s.state],
      s.state === 'failed' ? words.failure(s) : s.state === 'blocked' ? words.blockedBy(s.by) : '',
      s.state === 'done' ? (s.serverId ?? '') : '',
    ]);
  }
  return rows;
}

export function download(fileName: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
