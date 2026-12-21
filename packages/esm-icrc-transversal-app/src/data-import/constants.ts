/** Extensions the Android app writes on `Bundle.meta` to say who exported the file. */
export const EXPORT_EXTENSION_BASE = 'http://openmrs.org/android-fhir/StructureDefinition/export-';
/** On an encounter participant: the provider who recorded it, when it is sent under another. */
export const ORIGINAL_PROVIDER_URL = 'http://openmrs.org/android-fhir/StructureDefinition/original-provider';
export const VISIT_TYPE_CODE_SYSTEM = 'http://fhir.openmrs.org/code-system/visit-type';
/** Value of the identifier the Android app saves while the real number is still to be fetched. */
export const UNSYNCED_MARKER = 'unsynced';

/** i18next writes `/` as `&#x2F;` (it expects HTML); React already escapes text, so names and ids go in as they are. */
export const RAW_TEXT = { interpolation: { escapeValue: false } };
