import { Batch, BatchItem, dependencyLayers, FhirResource, remapReferences, withDependencies } from './batch';
import {
  GeneratedIdentifierType,
  Identity,
  IdentifierSources,
  ProviderCheck,
  resolveIdentifiers,
  withSessionLocation,
  withVisibleProvider,
} from './prepare';
import { codedError, Failure, failureOf } from './errors';
import { CheckApi } from './preflight';
import { RetryOptions, withRetry } from './retry';

export type ItemStatus =
  | { state: 'pending' }
  | { state: 'uploading' }
  /** Sent, or sent by an earlier upload of the same file. */
  | { state: 'done'; serverId?: string }
  /** Created by an earlier upload (it is on the server): nothing to send. */
  | { state: 'exists' }
  | ({ state: 'failed' } & Failure)
  /** Not sent, because what it refers to could not be sent. */
  | { state: 'blocked'; by: string }
  /** An edit of a record the server does not have: it cannot be applied. */
  | { state: 'missing-original' };

export const isSettled = (s: ItemStatus) =>
  s.state === 'done' || s.state === 'exists' || s.state === 'missing-original';
const isBad = (s: ItemStatus) => s.state === 'failed' || s.state === 'blocked' || s.state === 'missing-original';

export interface UploadApi extends CheckApi {
  /** The ids of those that are on the server, `null` when it cannot be told. */
  existingIds(type: string, ids: string[]): Promise<Set<string> | null>;
  create(resource: FhirResource): Promise<string>;
  update(resource: FhirResource): Promise<void>;
  canSeeProvider: ProviderCheck;
  identifierSources(): Promise<Map<string, GeneratedIdentifierType>>;
  nextIdentifier(sourceUuid: string): Promise<string>;
}

/** What is remembered of earlier uploads (ids only), so a file can be sent again safely. */
export interface Ledger {
  get(key: string): string | undefined;
  set(key: string, serverId: string): void;
}

export interface UploadRun {
  batch: Batch;
  keys: Iterable<string>;
  status(key: string): ItemStatus;
  setStatus(key: string, status: ItemStatus): void;
  /** The record was changed on the way (identifiers, provider): keep it so a retry resends it as is. */
  replace(key: string, resource: FhirResource): void;
  api: UploadApi;
  identity: Identity;
  ledger: Ledger;
  /** Where a created record went (`Patient/old` → `Patient/new`); lives as long as the batch. */
  ids: Map<string, string>;
  concurrency?: number;
  signal?: AbortSignal;
  retry?: RetryOptions;
}

const CHUNK = 50;

/**
 * Sends [keys] (and what they need from the batch) the way the device does: what a record refers to
 * goes first; patients get the identifiers the server generates; an encounter whose provider the
 * account cannot see is sent under the account's own. What the server already has is not sent
 * again, and a record whose dependency failed is not sent at all.
 */
export async function runUpload(run: UploadRun): Promise<void> {
  const { batch, status, setStatus, signal } = run;
  const todo = new Set<string>();
  for (const key of withDependencies(batch.items, run.keys)) {
    const s = status(key);
    if (!isSettled(s)) {
      todo.add(key);
      if (s.state === 'failed' || s.state === 'blocked') setStatus(key, { state: 'pending' });
    }
  }

  for (const key of [...todo]) {
    const item = batch.items.get(key) as BatchItem;
    const known = item.method === 'POST' ? run.ledger.get(key) : undefined;
    if (known) {
      if (known !== item.id) run.ids.set(key, `${item.type}/${known}`);
      setStatus(key, { state: 'done', serverId: known });
      todo.delete(key);
    }
  }
  await checkExistence(run, todo);

  const retryOptions: RetryOptions = { signal, ...run.retry };
  let sources: Promise<Map<string, GeneratedIdentifierType>> | undefined;
  const generated = () => (sources ??= run.api.identifierSources());
  const identifierSources: IdentifierSources = {
    typeOf: async (type) => (await generated()).get(type),
    requiredTypes: async () => [...(await generated()).values()].filter((t) => t.required),
    // a number that was generated is used up: only repeated when the server surely did not do it
    next: (source) => withRetry(() => run.api.nextIdentifier(source), true, retryOptions),
  };
  const providerChecks = new Map<string, Promise<boolean | null>>();
  const canSee: ProviderCheck = (uuid) => {
    let check = providerChecks.get(uuid);
    if (!check) providerChecks.set(uuid, (check = run.api.canSeeProvider(uuid).catch(() => null)));
    return check;
  };

  const sendOne = async (key: string) => {
    const item = batch.items.get(key) as BatchItem;
    const blocker = item.deps.find((d) => isBad(status(d)));
    if (blocker) return setStatus(key, { state: 'blocked', by: blocker });
    if (item.unidentified) {
      return setStatus(key, { state: 'failed', ...failureOf(codedError('identifyFirst')) });
    }
    setStatus(key, { state: 'uploading' });
    try {
      let resource = remapReferences(item.resource, run.ids);
      if (item.type === 'Patient' && item.method === 'POST') {
        resource = (await resolveIdentifiers(resource, identifierSources, run.identity.location)) ?? resource;
      }
      if (item.type === 'Encounter') {
        resource = withSessionLocation(resource, run.identity.location) ?? resource;
        // The device only looks at the provider of encounters it has still to create.
        const providers = item.method === 'POST' ? canSee : async () => null;
        resource = (await withVisibleProvider(resource, run.identity, providers)) ?? resource;
      }
      if (resource !== item.resource) run.replace(key, resource);
      if (item.method === 'POST') {
        const serverId = await withRetry(() => run.api.create(resource), true, retryOptions);
        if (serverId !== item.id) run.ids.set(key, `${item.type}/${serverId}`);
        run.ledger.set(key, serverId);
        setStatus(key, { state: 'done', serverId });
      } else {
        await withRetry(() => run.api.update(resource), false, retryOptions);
        setStatus(key, { state: 'done' });
      }
    } catch (e) {
      setStatus(key, { state: 'failed', ...failureOf(e) });
    }
  };

  for (const layer of dependencyLayers(batch.items, todo)) {
    if (signal?.aborted) break;
    await pool(layer, run.concurrency ?? 4, sendOne, signal);
  }
}

async function checkExistence(run: UploadRun, todo: Set<string>) {
  const byType = new Map<string, BatchItem[]>();
  for (const key of todo) {
    const item = run.batch.items.get(key) as BatchItem;
    byType.set(item.type, [...(byType.get(item.type) ?? []), item]);
  }
  for (const [type, items] of byType) {
    const valid = items.filter((i) => /^[A-Za-z0-9-]+$/.test(i.id));
    for (let i = 0; i < valid.length; i += CHUNK) {
      if (run.signal?.aborted) return;
      const chunk = valid.slice(i, i + CHUNK);
      let found: Set<string> | null = null;
      try {
        found = await run.api.existingIds(
          type,
          chunk.map((c) => c.id),
        );
      } catch {
        found = null;
      }
      if (!found) continue; // cannot be told: the server will answer for each record
      for (const item of chunk) {
        const there = found.has(item.id);
        if (item.method === 'POST' && there) {
          run.setStatus(item.key, { state: 'exists' });
          todo.delete(item.key);
        } else if (item.method === 'PUT' && !there) {
          run.setStatus(item.key, { state: 'missing-original' });
          todo.delete(item.key);
        }
      }
    }
  }
}

export async function pool<T>(list: T[], size: number, work: (item: T) => Promise<void>, signal?: AbortSignal) {
  let next = 0;
  const worker = async () => {
    while (next < list.length && !signal?.aborted) await work(list[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(size, list.length) }, worker));
}
