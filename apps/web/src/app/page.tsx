import Link from "next/link";
import {
  ArrowRight,
  ExternalLink,
  Lock,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import {
  ESCROW_CONTRACT_ID,
  TEST_USDC_CONTRACT_ID,
  YIELD_VAULT_CONTRACT_ID,
  stellarExpertContractUrl,
  truncateAddress,
} from "@/lib/stellar";

const CONTRACTS = [
  { label: "ESCROW", id: ESCROW_CONTRACT_ID },
  { label: "YIELD VAULT", id: YIELD_VAULT_CONTRACT_ID },
  { label: "USDC", id: TEST_USDC_CONTRACT_ID },
] as const;

const PILLARS = [
  {
    icon: Lock,
    title: "Client-Side AES-256-GCM",
    description:
      "Invoice titles and deliverable scopes are encrypted in your browser. Only a salted SHA-256 commitment hash touches the Stellar ledger.",
  },
  {
    icon: ShieldCheck,
    title: "Gasless Soroban Escrow",
    description:
      "Transactions are wrapped in a Fee-Bump relayer so freelancers and global clients pay zero XLM gas with built-in dispute protection.",
  },
  {
    icon: TrendingUp,
    title: "4.50% APY Yield Vault",
    description:
      "Locked USDC principal routes into a modular yield vault during active work periods, splitting accrued yield cleanly on release.",
  },
] as const;

export default function HomePage() {
  return (
    <div className="space-y-8">
      <section className="rounded-lg border border-[#E4E4E7] bg-white p-8 sm:p-10">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono-tabular inline-flex items-center gap-1.5 rounded border border-[#E4E4E7] bg-[#FAFAFA] px-2.5 py-0.5 text-xs text-[#52525B]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#059669]" />
            Stellar Testnet / Protocol 30
          </span>
          <span className="font-mono-tabular rounded border border-[#E4E4E7] bg-[#FAFAFA] px-2.5 py-0.5 text-xs text-[#059669]">
            4.50% APY Vault Active
          </span>
        </div>

        <h1 className="mt-5 max-w-2xl text-3xl font-semibold tracking-tight text-[#09090B] sm:text-4xl">
          Confidential dollar invoices with yield-bearing Soroban escrow.
        </h1>
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-[#52525B] sm:text-base">
          Bill international clients in Testnet USDC without FX spreads, seed
          phrase friction, or idle escrow capital. Encrypt invoice details in
          the browser, sponsor network gas automatically, and settle instantly on
          approval.
        </p>

        <div className="mt-7 flex flex-wrap items-center gap-3">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-2 rounded-md bg-[#0F172A] px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
          >
            Open Dashboard
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/pay/1"
            className="inline-flex items-center gap-2 rounded-md border border-[#E4E4E7] bg-white px-4 py-2.5 text-sm font-medium text-[#09090B] transition-colors hover:bg-[#FAFAFA]"
          >
            View Demo Invoice
          </Link>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {PILLARS.map((pillar) => {
          const Icon = pillar.icon;
          return (
            <div
              key={pillar.title}
              className="rounded-lg border border-[#E4E4E7] bg-white p-6"
            >
              <Icon className="h-4 w-4 text-[#09090B]" />
              <h2 className="mt-3 text-sm font-semibold text-[#09090B]">
                {pillar.title}
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-[#52525B]">
                {pillar.description}
              </p>
            </div>
          );
        })}
      </section>

      <section className="rounded-lg border border-[#E4E4E7] bg-white px-6 py-4">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <span className="font-mono-tabular text-xs font-medium uppercase tracking-wider text-[#52525B]">
            Live Testnet Contracts
          </span>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            {CONTRACTS.map((item) => (
              <a
                key={item.label}
                href={stellarExpertContractUrl(item.id)}
                target="_blank"
                rel="noreferrer"
                className="font-mono-tabular inline-flex items-center gap-1.5 text-xs text-[#09090B] hover:text-[#0284C7]"
              >
                <span className="text-[#52525B]">{item.label}:</span>
                <span>{truncateAddress(item.id, 6, 5)}</span>
                <ExternalLink className="h-3 w-3 text-[#52525B]" />
              </a>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
