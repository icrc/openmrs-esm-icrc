/**
 * Opens the file exported by the Android app (`TransferCrypto` + `DataTransfer`).
 *
 * Layout: "OMRS" + version (1) + salt (16) + IV (12) + AES-256-GCM ciphertext with the tag at the
 * end. The key is PBKDF2-HMAC-SHA256 (60,000 iterations) of the 4-digit PIN. The plain text is a
 * gzipped FHIR `Bundle` (transaction). Everything is done with the browser's own crypto: the file
 * and the PIN never leave the page.
 */
const MAGIC = [0x4f, 0x4d, 0x52, 0x53]; // "OMRS"
const VERSION = 1;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const HEADER_BYTES = MAGIC.length + 1 + SALT_BYTES + IV_BYTES;
const ITERATIONS = 60_000;

export const PIN_LENGTH = 4;
/** The Android app refuses to import more than this. */
export const MAX_FILE_BYTES = 64 * 1024 * 1024;
const MAX_UNZIPPED_BYTES = 512 * 1024 * 1024;

export class InvalidTransferFileError extends Error {
  constructor(message = 'Not an export file') {
    super(message);
    this.name = 'InvalidTransferFileError';
  }
}

export class WrongPinError extends Error {
  constructor() {
    super('Wrong PIN');
    this.name = 'WrongPinError';
  }
}

export class UnsupportedBrowserError extends Error {
  constructor() {
    super('This browser cannot open export files');
    this.name = 'UnsupportedBrowserError';
  }
}

export function looksLikeTransferFile(bytes: Uint8Array): boolean {
  return bytes.length > HEADER_BYTES && MAGIC.every((b, i) => bytes[i] === b) && bytes[MAGIC.length] === VERSION;
}

async function decryptZipped(file: ArrayBuffer | Uint8Array, pin: string): Promise<Uint8Array> {
  const bytes = file instanceof Uint8Array ? file : new Uint8Array(file);
  if (!looksLikeTransferFile(bytes)) throw new InvalidTransferFileError();
  const saltStart = MAGIC.length + 1;
  const salt = bytes.slice(saltStart, saltStart + SALT_BYTES);
  const iv = bytes.slice(saltStart + SALT_BYTES, HEADER_BYTES);
  const sealed = bytes.slice(HEADER_BYTES);

  // Web Crypto only exists in secure contexts (https, localhost); an instance served over plain
  // http (common on a field LAN) gets the same calculation in plain JavaScript.
  return globalThis.crypto?.subtle
    ? decryptWithWebCrypto(globalThis.crypto.subtle, pin, salt, iv, sealed)
    : decryptInJs(pin, salt, iv, sealed);
}

export async function openTransferFile(file: ArrayBuffer | Uint8Array, pin: string): Promise<string> {
  return gunzip(new Uint8Array(await decryptZipped(file, pin)));
}

/**
 * Whether [pin] is the PIN of [file], without reading what is in it (the check the authentication
 * tag of the file gives). @returns `true`, or `false` for a wrong PIN.
 * @throws InvalidTransferFileError
 */
export async function pinOpens(file: ArrayBuffer | Uint8Array, pin: string): Promise<boolean> {
  try {
    await decryptZipped(file, pin);
    return true;
  } catch (e) {
    if (e instanceof WrongPinError) return false;
    throw e;
  }
}

async function decryptWithWebCrypto(
  subtle: SubtleCrypto,
  pin: string,
  salt: Uint8Array,
  iv: Uint8Array,
  sealed: Uint8Array,
): Promise<Uint8Array> {
  const material = await subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  const key = await subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: ITERATIONS },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );
  try {
    return new Uint8Array(
      await subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource, tagLength: 128 }, key, sealed as BufferSource),
    );
  } catch {
    // The tag does not check out: the PIN is wrong, or the file was damaged. The app says the same.
    throw new WrongPinError();
  }
}

async function decryptInJs(pin: string, salt: Uint8Array, iv: Uint8Array, sealed: Uint8Array): Promise<Uint8Array> {
  const [{ pbkdf2 }, { sha256 }, { gcm }] = await Promise.all([
    import('@noble/hashes/pbkdf2.js'),
    import('@noble/hashes/sha2.js'),
    import('@noble/ciphers/aes.js'),
  ]);
  const key = pbkdf2(sha256, new TextEncoder().encode(pin), salt, { c: ITERATIONS, dkLen: 32 });
  try {
    return gcm(key, iv).decrypt(sealed);
  } catch {
    throw new WrongPinError();
  }
}

async function gunzip(zipped: Uint8Array): Promise<string> {
  if (typeof DecompressionStream === 'undefined') throw new UnsupportedBrowserError();
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(zipped);
      controller.close();
    },
  });
  const reader = source
    .pipeThrough(new DecompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)
    .getReader();
  const decoder = new TextDecoder('utf-8');
  let text = '';
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_UNZIPPED_BYTES) throw new InvalidTransferFileError('File too large');
      text += decoder.decode(value, { stream: true });
    }
  } catch (e) {
    if (e instanceof InvalidTransferFileError) throw e;
    throw new InvalidTransferFileError();
  }
  return text + decoder.decode();
}
