import Link from "next/link";
import {
  ESCROW_CONTRACT_ID,
  TEST_USDC_CONTRACT_ID,
  YIELD_VAULT_CONTRACT_ID,
  stellarExpertContractUrl,
  truncateAddress,
} from "@/lib/stellar";

const CONTRACTS = [
  { label: "Escrow Contract", id: ESCROW_CONTRACT_ID },
  { label: "Yield Vault Contract", id: YIELD_VAULT_CONTRACT_ID },
  { label: "Testnet USDC SAC", id: TEST_USDC_CONTRACT_ID },
] as const;

export default function HomePage() {
  return (
    <div className="space-y-10">
      <section className="rounded-lg border border-[#E4E4E7] bg-white p-8">
        <p className="font-mono-tabular text-xs uppercase tracking-wider text-[#52525B]">
          Stellar Testnet / Protocol 30
        </p>
        <h1 className="mt-3 max-w-2xl text-3xl font-semibold tracking-tight text-[#09090B]">
          Confidential dollar invoices with yield-bearing escrow.
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#52525B]">
          Create AES-GCM encrypted USDC invoices, sponsor client transactions
          with zero XLM gas, accrue deterministic yield while work is underway,
          and settle instantly on approval.
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Link
            href="/dashboard"
            className="inline-flex items-center rounded-md bg-[#0F172A] px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90"
          >
            Open Freelancer Dashboard
          </Link>
          <Link
            href="/pay/demo"
            className="inline-flex items-center rounded-md border border-[#E4E4E7] bg-white px-4 py-2 text-sm font-medium text-[#09090B] transition-colors hover:bg-[#FAFAFA]"
          >
            Try Live Demo Invoice
          </Link>
        </div>
      </section>

      <section className="rounded-lg border border-[#E4E4E7] bg-white p-6">
        <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-4">
          <h2 className="text-sm font-semibold text-[#09090B]">
            Deployed Testnet Contracts
          </h2>
          <span className="font-mono-tabular text-xs text-[#059669]">
            Live on Soroban Testnet
          </span>
        </div>
        <dl className="divide-y divide-[#E4E4E7]">
          {CONTRACTS.map((item) => (
            <div
              key={item.label}
              className="flex flex-col justify-between gap-1 py-3 sm:flex-row sm:items-center"
            >
              <dt className="text-sm text-[#52525B]">{item.label}</dt>
              <dd className="font-mono-tabular text-xs text-[#09090B]">
                <a
                  href={stellarExpertContractUrl(item.id)}
                  target="_blank"
                  rel="noreferrer"
                  className="underline decoration-[#E4E4E7] underline-offset-4 hover:decoration-[#09090B]"
                >
                  {truncateAddress(item.id, 8, 8)}
                </a>
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
