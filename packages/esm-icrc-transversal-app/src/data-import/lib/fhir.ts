export interface Reference {
  reference?: string;
  type?: string;
  display?: string;
}

export interface Coding {
  system?: string;
  code?: string;
  display?: string;
}

export interface CodeableConcept {
  text?: string;
  coding?: Coding[];
}

export interface Extension {
  url: string;
  valueString?: string;
  valueReference?: Reference;
}

export interface Meta {
  tag?: Coding[];
  extension?: Extension[];
}

export interface HumanName {
  given?: string[];
  family?: string;
  text?: string;
}

export interface Identifier {
  use?: string;
  type?: CodeableConcept;
  value?: string;
  extension?: Extension[];
}

export interface Participant {
  individual?: Reference;
  extension?: Extension[];
}

export interface EncounterLocation {
  location?: Reference;
}

export interface Quantity {
  value?: number;
  unit?: string;
}

/**
 * A FHIR resource, with the fields this widget reads typed. Anything else a record holds is kept
 * as it is: the resource is sent to the server whole.
 */
export interface FhirResource {
  resourceType: string;
  id?: string;
  meta?: Meta;
  status?: string;
  name?: HumanName[];
  gender?: string;
  birthDate?: string;
  identifier?: Identifier[];
  subject?: Reference;
  patient?: Reference;
  encounter?: Reference;
  partOf?: Reference;
  participant?: Participant[];
  location?: EncounterLocation[];
  type?: CodeableConcept[];
  class?: Coding;
  period?: { start?: string; end?: string };
  code?: CodeableConcept;
  effectiveDateTime?: string;
  hasMember?: Reference[];
  valueQuantity?: Quantity;
  valueCodeableConcept?: CodeableConcept;
  valueString?: string;
  valueInteger?: number;
  valueDecimal?: number;
  valueBoolean?: boolean;
  valueDateTime?: string;
  valueTime?: string;
  [field: string]: unknown;
}

export interface BundleDocument {
  resourceType?: string;
  timestamp?: string;
  meta?: Meta;
  entry?: { resource?: FhirResource; request?: { method?: string } }[];
}

/** The part of a search answer (`Bundle`) that is read. */
export interface SearchBundle {
  entry?: { resource?: FhirResource }[];
}
