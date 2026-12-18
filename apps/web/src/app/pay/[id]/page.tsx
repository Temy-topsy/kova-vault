import { Suspense } from "react";
import Link from "next/link";

interface PayPageProps {
  params: Promise<{ id: string }>;
}

async function InvoiceCheckoutShell({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <p className="font-mono-tabular text-xs uppercase tracking-wider text-[#52525B]">
            Escrow Checkout
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#09090B]">
            Invoice <span className="font-mono-tabular">#{id}</span>
          </h1>
        </div>
        <span className="font-mono-tabular rounded border border-[#E4E4E7] bg-white px-2.5 py-1 text-xs font-medium text-[#D97706]">
          Awaiting Client Action
        </span>
      </div>

      <section className="rounded-lg border border-[#E4E4E7] bg-white p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-4">
          <span className="text-sm text-[#52525B]">Encrypted Metadata</span>
          <span className="font-mono-tabular text-xs text-[#059669]">
            AES-256-GCM / URL Hash Key
          </span>
        </div>
        <p className="text-sm leading-relaxed text-[#52525B]">
          This checkout route fetches the encrypted ciphertext from{" "}
          <code className="font-mono-tabular text-xs text-[#09090B]">
            /api/invoices/{id}
          </code>
          , verifies the on-chain SHA-256 commitment hash, and decrypts the
          invoice locally in the browser using{" "}
          <code className="font-mono-tabular text-xs text-[#09090B]">
            #key=...
          </code>
          .
        </p>
        <div className="pt-2">
          <Link
            href="/dashboard"
            className="text-xs font-medium text-[#09090B] underline decoration-[#E4E4E7] underline-offset-4 hover:decoration-[#09090B]"
          >
            Return to Dashboard
          </Link>
        </div>
      </section>
    </div>
  );
}

export default function PayInvoicePage({ params }: PayPageProps) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-2xl rounded-lg border border-[#E4E4E7] bg-white p-6 text-sm text-[#52525B]">
          Loading encrypted invoice checkout...
        </div>
      }
    >
      <InvoiceCheckoutShell params={params} />
    </Suspense>
  );
}
