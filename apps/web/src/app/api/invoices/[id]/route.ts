import { NextResponse } from "next/server";
import { getEncryptedInvoice } from "@/lib/invoice-store";

interface RouteContext {
  params: Promise<{ id: string }>;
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
