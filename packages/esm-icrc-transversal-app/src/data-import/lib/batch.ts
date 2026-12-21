import { EXPORT_EXTENSION_BASE, VISIT_TYPE_CODE_SYSTEM } from '../constants';
import { BundleDocument, FhirResource } from './fhir';
import { InvalidTransferFileError } from './transfer-file';

export type { FhirResource } from './fhir';

export type Method = 'POST' | 'PUT';

export interface BatchItem {
  key: string;
  type: string;
  id: string;
  method: Method;
  resource: FhirResource;
  deps: string[];
  unidentified?: boolean;
}

export interface SourceInfo {
  user?: string;
  provider?: string;
  location?: string;
  exportedAt?: string;
}

export interface Batch {
  items: Map<string, BatchItem>;
  source: SourceInfo;
}

const REFERENCE = /(?:^|\/)([A-Z][A-Za-z]+)\/([A-Za-z0-9\-.]{1,64})(?:\/_history\/[^/]+)?$/;

export function referenceKey(reference: unknown): string | undefined {
  if (typeof reference !== 'string') return undefined;
  const match = REFERENCE.exec(reference);
  return match ? `${match[1]}/${match[2]}` : undefined;
}

export function collectReferences(resource: unknown, into: Set<string> = new Set()): Set<string> {
  if (Array.isArray(resource)) {
    resource.forEach((entry) => collectReferences(entry, into));
  } else if (resource && typeof resource === 'object') {
    for (const [name, value] of Object.entries(resource)) {
      if (name === 'reference') {
        const key = referenceKey(value);
        if (key) into.add(key);
      } else {
        collectReferences(value, into);
      }
    }
  }
  return into;
}

/**
 * The resource with every reference found in [ids] (`Patient/old` → `Patient/new`) rewritten. The
 * server gives a created record an id of its own, and what refers to it has to follow.
 */
export function remapReferences<T>(resource: T, ids: Map<string, string>): T {
  if (ids.size === 0) return resource;
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === 'object') {
      const out: Record<string, unknown> = {};
      for (const [name, value] of Object.entries(node)) {
        if (name === 'reference' && typeof value === 'string') {
          const key = referenceKey(value);
          const target = key && ids.get(key);
          out[name] = target ? value.replace(/[A-Za-z0-9\-.]+(?:\/_history\/[^/]+)?$/, target.split('/')[1]) : value;
        } else {
          out[name] = walk(value);
        }
      }
      return out;
    }
    return node;
  };
  return walk(resource) as T;
}

export function parseBundle(json: string): Batch {
  let bundle: BundleDocument | null;
  try {
    bundle = JSON.parse(json);
  } catch {
    throw new InvalidTransferFileError();
  }
  if (bundle?.resourceType !== 'Bundle' || !Array.isArray(bundle.entry ?? [])) throw new InvalidTransferFileError();
  const document = bundle;

  const items = new Map<string, BatchItem>();
  for (const entry of document.entry ?? []) {
    const resource = entry?.resource;
    if (!resource?.resourceType || !resource.id) continue;
    const key = `${resource.resourceType}/${resource.id}`;
    items.set(key, {
      key,
      type: resource.resourceType,
      id: resource.id,
      method: entry.request?.method === 'PUT' ? 'PUT' : 'POST',
      resource,
      deps: [],
      unidentified: resource.resourceType === 'Patient' && hasIdentifyLaterTag(resource),
    });
  }
  computeDeps(items);

  const note = (name: string): string | undefined =>
    document.meta?.extension?.find((e) => e.url === EXPORT_EXTENSION_BASE + name)?.valueString || undefined;
  return {
    items,
    source: {
      user: note('user'),
      provider: note('provider'),
      location: note('location'),
      exportedAt: document.timestamp,
    },
  };
}

/** The tag the Android app puts on a patient recorded to be identified later. */
export const IDENTIFY_LATER_TAG = 'identify-patient-after';

function hasIdentifyLaterTag(resource: FhirResource): boolean {
  return (resource.meta?.tag ?? []).some((t) => t.code === IDENTIFY_LATER_TAG);
}

export function computeDeps(items: Map<string, BatchItem>) {
  for (const item of items.values()) {
    item.deps = [...collectReferences(item.resource)].filter((key) => key !== item.key && items.has(key));
  }
}

export function isVisit(resource: FhirResource): boolean {
  return (
    resource.resourceType === 'Encounter' &&
    (resource.type ?? []).some((t) => (t.coding ?? []).some((c) => c.system === VISIT_TYPE_CODE_SYSTEM))
  );
}

export function dependentsOf(items: Map<string, BatchItem>): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const item of items.values()) {
    for (const dep of item.deps) {
      const list = result.get(dep);
      if (list) list.push(item.key);
      else result.set(dep, [item.key]);
    }
  }
  return result;
}

/**
 * The keys to remove with [keys]: what refers to a removed record (an encounter of a removed
 * patient, an observation of a removed encounter) cannot be sent without it.
 */
export function withDependents(items: Map<string, BatchItem>, keys: Iterable<string>): Set<string> {
  const dependents = dependentsOf(items);
  const all = new Set<string>();
  const stack = [...keys];
  while (stack.length) {
    const key = stack.pop() as string;
    if (all.has(key) || !items.has(key)) continue;
    all.add(key);
    dependents.get(key)?.forEach((d) => stack.push(d));
  }
  return all;
}

export function withDependencies(items: Map<string, BatchItem>, keys: Iterable<string>): Set<string> {
  const all = new Set<string>();
  const stack = [...keys];
  while (stack.length) {
    const key = stack.pop() as string;
    const item = items.get(key);
    if (all.has(key) || !item) continue;
    all.add(key);
    item.deps.forEach((d) => stack.push(d));
  }
  return all;
}

/**
 * [keys] in layers: everything in a layer only refers to earlier layers, so a layer can be sent in
 * parallel. A circular reference (not expected) ends up in a last layer of its own.
 */
export function dependencyLayers(items: Map<string, BatchItem>, keys: Set<string>): string[][] {
  const waiting = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  for (const key of keys) {
    const deps = (items.get(key)?.deps ?? []).filter((d) => keys.has(d));
    waiting.set(key, deps.length);
    deps.forEach((d) => dependents.set(d, [...(dependents.get(d) ?? []), key]));
  }
  const layers: string[][] = [];
  let current = [...waiting].filter(([, n]) => n === 0).map(([key]) => key);
  const placed = new Set<string>();
  while (current.length) {
    layers.push(current);
    const next: string[] = [];
    for (const key of current) {
      placed.add(key);
      for (const dependent of dependents.get(key) ?? []) {
        const left = (waiting.get(dependent) ?? 0) - 1;
        waiting.set(dependent, left);
        if (left === 0) next.push(dependent);
      }
    }
    current = next;
  }
  const rest = [...keys].filter((k) => !placed.has(k));
  if (rest.length) layers.push(rest);
  return layers;
}

export interface TreeNode {
  key: string;
  children: TreeNode[];
}

export interface PatientGroup {
  id: string;
  patientKey?: string;
  hasPatient: boolean;
  roots: TreeNode[];
  keys: string[];
}

function patientRefOf(item: BatchItem): string | undefined {
  if (item.type === 'Patient') return item.key;
  const reference = referenceKey(item.resource.subject?.reference ?? item.resource.patient?.reference);
  return reference?.startsWith('Patient/') ? reference : undefined;
}

function parentOf(item: BatchItem, items: Map<string, BatchItem>): string | undefined {
  const candidates: unknown[] = [];
  if (item.type === 'Observation') candidates.push(item.resource.encounter?.reference);
  if (item.type === 'Encounter') candidates.push(item.resource.partOf?.reference);
  const patient = patientRefOf(item);
  if (patient && patient !== item.key) candidates.push(patient);
  for (const candidate of candidates) {
    const key = referenceKey(candidate);
    if (key && key !== item.key && items.has(key)) return key;
  }
  return undefined;
}

export function buildGroups(items: Map<string, BatchItem>): PatientGroup[] {
  const nodes = new Map<string, TreeNode>();
  for (const key of items.keys()) nodes.set(key, { key, children: [] });
  const groups = new Map<string, PatientGroup>();
  const groupFor = (item: BatchItem): PatientGroup => {
    const patientKey = patientRefOf(item);
    const id = patientKey ?? 'other';
    let group = groups.get(id);
    if (!group) {
      group = { id, patientKey, hasPatient: !!patientKey && items.has(patientKey), roots: [], keys: [] };
      groups.set(id, group);
    }
    return group;
  };
  for (const item of items.values()) {
    const group = groupFor(item);
    group.keys.push(item.key);
    const parent = parentOf(item, items);
    // A parent that sits in another group (it should not) must not hide the record.
    if (parent && patientRefOf(items.get(parent) as BatchItem) === patientRefOf(item)) {
      (nodes.get(parent) as TreeNode).children.push(nodes.get(item.key) as TreeNode);
    } else {
      group.roots.push(nodes.get(item.key) as TreeNode);
    }
  }
  const rank = (type: string) => (type === 'Patient' ? 0 : type === 'Encounter' ? 1 : 2);
  return [...groups.values()].map((group) => ({
    ...group,
    roots: group.roots.sort((a, b) => rank(items.get(a.key)?.type ?? '') - rank(items.get(b.key)?.type ?? '')),
  }));
}

/**
 * Identifies a patient of the batch as one the server already has: everything recorded for the
 * patient (encounters, observations, ...) now refers to [serverId], and the patient itself is taken
 * out, so it is not created again (a duplicate). Nothing else changes: the records keep their ids.
 *
 * @returns the keys of the records that were moved, or `undefined` when [patientKey] is no patient
 * of the batch.
 */
export function identifyPatient(
  items: Map<string, BatchItem>,
  patientKey: string,
  serverId: string,
): string[] | undefined {
  const patient = items.get(patientKey);
  if (!patient || patient.type !== 'Patient' || !/^[A-Za-z0-9-]+$/.test(serverId)) return undefined;
  const target = `Patient/${serverId}`;
  const moved: string[] = [];
  items.delete(patientKey);
  const ids = new Map([[patientKey, target]]);
  for (const item of items.values()) {
    if (!item.deps.includes(patientKey)) continue;
    item.resource = remapReferences(item.resource, ids);
    moved.push(item.key);
  }
  computeDeps(items);
  return moved;
}

export interface EditResult {
  resource?: FhirResource;
  error?: 'invalidJson' | 'notObject' | 'resourceType' | 'id';
}

/**
 * Reads the text the user wrote as the new version of [original]. The type and the id cannot
 * change: they are what the record is known by (its place in the tree, the ledger, the references
 * of the other records).
 */
export function validateEdit(original: FhirResource, text: string): EditResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { error: 'invalidJson' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { error: 'notObject' };
  const resource = parsed as FhirResource;
  if (resource.resourceType !== original.resourceType) return { error: 'resourceType' };
  if (resource.id !== original.id) return { error: 'id' };
  return { resource };
}
