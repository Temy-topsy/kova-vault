import { NextResponse } from "next/server";
import {
  attachEncryptedDelivery,
  getEncryptedInvoice,
} from "@/lib/invoice-store";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const HEX_64_PATTERN = /^[0-9a-fA-F]{64}$/;
const MAX_CIPHERTEXT_LENGTH = 131_072;

interface PatchDeliveryBody {
  deliveryCiphertext: string;
  deliveryIv: string;
  deliveryHash: string;
}

function parsePatchDeliveryBody(body: unknown): PatchDeliveryBody | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }

  const record = body as Record<string, unknown>;
  const { deliveryCiphertext, deliveryIv, deliveryHash } = record;

  if (
    typeof deliveryCiphertext !== "string" ||
    deliveryCiphertext.length === 0 ||
    deliveryCiphertext.length > MAX_CIPHERTEXT_LENGTH ||
    !BASE64URL_PATTERN.test(deliveryCiphertext)
  ) {
    return null;
  }

  if (
    typeof deliveryIv !== "string" ||
    deliveryIv.length === 0 ||
    deliveryIv.length > 64 ||
    !BASE64URL_PATTERN.test(deliveryIv)
  ) {
    return null;
  }

  if (typeof deliveryHash !== "string" || !HEX_64_PATTERN.test(deliveryHash)) {
    return null;
  }

  return {
    deliveryCiphertext,
    deliveryIv,
    deliveryHash: deliveryHash.toLowerCase(),
  };
}

export async function GET(
  _request: Request,
  context: RouteContext
): Promise<NextResponse> {
  const { id } = await context.params;
  if (!id || id.length > 64) {
    return NextResponse.json({ error: "Invalid invoice ID." }, { status: 400 });
  }

  const invoice = await getEncryptedInvoice(id);
  if (!invoice) {
    return NextResponse.json(
      { error: "Encrypted invoice not found." },
      { status: 404 }
    );
  }

  return NextResponse.json({ invoice });
}

export async function PATCH(
  request: Request,
  context: RouteContext
): Promise<NextResponse> {
  const { id } = await context.params;
  if (!id || id.length > 64) {
    return NextResponse.json({ error: "Invalid invoice ID." }, { status: 400 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = parsePatchDeliveryBody(rawBody);
  if (!parsed) {
    return NextResponse.json(
      {
        error:
          "Invalid delivery payload. Expected base64url { deliveryCiphertext, deliveryIv } and 64-char hex deliveryHash.",
      },
      { status: 400 }
    );
  }

  try {
    const updated = await attachEncryptedDelivery(id, parsed);
    if (!updated) {
      return NextResponse.json(
        { error: "Encrypted invoice not found." },
        { status: 404 }
      );
    }

    return NextResponse.json({ invoice: updated });
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to persist encrypted delivery payload.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
