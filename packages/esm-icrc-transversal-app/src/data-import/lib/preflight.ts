import { VISIT_TYPE_CODE_SYSTEM } from '../constants';
import { Batch, BatchItem, FhirResource, isVisit, referenceKey } from './batch';
import { Identity, ProviderCheck, GeneratedIdentifierType } from './prepare';

export interface Issue {
  level: 'error' | 'warning' | 'info';
  code:
    | 'unidentified'
    | 'locationMissing'
    | 'encounterTypeMissing'
    | 'visitTypeMissing'
    | 'patientMissing'
    | 'noIdentifierType'
    | 'providerReplaced'
    | 'missingOriginal'
    | 'alreadyOnServer';
  count: number;
  detail?: string;
  keys: string[];
}

export interface CheckApi {
  existingIds(type: string, ids: string[]): Promise<Set<string> | null>;
  restExists(kind: 'encountertype' | 'visittype', uuid: string): Promise<boolean | null>;
  canSeeProvider: ProviderCheck;
  identifierSources(): Promise<Map<string, GeneratedIdentifierType>>;
}

const SAFE_ID = /^[A-Za-z0-9-]+$/;
const CHUNK = 50;

function add(map: Map<string, Set<string>>, value: string, key: string) {
  const keys = map.get(value);
  if (keys) keys.add(key);
  else map.set(value, new Set([key]));
}

async function missingIds(api: CheckApi, type: string, ids: string[]): Promise<Set<string>> {
  const missing = new Set<string>();
  const valid = ids.filter((id) => SAFE_ID.test(id));
  for (let i = 0; i < valid.length; i += CHUNK) {
    const chunk = valid.slice(i, i + CHUNK);
    let found: Set<string> | null = null;
    try {
      found = await api.existingIds(type, chunk);
    } catch {
      found = null;
    }
    if (found) chunk.filter((id) => !found?.has(id)).forEach((id) => missing.add(id));
  }
  return missing;
}

const keysOf = (sets: Iterable<Set<string>>) => [...new Set([...sets].flatMap((s) => [...s]))];

export async function runPreflight(batch: Batch, api: CheckApi, identity: Identity): Promise<Issue[]> {
  const issues: Issue[] = [];
  const items = [...batch.items.values()];

  const unidentified = items.filter((i) => i.unidentified);
  if (unidentified.length) {
    issues.push({
      level: 'error',
      code: 'unidentified',
      count: unidentified.length,
      keys: unidentified.map((i) => i.key),
    });
  }

  // Locations the records name (a missing one is completed with the session location).
  const locations = new Map<string, Set<string>>();
  for (const item of items) {
    const refs: (string | undefined)[] = [];
    if (item.type === 'Encounter') (item.resource.location ?? []).forEach((l) => refs.push(l.location?.reference));
    if (item.type === 'Patient') {
      (item.resource.identifier ?? []).forEach((i) =>
        (i.extension ?? []).forEach((e) => refs.push(e.valueReference?.reference)),
      );
    }
    for (const ref of refs) {
      const key = referenceKey(ref);
      if (key?.startsWith('Location/')) add(locations, key.slice('Location/'.length), item.key);
    }
  }
  if (locations.size) {
    const missing = await missingIds(api, 'Location', [...locations.keys()]);
    if (missing.size) {
      issues.push({
        level: 'error',
        code: 'locationMissing',
        count: missing.size,
        detail: [...missing].slice(0, 3).join(', '),
        keys: keysOf([...missing].map((id) => locations.get(id) as Set<string>)),
      });
    }
  }

  const types = new Map<string, { kind: 'encountertype' | 'visittype'; keys: Set<string> }>();
  for (const item of items) {
    if (item.type !== 'Encounter') continue;
    for (const concept of item.resource.type ?? []) {
      for (const coding of concept.coding ?? []) {
        const visit = coding.system === VISIT_TYPE_CODE_SYSTEM;
        if (!visit && !String(coding.system ?? '').endsWith('encounter-type')) continue;
        if (typeof coding.code !== 'string' || !SAFE_ID.test(coding.code)) continue;
        const entry = types.get(coding.code) ?? {
          kind: visit ? 'visittype' : 'encountertype',
          keys: new Set<string>(),
        };
        entry.keys.add(item.key);
        types.set(coding.code, entry);
      }
    }
  }
  for (const [uuid, { kind, keys }] of types) {
    let visible: boolean | null = null;
    try {
      visible = await api.restExists(kind, uuid);
    } catch {
      visible = null;
    }
    if (visible === false) {
      issues.push({
        level: 'error',
        code: kind === 'visittype' ? 'visitTypeMissing' : 'encounterTypeMissing',
        count: keys.size,
        detail: uuid,
        keys: [...keys],
      });
    }
  }

  // Patients the records belong to that are not in the file: they have to be on the server.
  const patients = new Map<string, Set<string>>();
  for (const item of items) {
    for (const dep of refsOf(item)) {
      if (dep.startsWith('Patient/') && !batch.items.has(dep)) add(patients, dep.slice('Patient/'.length), item.key);
    }
  }
  if (patients.size) {
    const missing = await missingIds(api, 'Patient', [...patients.keys()]);
    if (missing.size) {
      issues.push({
        level: 'error',
        code: 'patientMissing',
        count: missing.size,
        detail: [...missing].slice(0, 3).join(', '),
        keys: keysOf([...missing].map((id) => patients.get(id) as Set<string>)),
      });
    }
  }

  // Patients with no identifier at all need a required type the server generates.
  const bare = items.filter(
    (i) => i.type === 'Patient' && i.method === 'POST' && !(i.resource.identifier ?? []).length,
  );
  if (bare.length) {
    let required = 0;
    try {
      required = [...(await api.identifierSources()).values()].filter((t) => t.required).length;
    } catch {
      required = 0;
    }
    if (required === 0) {
      issues.push({ level: 'error', code: 'noIdentifierType', count: bare.length, keys: bare.map((i) => i.key) });
    }
  }

  // What will be changed on the way: encounters of providers the account cannot see.
  if (identity.providerUuid) {
    const byProvider = new Map<string, Set<string>>();
    for (const item of items) {
      if (item.type !== 'Encounter' || item.method !== 'POST' || isVisit(item.resource)) continue;
      for (const p of item.resource.participant ?? []) {
        const ref: string | undefined = p.individual?.reference;
        if (
          ref?.startsWith('Practitioner/') &&
          ref !== 'Practitioner/null' &&
          ref !== `Practitioner/${identity.providerUuid}`
        ) {
          add(byProvider, ref.slice('Practitioner/'.length), item.key);
        }
      }
    }
    const replaced: Set<string>[] = [];
    for (const [uuid, keys] of byProvider) {
      let visible: boolean | null = null;
      try {
        visible = await api.canSeeProvider(uuid);
      } catch {
        visible = null;
      }
      if (visible === false) replaced.push(keys);
    }
    const keys = keysOf(replaced);
    if (keys.length) {
      issues.push({ level: 'info', code: 'providerReplaced', count: keys.length, detail: identity.providerName, keys });
    }
  }

  for (const [method, code, level] of [
    ['POST', 'alreadyOnServer', 'info'],
    ['PUT', 'missingOriginal', 'warning'],
  ] as const) {
    const byType = new Map<string, BatchItem[]>();
    items
      .filter((i) => i.method === method && !i.unidentified)
      .forEach((i) => byType.set(i.type, [...(byType.get(i.type) ?? []), i]));
    const hit: string[] = [];
    for (const [type, list] of byType) {
      const ids = list.map((i) => i.id).filter((id) => SAFE_ID.test(id));
      for (let i = 0; i < ids.length; i += CHUNK) {
        let found: Set<string> | null = null;
        try {
          found = await api.existingIds(type, ids.slice(i, i + CHUNK));
        } catch {
          found = null;
        }
        if (!found) continue;
        for (const id of ids.slice(i, i + CHUNK)) {
          if (found.has(id) === (method === 'POST')) hit.push(`${type}/${id}`);
        }
      }
    }
    if (hit.length) issues.push({ level, code, count: hit.length, keys: hit });
  }
  return issues;
}

function refsOf(item: BatchItem): string[] {
  const out: string[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object') {
      for (const [name, value] of Object.entries(node)) {
        if (name === 'reference') {
          const key = referenceKey(value);
          if (key) out.push(key);
        } else walk(value);
      }
    }
  };
  walk(item.resource);
  return out;
}
