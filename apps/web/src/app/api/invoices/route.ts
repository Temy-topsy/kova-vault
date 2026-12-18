import { NextResponse } from "next/server";
import {
  listEncryptedInvoices,
  saveEncryptedInvoice,
  type StoredEncryptedInvoice,
} from "@/lib/invoice-store";

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const HEX_64_PATTERN = /^[0-9a-fA-F]{64}$/;
const INVOICE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

interface CreateEncryptedInvoiceBody {
  invoiceId: string;
  ciphertext: string;
  iv: string;
  salt: string;
  metadataHashHex: string;
  createdAt?: string;
}

function parseCreateBody(body: unknown): CreateEncryptedInvoiceBody | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }

  const record = body as Record<string, unknown>;
  const { invoiceId, ciphertext, iv, salt, metadataHashHex, createdAt } = record;

  if (
    typeof invoiceId !== "string" ||
    !INVOICE_ID_PATTERN.test(invoiceId) ||
    typeof ciphertext !== "string" ||
    !BASE64URL_PATTERN.test(ciphertext) ||
    typeof iv !== "string" ||
    !BASE64URL_PATTERN.test(iv) ||
    typeof salt !== "string" ||
    !BASE64URL_PATTERN.test(salt) ||
    typeof metadataHashHex !== "string" ||
    !HEX_64_PATTERN.test(metadataHashHex)
  ) {
    return null;
  }

  if (createdAt !== undefined && typeof createdAt !== "string") {
    return null;
  }

  return {
    invoiceId,
    ciphertext,
    iv,
    salt,
    metadataHashHex,
    createdAt,
  };
}

export async function GET(): Promise<NextResponse> {
  const invoices = await listEncryptedInvoices();
  return NextResponse.json({ invoices });
}

export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = parseCreateBody(rawBody);
  if (!parsed) {
    return NextResponse.json(
      {
        error:
          "Invalid encrypted invoice payload. Expected invoiceId, base64url ciphertext/iv/salt, and 64-char hex metadataHashHex.",
      },
      { status: 400 }
    );
  }

  const record: StoredEncryptedInvoice = {
    invoiceId: parsed.invoiceId,
    ciphertext: parsed.ciphertext,
    iv: parsed.iv,
    salt: parsed.salt,
    metadataHashHex: parsed.metadataHashHex.toLowerCase(),
    createdAt: parsed.createdAt ?? new Date().toISOString(),
  };

  const saved = await saveEncryptedInvoice(record);
  return NextResponse.json({ invoice: saved }, { status: 201 });
}
