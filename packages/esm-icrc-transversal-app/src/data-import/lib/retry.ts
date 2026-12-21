import { CodedError, ErrorCode } from './errors';

/** An error from the server, with the status it answered (0: no answer at all). */
export class ServerError extends CodedError {
  constructor(
    message: string,
    readonly status: number,
    code?: ErrorCode,
    detail?: string,
  ) {
    super(message, code, detail);
    this.name = 'ServerError';
  }
}

export const statusOf = (e: unknown): number | undefined => (e instanceof ServerError ? e.status : undefined);

/**
 * Whether the same request may be sent again. A create is only repeated when the server surely did
 * not do it (429, 503): after a gateway error or a lost answer the record may exist already, and a
 * second create would be a duplicate. Everything else (reads, updates) is safe to repeat.
 */
export function canRetry(e: unknown, isCreate: boolean): boolean {
  const status = statusOf(e);
  if (status === undefined) return false; // not a server answer: a bug or a refusal of ours
  if (isCreate) return status === 429 || status === 503;
  return status === 0 || status === 429 || status >= 500;
}

export interface RetryOptions {
  attempts?: number;
  delaysMs?: number[];
  sleep?: (ms: number) => Promise<void>;
  signal?: AbortSignal;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function withRetry<T>(work: () => Promise<T>, isCreate: boolean, options: RetryOptions = {}): Promise<T> {
  const { attempts = 3, delaysMs = [500, 1500], sleep = wait, signal } = options;
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (e) {
      if (attempt >= attempts || signal?.aborted || !canRetry(e, isCreate)) throw e;
      await sleep(delaysMs[Math.min(attempt - 1, delaysMs.length - 1)] ?? 1000);
    }
  }
}
