import { Suspense } from "react";
import { PayInvoiceClient } from "@/components/PayInvoiceClient";

interface PayPageProps {
  params: Promise<{ id: string }>;
}

async function PayInvoiceLoader({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <PayInvoiceClient invoiceId={id} />;
}

export default function PayInvoicePage({ params }: PayPageProps) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-3xl rounded-lg border border-[#E4E4E7] bg-white p-8 text-sm text-[#52525B]">
          Loading encrypted escrow checkout...
        </div>
      }
    >
      <PayInvoiceLoader params={params} />
    </Suspense>
  );
}
