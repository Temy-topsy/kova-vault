export interface InvoicePayload {
  title: string;
  description: string;
  clientLabel?: string;
  createdAt: string;
}

export interface EncryptedInvoiceBlob {
  ciphertext: string;
  iv: string;
  salt: string;
}

export interface EncryptInvoiceResult {
  blob: EncryptedInvoiceBlob;
  shareableKey: string;
  metadataHashHex: string;
  metadataHashBytes: Uint8Array;
}

export interface DeliveryPayload {
  url: string;
  notes: string;
  submittedAt: string;
}

export interface EncryptedDeliveryBlob {
  deliveryCiphertext: string;
  deliveryIv: string;
  deliveryHash: string;
}

export interface EncryptDeliveryResult {
  blob: EncryptedDeliveryBlob;
  deliveryHashBytes: Uint8Array;
}

const AES_KEY_BYTE_LENGTH = 32;
const AES_GCM_IV_BYTE_LENGTH = 12;
const SALT_BYTE_LENGTH = 16;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const HEX_64_PATTERN = /^[0-9a-fA-F]{64}$/;

function getCrypto(): Crypto {
  if (typeof globalThis.crypto === "undefined" || !globalThis.crypto.subtle) {
    throw new Error("Web Crypto API (crypto.subtle) is unavailable in this runtime.");
  }
  return globalThis.crypto;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(encoded: string): Uint8Array<ArrayBuffer> {
  if (!encoded || !BASE64URL_PATTERN.test(encoded)) {
    throw new Error("Invalid base64url encoding.");
  }

  const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const paddingLength = (4 - (base64.length % 4)) % 4;
  const padded = base64 + "=".repeat(paddingLength);

  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    throw new Error("Invalid base64url encoding.");
  }

  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function computeCommitmentHash(
  ciphertext: string,
  salt: string
): Promise<{ bytes: Uint8Array<ArrayBuffer>; hex: string }> {
  const cryptoApi = getCrypto();
  const encoded = new TextEncoder().encode(ciphertext + salt);
  const digest = await cryptoApi.subtle.digest("SHA-256", encoded);
  const bytes = new Uint8Array(digest);
  return {
    bytes,
    hex: bytesToHex(bytes),
  };
}

function isInvoicePayload(value: unknown): value is InvoicePayload {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  if (
    typeof record.title !== "string" ||
    typeof record.description !== "string" ||
    typeof record.createdAt !== "string"
  ) {
    return false;
  }
  if (
    record.clientLabel !== undefined &&
    typeof record.clientLabel !== "string"
  ) {
    return false;
  }
  return true;
}

/**
 * Encrypts an invoice payload with a fresh 256-bit AES-GCM key and computes
 * a salted SHA-256 commitment hash for on-chain Soroban storage.
 */
export async function encryptInvoice(
  payload: InvoicePayload
): Promise<EncryptInvoiceResult> {
  const cryptoApi = getCrypto();

  const key = await cryptoApi.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"]
  );

  const iv = cryptoApi.getRandomValues(new Uint8Array(AES_GCM_IV_BYTE_LENGTH));
  const saltBytes = cryptoApi.getRandomValues(new Uint8Array(SALT_BYTE_LENGTH));
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));

  const encryptedBuffer = await cryptoApi.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    plaintext
  );

  const ciphertext = toBase64Url(new Uint8Array(encryptedBuffer));
  const ivEncoded = toBase64Url(iv);
  const saltEncoded = toBase64Url(saltBytes);

  const { bytes: metadataHashBytes, hex: metadataHashHex } =
    await computeCommitmentHash(ciphertext, saltEncoded);

  const rawKeyBuffer = await cryptoApi.subtle.exportKey("raw", key);
  const shareableKey = toBase64Url(new Uint8Array(rawKeyBuffer));

  return {
    blob: {
      ciphertext,
      iv: ivEncoded,
      salt: saltEncoded,
    },
    shareableKey,
    metadataHashHex,
    metadataHashBytes,
  };
}

/**
 * Decrypts an encrypted invoice blob using the base64url AES-256-GCM key
 * from the payment URL hash fragment.
 */
export async function decryptInvoice(
  blob: EncryptedInvoiceBlob,
  shareableKey: string
): Promise<InvoicePayload> {
  const cryptoApi = getCrypto();

  let rawKeyBytes: Uint8Array<ArrayBuffer>;
  let ivBytes: Uint8Array<ArrayBuffer>;
  let ciphertextBytes: Uint8Array<ArrayBuffer>;

  try {
    rawKeyBytes = fromBase64Url(shareableKey);
    ivBytes = fromBase64Url(blob.iv);
    ciphertextBytes = fromBase64Url(blob.ciphertext);
  } catch {
    throw new Error("Failed to decrypt invoice: malformed key or ciphertext encoding.");
  }

  if (rawKeyBytes.byteLength !== AES_KEY_BYTE_LENGTH) {
    throw new Error("Failed to decrypt invoice: invalid key length.");
  }
  if (ivBytes.byteLength !== AES_GCM_IV_BYTE_LENGTH) {
    throw new Error("Failed to decrypt invoice: invalid IV length.");
  }

  let cryptoKey: CryptoKey;
  try {
    cryptoKey = await cryptoApi.subtle.importKey(
      "raw",
      rawKeyBytes,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"]
    );
  } catch {
    throw new Error("Failed to decrypt invoice: could not import decryption key.");
  }

  let decryptedBuffer: ArrayBuffer;
  try {
    decryptedBuffer = await cryptoApi.subtle.decrypt(
      { name: "AES-GCM", iv: ivBytes },
      cryptoKey,
      ciphertextBytes
    );
  } catch {
    throw new Error(
      "Failed to decrypt invoice: incorrect key or tampered ciphertext."
    );
  }

  let parsed: unknown;
  try {
    const decoded = new TextDecoder().decode(decryptedBuffer);
    parsed = JSON.parse(decoded);
  } catch {
    throw new Error("Failed to decrypt invoice: decrypted payload is not valid JSON.");
  }

  if (!isInvoicePayload(parsed)) {
    throw new Error("Failed to decrypt invoice: payload schema is invalid.");
  }

  return parsed;
}

/**
 * Recomputes SHA-256(ciphertext + salt) and compares it against the on-chain
 * commitment hash hex string.
 */
export async function verifyCommitmentHash(
  blob: EncryptedInvoiceBlob,
  expectedHashHex: string
): Promise<boolean> {
  if (!HEX_64_PATTERN.test(expectedHashHex)) {
    return false;
  }

  const { hex } = await computeCommitmentHash(blob.ciphertext, blob.salt);
  return constantTimeEqual(hex, expectedHashHex.toLowerCase());
}

/**
 * Builds the shareable client payment link with the decryption key in the URL
 * hash fragment so the key is never sent to the server.
 */
export function buildPaymentUrl(
  baseUrl: string,
  invoiceId: string,
  shareableKey: string
): string {
  const normalizedBase = baseUrl.replace(/\/+$/g, "");
  return `${normalizedBase}/pay/${encodeURIComponent(invoiceId)}#key=${shareableKey}`;
}

/**
 * Safely parses `#key=...` from `window.location.hash` or a full URL string.
 * Returns the validated base64url 256-bit key, or `null` if missing/invalid.
 */
export function extractKeyFromHash(urlHash: string): string | null {
  if (!urlHash) {
    return null;
  }

  const hashIndex = urlHash.indexOf("#");
  const fragment = hashIndex >= 0 ? urlHash.slice(hashIndex + 1) : urlHash;
  if (!fragment) {
    return null;
  }

  const params = new URLSearchParams(fragment);
  const key = params.get("key");
  if (!key || !BASE64URL_PATTERN.test(key)) {
    return null;
  }

  try {
    const decoded = fromBase64Url(key);
    if (decoded.byteLength !== AES_KEY_BYTE_LENGTH) {
      return null;
    }
  } catch {
    return null;
  }

  return key;
}

function isDeliveryPayload(value: unknown): value is DeliveryPayload {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.url === "string" &&
    typeof record.notes === "string" &&
    typeof record.submittedAt === "string"
  );
}

async function computeDeliveryHash(
  deliveryCiphertext: string,
  deliveryIv: string
): Promise<{ bytes: Uint8Array<ArrayBuffer>; hex: string }> {
  const cryptoApi = getCrypto();
  const encoded = new TextEncoder().encode(deliveryCiphertext + deliveryIv);
  const digest = await cryptoApi.subtle.digest("SHA-256", encoded);
  const bytes = new Uint8Array(digest);
  return {
    bytes,
    hex: bytesToHex(bytes),
  };
}

/**
 * Encrypts a proof-of-delivery payload with the invoice's existing 256-bit
 * AES-GCM key using a fresh random 96-bit IV, and computes the SHA-256
 * delivery commitment hash for on-chain Soroban storage.
 */
export async function encryptDelivery(
  payload: DeliveryPayload,
  shareableKey: string
): Promise<EncryptDeliveryResult> {
  const cryptoApi = getCrypto();

  let rawKeyBytes: Uint8Array<ArrayBuffer>;
  try {
    rawKeyBytes = fromBase64Url(shareableKey);
  } catch {
    throw new Error("Failed to encrypt delivery: malformed encryption key.");
  }

  if (rawKeyBytes.byteLength !== AES_KEY_BYTE_LENGTH) {
    throw new Error("Failed to encrypt delivery: invalid key length.");
  }

  const cryptoKey = await cryptoApi.subtle.importKey(
    "raw",
    rawKeyBytes,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"]
  );

  // Always generate a fresh 12-byte IV so AES-GCM nonces are never reused.
  const iv = cryptoApi.getRandomValues(new Uint8Array(AES_GCM_IV_BYTE_LENGTH));
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encryptedBuffer = await cryptoApi.subtle.encrypt(
    { name: "AES-GCM", iv },
    cryptoKey,
    plaintext
  );

  const deliveryCiphertext = toBase64Url(new Uint8Array(encryptedBuffer));
  const deliveryIv = toBase64Url(iv);
  const { bytes: deliveryHashBytes, hex: deliveryHash } =
    await computeDeliveryHash(deliveryCiphertext, deliveryIv);

  return {
    blob: {
      deliveryCiphertext,
      deliveryIv,
      deliveryHash,
    },
    deliveryHashBytes,
  };
}

/**
 * Decrypts an encrypted delivery blob using the invoice's `#key=` AES-256-GCM key.
 */
export async function decryptDelivery(
  blob: EncryptedDeliveryBlob,
  shareableKey: string
): Promise<DeliveryPayload> {
  const cryptoApi = getCrypto();

  let rawKeyBytes: Uint8Array<ArrayBuffer>;
  let ivBytes: Uint8Array<ArrayBuffer>;
  let ciphertextBytes: Uint8Array<ArrayBuffer>;

  try {
    rawKeyBytes = fromBase64Url(shareableKey);
    ivBytes = fromBase64Url(blob.deliveryIv);
    ciphertextBytes = fromBase64Url(blob.deliveryCiphertext);
  } catch {
    throw new Error("Failed to decrypt delivery: malformed key or ciphertext encoding.");
  }

  if (rawKeyBytes.byteLength !== AES_KEY_BYTE_LENGTH) {
    throw new Error("Failed to decrypt delivery: invalid key length.");
  }
  if (ivBytes.byteLength !== AES_GCM_IV_BYTE_LENGTH) {
    throw new Error("Failed to decrypt delivery: invalid IV length.");
  }

  let cryptoKey: CryptoKey;
  try {
    cryptoKey = await cryptoApi.subtle.importKey(
      "raw",
      rawKeyBytes,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"]
    );
  } catch {
    throw new Error("Failed to decrypt delivery: could not import decryption key.");
  }

  let decryptedBuffer: ArrayBuffer;
  try {
    decryptedBuffer = await cryptoApi.subtle.decrypt(
      { name: "AES-GCM", iv: ivBytes },
      cryptoKey,
      ciphertextBytes
    );
  } catch {
    throw new Error("Failed to decrypt delivery: incorrect key or tampered ciphertext.");
  }

  let parsed: unknown;
  try {
    const decoded = new TextDecoder().decode(decryptedBuffer);
    parsed = JSON.parse(decoded);
  } catch {
    throw new Error("Failed to decrypt delivery: decrypted payload is not valid JSON.");
  }

  if (!isDeliveryPayload(parsed)) {
    throw new Error("Failed to decrypt delivery: payload schema is invalid.");
  }

  return parsed;
}

/**
 * Recomputes SHA-256(deliveryCiphertext + deliveryIv) and compares it against
 * the on-chain `delivery_hash` hex string.
 */
export async function verifyDeliveryHash(
  blob: EncryptedDeliveryBlob,
  expectedHashHex: string
): Promise<boolean> {
  if (!HEX_64_PATTERN.test(expectedHashHex)) {
    return false;
  }

  const { hex } = await computeDeliveryHash(blob.deliveryCiphertext, blob.deliveryIv);
  return constantTimeEqual(hex, expectedHashHex.toLowerCase());
}
