import { useSyncExternalStore } from 'react';
import {
  Batch,
  buildGroups,
  computeDeps,
  FhirResource,
  identifyPatient,
  PatientGroup,
  remapReferences,
  withDependents,
} from './batch';
import { ItemStatus } from './upload';

const PENDING: ItemStatus = { state: 'pending' };

/**
 * The batch being reviewed, and the status of each of its records. It is kept outside React so an
 * upload of thousands of records changes one row at a time: a row listens to its own key only.
 * Nothing is written to disk: the decrypted data lives in memory until the page is closed.
 */
export class BatchStore {
  batch: Batch | null = null;
  fileName = '';
  /** Where created records went (`Patient/old` → `Patient/new`). */
  readonly ids = new Map<string, string>();
  /** What the user chose when identifying a patient: `Patient/<server id>` → a line to show. */
  readonly identified = new Map<string, string>();
  /** What the user did to the batch, in order: kept so a reloaded page can do it again. */
  readonly removedKeys: string[] = [];
  readonly identifications: { key: string; serverId: string; label: string }[] = [];
  /** Things to look at on a record (a patient who looks like one the server has). */
  private warnings = new Map<string, string[]>();
  readonly selected = new Set<string>();
  /** Records the user changed here, and what they were before the first change. Not kept on reload. */
  readonly edited = new Set<string>();
  private originals = new Map<string, FhirResource>();

  private statuses = new Map<string, ItemStatus>();
  private itemListeners = new Map<string, Set<() => void>>();
  private listeners = new Set<() => void>();
  private structureVersion = 0;
  private selectionVersion = 0;
  private statusVersion = 0;
  private groupsCache: PatientGroup[] | null = null;
  private scheduled = false;

  load(batch: Batch, fileName: string) {
    this.batch = batch;
    this.fileName = fileName;
    this.statuses = new Map();
    this.resetState();
    this.structureChanged();
  }

  private resetState() {
    this.ids.clear();
    this.identified.clear();
    this.removedKeys.length = 0;
    this.identifications.length = 0;
    this.warnings = new Map();
    this.selected.clear();
    this.edited.clear();
    this.originals = new Map();
  }

  clear() {
    this.batch = null;
    this.fileName = '';
    this.statuses = new Map();
    this.resetState();
    this.structureChanged();
  }

  /**
   * Removes [keys] and, unless [cascade] is off, what refers to them (an encounter cannot be sent
   * without its patient). @returns the keys removed.
   */
  remove(keys: Iterable<string>, cascade = true, record = true): string[] {
    if (!this.batch) return [];
    const doomed = cascade
      ? [...withDependents(this.batch.items, keys)]
      : [...keys].filter((k) => this.batch?.items.has(k));
    doomed.forEach((key) => {
      this.batch?.items.delete(key);
      this.statuses.delete(key);
      this.warnings.delete(key);
      this.edited.delete(key);
      this.originals.delete(key);
    });
    if (record) this.removedKeys.push(...doomed);
    this.batch.items.forEach((item) => (item.deps = item.deps.filter((d) => this.batch?.items.has(d))));
    this.structureChanged();
    return doomed;
  }

  /** Takes out what is on the server, so what is left is what still has to be sent. */
  removeFinished(): number {
    const done = [...(this.batch?.items.keys() ?? [])].filter((k) => ['done', 'exists'].includes(this.status(k).state));
    return this.remove(done, false, false).length;
  }

  cascadeSize(keys: Iterable<string>): number {
    return this.batch ? withDependents(this.batch.items, keys).size : 0;
  }

  /**
   * The patient of the file is the patient [serverId] of the server: the records go to them and the
   * patient is not created. @returns how many records were moved.
   */
  identify(patientKey: string, serverId: string, label: string): number {
    if (!this.batch) return 0;
    const moved = identifyPatient(this.batch.items, patientKey, serverId);
    if (!moved) return 0;
    // what was changed by hand is restored to the version that belongs to the identified patient
    const ids = new Map([[patientKey, `Patient/${serverId}`]]);
    this.originals.forEach((original, key) => this.originals.set(key, remapReferences(original, ids)));
    this.edited.delete(patientKey);
    this.originals.delete(patientKey);
    this.statuses.delete(patientKey);
    this.warnings.delete(patientKey);
    this.identified.set(`Patient/${serverId}`, label);
    this.identifications.push({ key: patientKey, serverId, label });
    this.structureChanged();
    return moved.length;
  }

  /**
   * The user's own version of a record. What it refers to may have changed, so the order, the
   * tree and the dependencies are worked out again; a record that failed gets another chance.
   */
  updateResource(key: string, resource: FhirResource): boolean {
    const item = this.batch?.items.get(key);
    if (!this.batch || !item) return false;
    if (!this.originals.has(key)) this.originals.set(key, item.resource);
    item.resource = resource;
    this.edited.add(key);
    computeDeps(this.batch.items);
    const state = this.status(key).state;
    if (state === 'failed' || state === 'blocked') this.setStatus(key, { state: 'pending' });
    this.afterEdit(key);
    return true;
  }

  restoreOriginal(key: string): boolean {
    const item = this.batch?.items.get(key);
    const original = this.originals.get(key);
    if (!this.batch || !item || !original) return false;
    item.resource = original;
    this.originals.delete(key);
    this.edited.delete(key);
    computeDeps(this.batch.items);
    const state = this.status(key).state;
    if (state === 'failed' || state === 'blocked') this.setStatus(key, { state: 'pending' });
    this.afterEdit(key);
    return true;
  }

  private afterEdit(key: string) {
    this.itemListeners.get(key)?.forEach((l) => l());
    this.structureChanged();
  }

  replace(key: string, resource: FhirResource) {
    const item = this.batch?.items.get(key);
    if (item) item.resource = resource;
  }

  status = (key: string): ItemStatus => this.statuses.get(key) ?? PENDING;

  setStatus = (key: string, status: ItemStatus) => {
    this.statuses.set(key, status);
    this.statusVersion++;
    this.itemListeners.get(key)?.forEach((l) => l());
    if (!this.scheduled) {
      this.scheduled = true;
      queueMicrotask(() => {
        this.scheduled = false;
        this.emit();
      });
    }
  };

  warningOf = (key: string): string[] | undefined => this.warnings.get(key);

  setWarning(key: string, lines: string[]) {
    this.warnings.set(key, lines);
    this.itemListeners.get(key)?.forEach((l) => l());
    this.touch();
  }

  clearWarnings() {
    const keys = [...this.warnings.keys()];
    this.warnings = new Map();
    keys.forEach((key) => this.itemListeners.get(key)?.forEach((l) => l()));
    this.touch();
  }

  toggleSelected(groupId: string, on?: boolean) {
    const next = on ?? !this.selected.has(groupId);
    if (next) this.selected.add(groupId);
    else this.selected.delete(groupId);
    this.selectionVersion++;
    this.touch();
  }

  selectedKeys(): string[] {
    return this.groups()
      .filter((g) => this.selected.has(g.id))
      .flatMap((g) => g.keys);
  }

  restore(done: { removed: string[]; identified: { key: string; serverId: string; label: string }[] }) {
    if (!this.batch) return;
    for (const { key, serverId, label } of done.identified) this.identify(key, serverId, label);
    if (done.removed.length) this.remove(done.removed, false);
  }

  groups(): PatientGroup[] {
    if (!this.batch) return [];
    return (this.groupsCache ??= buildGroups(this.batch.items));
  }

  counts() {
    const counts = { total: 0, done: 0, failed: 0, blocked: 0, missing: 0, uploading: 0 };
    this.batch?.items.forEach((_, key) => {
      counts.total++;
      switch (this.status(key).state) {
        case 'done':
        case 'exists':
          counts.done++;
          break;
        case 'failed':
          counts.failed++;
          break;
        case 'blocked':
          counts.blocked++;
          break;
        case 'missing-original':
          counts.missing++;
          break;
        case 'uploading':
          counts.uploading++;
          break;
      }
    });
    return counts;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  subscribeItem(key: string, listener: () => void) {
    let set = this.itemListeners.get(key);
    if (!set) this.itemListeners.set(key, (set = new Set()));
    set.add(listener);
    return () => {
      set?.delete(listener);
    };
  }
  version = () => this.structureVersion * 1e12 + this.selectionVersion * 1e6 + this.statusVersion;
  structure = () => this.structureVersion;

  private touch() {
    this.statusVersion++;
    this.emit();
  }

  private structureChanged() {
    this.structureVersion++;
    this.groupsCache = null;
    this.emit();
  }
  private emit() {
    this.listeners.forEach((l) => l());
  }
}

export function useStructure(store: BatchStore) {
  useSyncExternalStore(store.subscribe, store.structure);
}

export function useAnyChange(store: BatchStore) {
  useSyncExternalStore(store.subscribe, store.version);
}

export function useItemStatus(store: BatchStore, key: string): ItemStatus {
  return useSyncExternalStore(
    (listener) => store.subscribeItem(key, listener),
    () => store.status(key),
  );
}

export function useItemWarning(store: BatchStore, key: string): string[] | undefined {
  return useSyncExternalStore(
    (listener) => store.subscribeItem(key, listener),
    () => store.warningOf(key),
  );
}

export function useItemEdited(store: BatchStore, key: string): boolean {
  return useSyncExternalStore(
    (listener) => store.subscribeItem(key, listener),
    () => store.edited.has(key),
  );
}
