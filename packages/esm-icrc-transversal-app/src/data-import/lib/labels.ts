import { UNSYNCED_MARKER } from '../constants';
import { BatchItem, isVisit } from './batch';
import { CodeableConcept, FhirResource } from './fhir';

export interface Label {
  title: string;
  subtitle: string;
}

const text = (concept?: CodeableConcept): string | undefined =>
  concept?.text || concept?.coding?.find((c) => c.display)?.display;

function when(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function observationValue(r: FhirResource): string {
  if (r.valueQuantity) return [r.valueQuantity.value, r.valueQuantity.unit].filter((v) => v != null).join(' ');
  if (r.valueCodeableConcept) return text(r.valueCodeableConcept) ?? '';
  for (const value of [r.valueString, r.valueInteger, r.valueDecimal, r.valueBoolean]) {
    if (value != null) return String(value);
  }
  if (r.valueDateTime) return when(r.valueDateTime);
  return r.valueTime ?? '';
}

/** The few words `describe` writes itself, so the screen can give them in the user's language. */
export interface LabelWords {
  visit: (kind: string) => string;
  encounter: string;
  observation: string;
}

export const ENGLISH_LABELS: LabelWords = {
  visit: (kind) => `${kind} (visit)`,
  encounter: 'Encounter',
  observation: 'Observation',
};

export function describe(item: BatchItem, words: LabelWords = ENGLISH_LABELS): Label {
  const r = item.resource;
  switch (item.type) {
    case 'Patient': {
      const name = r.name?.[0];
      const title = [name?.given?.join(' '), name?.family].filter(Boolean).join(' ') || name?.text || item.id;
      const identifier = (r.identifier ?? []).map((i) => i.value).find((v) => v && v !== UNSYNCED_MARKER);
      return { title, subtitle: [r.gender, r.birthDate, identifier].filter(Boolean).join(' · ') };
    }
    case 'Encounter': {
      const kind = text(r.type?.[0]) ?? r.class?.display ?? words.encounter;
      return { title: isVisit(r) ? words.visit(kind) : kind, subtitle: when(r.period?.start) };
    }
    case 'Observation': {
      const title = text(r.code) ?? words.observation;
      return { title, subtitle: observationValue(r) || when(r.effectiveDateTime) };
    }
    default:
      return { title: item.type, subtitle: item.id };
  }
}
