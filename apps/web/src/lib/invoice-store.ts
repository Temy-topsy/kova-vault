import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export interface StoredEncryptedInvoice {
  invoiceId: string;
  ciphertext: string;
  iv: string;
  salt: string;
  metadataHashHex: string;
  createdAt: string;
}

interface GlobalStoreContainer {
  __kovaEncryptedInvoices?: Map<string, StoredEncryptedInvoice>;
  __kovaStoreLoaded?: boolean;
}

const DATA_DIR = path.resolve(process.cwd(), ".data");
const STORE_FILE = path.join(DATA_DIR, "invoices.json");

function getMemoryMap(): Map<string, StoredEncryptedInvoice> {
  const container = globalThis as unknown as GlobalStoreContainer;
  if (!container.__kovaEncryptedInvoices) {
    container.__kovaEncryptedInvoices = new Map<string, StoredEncryptedInvoice>();
  }
  return container.__kovaEncryptedInvoices;
}

function isStoredEncryptedInvoice(value: unknown): value is StoredEncryptedInvoice {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.invoiceId === "string" &&
    typeof record.ciphertext === "string" &&
    typeof record.iv === "string" &&
    typeof record.salt === "string" &&
    typeof record.metadataHashHex === "string" &&
    typeof record.createdAt === "string"
  );
}

async function hydrateFromDisk(): Promise<void> {
  const container = globalThis as unknown as GlobalStoreContainer;
  if (container.__kovaStoreLoaded) {
    return;
  }
  container.__kovaStoreLoaded = true;

  try {
    const raw = await readFile(STORE_FILE, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return;
    }
    const map = getMemoryMap();
    for (const entry of parsed) {
      if (isStoredEncryptedInvoice(entry)) {
        map.set(entry.invoiceId, entry);
      }
    }
  } catch {
    // File does not exist yet or filesystem is read-only (e.g. serverless).
    // In-memory map remains active as a clean fallback.
  }
}

async function persistToDisk(map: Map<string, StoredEncryptedInvoice>): Promise<void> {
  try {
    await mkdir(DATA_DIR, { recursive: true });
    const serialized = JSON.stringify(Array.from(map.values()), null, 2);
    await writeFile(STORE_FILE, serialized, "utf8");
  } catch {
    // Gracefully fall back to in-memory storage on read-only serverless filesystems.
  }
}

/**
 * Persists an encrypted invoice blob keyed by `invoiceId`.
 * Plaintext invoice titles and descriptions are never accepted or stored.
 */
export async function saveEncryptedInvoice(
  record: StoredEncryptedInvoice
): Promise<StoredEncryptedInvoice> {
  await hydrateFromDisk();
  const map = getMemoryMap();
  const normalized: StoredEncryptedInvoice = {
    invoiceId: record.invoiceId,
    ciphertext: record.ciphertext,
    iv: record.iv,
    salt: record.salt,
    metadataHashHex: record.metadataHashHex.toLowerCase(),
    createdAt: record.createdAt,
  };
  map.set(normalized.invoiceId, normalized);
  await persistToDisk(map);
  return normalized;
}

/**
 * Retrieves an encrypted invoice blob by `invoiceId`, or `null` if not found.
 */
export async function getEncryptedInvoice(
  invoiceId: string
): Promise<StoredEncryptedInvoice | null> {
  await hydrateFromDisk();
  const map = getMemoryMap();
  return map.get(invoiceId) ?? null;
}

/**
 * Lists all stored encrypted invoice blobs (newest first).
 */
export async function listEncryptedInvoices(): Promise<StoredEncryptedInvoice[]> {
  await hydrateFromDisk();
  const map = getMemoryMap();
  return Array.from(map.values()).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
}
