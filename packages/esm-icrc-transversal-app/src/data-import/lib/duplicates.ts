import { Batch } from './batch';
import type { PatientSummary } from './api';
import { pool } from './upload';

export type SimilarFinder = (patient: {
  family?: string;
  birthDate?: string;
  gender?: string;
}) => Promise<PatientSummary[]>;

/**
 * Looks on the server for a patient who looks like each patient created in the file (family name,
 * birth date and gender). It only warns: the user decides, and a registered patient is never merged.
 *
 * @returns patient key → the patients of the server that look like it (only those with a match).
 */
export async function findDuplicates(
  batch: Batch,
  find: SimilarFinder,
  options: {
    concurrency?: number;
    signal?: AbortSignal;
    onFound?: (key: string, matches: PatientSummary[]) => void;
  } = {},
): Promise<Map<string, PatientSummary[]>> {
  const found = new Map<string, PatientSummary[]>();
  const patients = [...batch.items.values()].filter(
    (i) => i.type === 'Patient' && i.method === 'POST' && !i.unidentified,
  );
  await pool(
    patients,
    options.concurrency ?? 3,
    async (item) => {
      try {
        const matches = await find({
          family: item.resource.name?.[0]?.family,
          birthDate: item.resource.birthDate,
          gender: item.resource.gender,
        });
        if (matches.length) {
          found.set(item.key, matches);
          options.onFound?.(item.key, matches);
        }
      } catch {
        // a search that fails is no warning
      }
    },
    options.signal,
  );
  return found;
}
