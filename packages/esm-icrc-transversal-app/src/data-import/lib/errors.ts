export type ErrorCode =
  | 'identifyFirst'
  | 'noIdentifierType'
  | 'identifierSources'
  | 'identifierGeneration'
  | 'noIdentifierReturned'
  | 'uploadFailed';

export interface Failure {
  message: string;
  code?: ErrorCode;
  detail?: string;
}

const ENGLISH: Record<ErrorCode, (detail?: string) => string> = {
  identifyFirst: () => 'Identify this patient before uploading it',
  noIdentifierType: () =>
    'The patient has no identifier and the server has no required identifier type to generate one',
  identifierSources: (detail) => `Could not read the identifier sources: ${detail}`,
  identifierGeneration: (detail) => `Could not generate an identifier: ${detail}`,
  noIdentifierReturned: () => 'The server returned no identifier',
  uploadFailed: () => 'Upload failed',
};

export class CodedError extends Error implements Failure {
  constructor(
    message: string,
    readonly code?: ErrorCode,
    readonly detail?: string,
  ) {
    super(message);
    this.name = 'CodedError';
  }
}

export const codedError = (code: ErrorCode, detail?: string) => new CodedError(ENGLISH[code](detail), code, detail);

export function failureOf(e: unknown): Failure {
  if (e instanceof CodedError) return { message: e.message, code: e.code, detail: e.detail };
  return { message: e instanceof Error ? e.message : String(e) };
}
