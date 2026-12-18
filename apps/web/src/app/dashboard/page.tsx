import Link from "next/link";

const KPI_CARDS = [
  { label: "Total Locked Escrow", value: "$0.00", accent: "text-[#0284C7]" },
  { label: "Accrued Yield (4.50% APY)", value: "+$0.00", accent: "text-[#059669]" },
  { label: "Released Payouts", value: "$0.00", accent: "text-[#09090B]" },
] as const;

export default function DashboardPage() {
  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 border-b border-[#E4E4E7] pb-6 sm:flex-row sm:items-center">
        <div>
          <p className="font-mono-tabular text-xs uppercase tracking-wider text-[#52525B]">
            Freelancer Ledger
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#09090B]">
            Invoices &amp; Escrow Yield
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <span className="rounded-md border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#52525B]">
            Faucet API Ready (/api/faucet)
          </span>
          <Link
            href="/pay/demo"
            className="rounded-md bg-[#0F172A] px-3.5 py-2 text-xs font-medium text-white transition-opacity hover:opacity-90"
          >
            Preview Checkout
          </Link>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {KPI_CARDS.map((card) => (
          <div
            key={card.label}
            className="rounded-lg border border-[#E4E4E7] bg-white p-5"
          >
            <p className="text-xs font-medium text-[#52525B]">{card.label}</p>
            <p className={`font-mono-tabular mt-2 text-2xl font-semibold ${card.accent}`}>
              {card.value}
            </p>
          </div>
        ))}
      </div>

      <section className="rounded-lg border border-[#E4E4E7] bg-white">
        <div className="flex items-center justify-between border-b border-[#E4E4E7] px-5 py-4">
          <h2 className="text-sm font-semibold text-[#09090B]">Invoice Ledger</h2>
          <span className="font-mono-tabular text-xs text-[#52525B]">
            Phase 3 UI wiring pending
          </span>
        </div>
        <div className="p-8 text-center text-sm text-[#52525B]">
          Passkey authentication, encrypted invoice creation, and live Soroban
          ledger polling will be wired here in Phase 3.
        </div>
      </section>
    </div>
  );
}
