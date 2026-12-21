import { fhirBaseUrl, openmrsFetch, restBaseUrl } from '@openmrs/esm-framework';
import { codedError, ErrorCode } from './errors';
import { FhirResource, SearchBundle } from './fhir';
import { GeneratedIdentifierType } from './prepare';
import { ServerError } from './retry';
import { Ledger, UploadApi } from './upload';

const JSON_HEADERS = { 'Content-Type': 'application/json', Accept: 'application/json' };

interface FetchFailure {
  message?: string;
  response?: { status?: number };
  responseBody?: {
    issue?: { diagnostics?: string; details?: { text?: string } }[];
    error?: { message?: string; detail?: string };
  };
}

const statusOf = (e: unknown) => (e as FetchFailure)?.response?.status;
const isNotFound = (e: unknown) => statusOf(e) === 404;

/** The reason the server gave, as an OperationOutcome or an OpenMRS REST error. */
function reasonOf(e: FetchFailure): string | undefined {
  const body = e.responseBody;
  const issue = body?.issue?.[0];
  const reason = issue?.diagnostics ?? issue?.details?.text ?? body?.error?.message ?? body?.error?.detail ?? e.message;
  return reason ? String(reason).slice(0, 300) : undefined;
}

/** [code] words the failure in the widget's terms, with the server's reason as its detail. */
export function toServerError(e: unknown, code?: ErrorCode): ServerError {
  if (e instanceof ServerError) return e;
  const failure = (e ?? {}) as FetchFailure;
  const status = failure.response?.status ?? 0;
  const reason = reasonOf(failure);
  if (code) return asServerError(codedError(code, reason ?? ''), status);
  if (!reason) return asServerError(codedError('uploadFailed'), status);
  return new ServerError(status && !reason.includes(String(status)) ? `${reason} (${status})` : reason, status);
}

function asServerError(e: ReturnType<typeof codedError>, status: number): ServerError {
  return new ServerError(e.message, status, e.code, e.detail);
}

function idFrom(created: Response & { data?: FhirResource }): string | undefined {
  const fromBody = created.data?.id;
  if (fromBody) return fromBody;
  const location = created.headers?.get?.('Location');
  return location?.match(/\/([A-Za-z0-9\-.]+)(?:\/_history\/[^/]+)?$/)?.[1];
}

export interface PatientSummary {
  id: string;
  name: string;
  gender?: string;
  birthDate?: string;
  identifiers: string[];
}

function summarize(p: FhirResource): PatientSummary {
  const name = p.name?.[0];
  return {
    id: p.id as string,
    name: [name?.given?.join(' '), name?.family].filter(Boolean).join(' ') || name?.text || (p.id as string),
    gender: p.gender,
    birthDate: p.birthDate,
    identifiers: (p.identifier ?? []).map((i) => i.value).filter((v): v is string => !!v),
  };
}

export async function searchPatients(text: string): Promise<PatientSummary[]> {
  const query = encodeURIComponent(text.trim());
  const found = new Map<string, PatientSummary>();
  const results = await Promise.allSettled(
    ['name', 'identifier'].map((field) =>
      openmrsFetch<SearchBundle>(`${fhirBaseUrl}/Patient?${field}=${query}&_count=20`),
    ),
  );
  if (results.every((r) => r.status === 'rejected')) throw new Error('The server could not be searched');
  for (const result of results) {
    if (result.status !== 'fulfilled') continue;
    for (const entry of result.value.data?.entry ?? []) {
      const p = entry.resource;
      if (p?.id && !found.has(p.id)) found.set(p.id, summarize(p));
    }
  }
  return [...found.values()];
}

export async function findSimilarPatients(patient: {
  family?: string;
  birthDate?: string;
  gender?: string;
}): Promise<PatientSummary[]> {
  if (!patient.family || !patient.birthDate) return [];
  const { data } = await openmrsFetch<SearchBundle>(
    `${fhirBaseUrl}/Patient?family=${encodeURIComponent(patient.family)}&birthdate=${encodeURIComponent(patient.birthDate)}&_count=5`,
  );
  return (data?.entry ?? [])
    .map((e) => e.resource)
    .filter((p): p is FhirResource => !!p?.id && (!patient.gender || !p.gender || p.gender === patient.gender))
    .map(summarize);
}

export interface ProviderSummary {
  uuid: string;
  display: string;
}

export async function searchProviders(text: string): Promise<ProviderSummary[]> {
  const { data } = await openmrsFetch<{ results?: ProviderSummary[] }>(
    `${restBaseUrl}/provider?q=${encodeURIComponent(text.trim())}&v=custom:(uuid,display)&limit=20`,
  );
  return (data?.results ?? []).filter((p) => p?.uuid);
}

interface IdentifierSourceOption {
  automaticGenerationEnabled?: boolean;
  source?: { uuid?: string };
  identifierType?: { uuid?: string; display?: string; required?: boolean };
}

export function createUploadApi(): UploadApi {
  return {
    async existingIds(type, ids) {
      try {
        const { data } = await openmrsFetch<SearchBundle>(
          `${fhirBaseUrl}/${type}?_id=${ids.join(',')}&_elements=id&_count=${Math.max(ids.length, 50)}`,
        );
        return new Set((data?.entry ?? []).map((e) => e.resource?.id).filter((id): id is string => !!id));
      } catch {
        return null;
      }
    },

    async create(resource) {
      try {
        const response = await openmrsFetch(`${fhirBaseUrl}/${resource.resourceType}`, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: resource,
        });
        return idFrom(response) ?? (resource.id as string);
      } catch (e) {
        throw toServerError(e);
      }
    },

    async update(resource) {
      try {
        await openmrsFetch(`${fhirBaseUrl}/${resource.resourceType}/${resource.id}`, {
          method: 'PUT',
          headers: JSON_HEADERS,
          body: resource,
        });
      } catch (e) {
        throw toServerError(e);
      }
    },

    async restExists(kind, uuid) {
      if (!/^[A-Za-z0-9-]+$/.test(uuid)) return null;
      try {
        await openmrsFetch(`${restBaseUrl}/${kind}/${uuid}?v=custom:(uuid)`);
        return true;
      } catch (e) {
        return isNotFound(e) ? false : null;
      }
    },

    async canSeeProvider(uuid) {
      if (!/^[A-Za-z0-9-]+$/.test(uuid)) return null;
      try {
        await openmrsFetch(`${restBaseUrl}/provider/${uuid}?v=custom:(uuid)`);
        return true;
      } catch (e) {
        return isNotFound(e) ? false : null;
      }
    },

    async identifierSources() {
      try {
        const { data } = await openmrsFetch<{ results?: IdentifierSourceOption[] }>(
          `${restBaseUrl}/idgen/autogenerationoption?v=default`,
        );
        const map = new Map<string, GeneratedIdentifierType>();
        (data?.results ?? []).forEach((r) => {
          if (r.automaticGenerationEnabled && r.source?.uuid && r.identifierType?.uuid) {
            map.set(r.identifierType.uuid, {
              source: r.source.uuid,
              display: r.identifierType.display ?? '',
              required: !!r.identifierType.required,
            });
          }
        });
        return map;
      } catch (e) {
        throw toServerError(e, 'identifierSources');
      }
    },

    async nextIdentifier(source) {
      let identifier: string | undefined;
      try {
        const { data } = await openmrsFetch<{ identifier?: string }>(
          `${restBaseUrl}/idgen/identifiersource/${source}/identifier`,
          { method: 'POST', headers: JSON_HEADERS, body: {} },
        );
        identifier = data?.identifier;
      } catch (e) {
        throw toServerError(e, 'identifierGeneration');
      }
      if (!identifier) throw asServerError(codedError('noIdentifierReturned'), 200);
      return identifier;
    },
  };
}

const LEDGER_KEY = 'icrc-data-import-ledger';
const LEDGER_MAX = 20_000;

/**
 * The ids of what was created, kept in this browser (ids only, no patient data). The server gives a
 * created record an id of its own, so after an upload the file's ids are no longer found there: this
 * is what keeps the same file from creating the patients twice, and lets an upload that stopped
 * halfway go on where it stopped.
 */
export function browserLedger(storage: Pick<Storage, 'getItem' | 'setItem'> = window.localStorage): Ledger {
  let entries: Record<string, string> = {};
  try {
    entries = JSON.parse(storage.getItem(LEDGER_KEY) ?? '{}');
  } catch {
    entries = {};
  }
  return {
    get: (key) => entries[key],
    set(key, serverId) {
      entries[key] = serverId;
      const keys = Object.keys(entries);
      if (keys.length > LEDGER_MAX) keys.slice(0, keys.length - LEDGER_MAX).forEach((k) => delete entries[k]);
      try {
        storage.setItem(LEDGER_KEY, JSON.stringify(entries));
      } catch {
        // storage full or blocked: the upload still works, only the repeat protection is lost
      }
    },
  };
}
