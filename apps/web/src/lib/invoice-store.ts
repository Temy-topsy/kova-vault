import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export interface StoredEncryptedInvoice {
  invoiceId: string;
  ciphertext: string;
  iv: string;
  salt: string;
  metadataHashHex: string;
  createdAt: string;
  deliveryCiphertext?: string;
  deliveryIv?: string;
  deliveryHash?: string;
  deliveredAt?: string;
}

export interface EncryptedDeliveryUpdate {
  deliveryCiphertext: string;
  deliveryIv: string;
  deliveryHash: string;
}

interface GlobalStoreContainer {
  __kovaEncryptedInvoices?: Map<string, StoredEncryptedInvoice>;
  __kovaStoreLoaded?: boolean;
}

interface UpstashConfig {
  url: string;
  token: string;
}

interface UpstashResponse<T> {
  result?: T;
  error?: string;
}

const DATA_DIR = path.resolve(process.cwd(), ".data");
const STORE_FILE = path.join(DATA_DIR, "invoices.json");
const REDIS_HASH_KEY = "kovavault:invoices";

function getUpstashConfig(): UpstashConfig | null {
  const url =
    process.env.UPSTASH_REDIS_REST_URL?.trim() ||
    process.env.KV_REST_API_URL?.trim();
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN?.trim() ||
    process.env.KV_REST_API_TOKEN?.trim();

  if (!url || !token) {
    return null;
  }

  return {
    url: url.replace(/\/+$/g, ""),
    token,
  };
}

async function upstashCommand<T>(
  config: UpstashConfig,
  command: string[]
): Promise<T> {
  const response = await fetch(config.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Upstash Redis request failed with status ${response.status}.`);
  }

  const payload = (await response.json()) as UpstashResponse<T>;
  if (payload.error) {
    throw new Error(`Upstash Redis error: ${payload.error}`);
  }

  return payload.result as T;
}

function getMemoryMap(): Map<string, StoredEncryptedInvoice> {
  const container = globalThis as unknown as GlobalStoreContainer;
  if (!container.__kovaEncryptedInvoices) {
    container.__kovaEncryptedInvoices = new Map<string, StoredEncryptedInvoice>();
  }
  return container.__kovaEncryptedInvoices;
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === "string";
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
    typeof record.createdAt === "string" &&
    isOptionalString(record.deliveryCiphertext) &&
    isOptionalString(record.deliveryIv) &&
    isOptionalString(record.deliveryHash) &&
    isOptionalString(record.deliveredAt)
  );
}

function parseStoredInvoiceJson(raw: string): StoredEncryptedInvoice | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return isStoredEncryptedInvoice(parsed) ? parsed : null;
  } catch {
    return null;
  }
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
    // File does not exist yet or filesystem is read-only.
    // In-memory map remains active as a fallback.
  }
}

async function persistToDisk(map: Map<string, StoredEncryptedInvoice>): Promise<void> {
  try {
    await mkdir(DATA_DIR, { recursive: true });
    const serialized = JSON.stringify(Array.from(map.values()), null, 2);
    await writeFile(STORE_FILE, serialized, "utf8");
  } catch {
    // Gracefully fall back to in-memory storage on read-only filesystems.
  }
}

/**
 * Persists an encrypted invoice blob keyed by `invoiceId`.
 * Plaintext invoice titles and descriptions are never accepted or stored.
 */
export async function saveEncryptedInvoice(
  record: StoredEncryptedInvoice
): Promise<StoredEncryptedInvoice> {
  const normalized: StoredEncryptedInvoice = {
    invoiceId: record.invoiceId,
    ciphertext: record.ciphertext,
    iv: record.iv,
    salt: record.salt,
    metadataHashHex: record.metadataHashHex.toLowerCase(),
    createdAt: record.createdAt,
    ...(record.deliveryCiphertext !== undefined
      ? { deliveryCiphertext: record.deliveryCiphertext }
      : {}),
    ...(record.deliveryIv !== undefined ? { deliveryIv: record.deliveryIv } : {}),
    ...(record.deliveryHash !== undefined
      ? { deliveryHash: record.deliveryHash.toLowerCase() }
      : {}),
    ...(record.deliveredAt !== undefined ? { deliveredAt: record.deliveredAt } : {}),
  };

  const upstash = getUpstashConfig();
  if (upstash) {
    await upstashCommand<number>(upstash, [
      "HSET",
      REDIS_HASH_KEY,
      normalized.invoiceId,
      JSON.stringify(normalized),
    ]);
    return normalized;
  }

  await hydrateFromDisk();
  const map = getMemoryMap();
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
  const upstash = getUpstashConfig();
  if (upstash) {
    const raw = await upstashCommand<string | null>(upstash, [
      "HGET",
      REDIS_HASH_KEY,
      invoiceId,
    ]);
    return typeof raw === "string" ? parseStoredInvoiceJson(raw) : null;
  }

  await hydrateFromDisk();
  const map = getMemoryMap();
  return map.get(invoiceId) ?? null;
}

/**
 * Lists all stored encrypted invoice blobs (newest first).
 */
export async function listEncryptedInvoices(): Promise<StoredEncryptedInvoice[]> {
  const upstash = getUpstashConfig();
  if (upstash) {
    const values = await upstashCommand<string[] | null>(upstash, [
      "HVALS",
      REDIS_HASH_KEY,
    ]);
    if (!Array.isArray(values)) {
      return [];
    }
    const records: StoredEncryptedInvoice[] = [];
    for (const raw of values) {
      const parsed = parseStoredInvoiceJson(raw);
      if (parsed) {
        records.push(parsed);
      }
    }
    return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  await hydrateFromDisk();
  const map = getMemoryMap();
  return Array.from(map.values()).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
}

/**
 * Attaches an encrypted proof-of-delivery payload to an existing invoice record.
 * Plaintext deliverable URLs and handoff notes are never accepted or stored.
 */
export async function attachEncryptedDelivery(
  invoiceId: string,
  delivery: EncryptedDeliveryUpdate
): Promise<StoredEncryptedInvoice | null> {
  const existing = await getEncryptedInvoice(invoiceId);
  if (!existing) {
    return null;
  }

  const updated: StoredEncryptedInvoice = {
    ...existing,
    deliveryCiphertext: delivery.deliveryCiphertext,
    deliveryIv: delivery.deliveryIv,
    deliveryHash: delivery.deliveryHash.toLowerCase(),
    deliveredAt: new Date().toISOString(),
  };

  return saveEncryptedInvoice(updated);
}
