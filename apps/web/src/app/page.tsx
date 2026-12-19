import Image from "next/image";
import Link from "next/link";
import {
  ShieldCheck,
  TrendingUp,
  Zap,
  ArrowUpRight,
} from "lucide-react";
import {
  ESCROW_CONTRACT_ID,
  TEST_USDC_CONTRACT_ID,
  YIELD_VAULT_CONTRACT_ID,
  stellarExpertContractUrl,
  truncateAddress,
} from "@/lib/stellar";

function DualSlashMark({
  firstColor = "#1F3D33",
  secondColor = "#806172",
}: {
  firstColor?: string;
  secondColor?: string;
}) {
  return (
    <svg
      width="22"
      height="14"
      viewBox="0 0 22 14"
      aria-hidden="true"
    >
      <polygon points="4,14 9,0 13,0 8,14" fill={firstColor} />
      <polygon points="12,14 17,0 21,0 16,14" fill={secondColor} />
    </svg>
  );
}

const BENTO_CARDS = [
  {
    id: "private",
    slashFirst: "#1F3D33",
    slashSecond: "#806172",
    title: "PRIVATE BY DEFAULT.",
    description:
      "Invoice details are encrypted in your browser with AES-256-GCM. Only you and your client can read them.",
    mobileSticky: "top-16 -rotate-[1.2deg]",
    bandBg: "bg-[#1F3D33]",
  },
  {
    id: "yield",
    slashFirst: "#0B0F0D",
    slashSecond: "#1F3D33",
    title: "GASLESS & 4.50% APY.",
    description:
      "Zero XLM gas fees for anyone. Locked USDC earns deterministic 4.50% APY yield while work is underway.",
    mobileSticky: "top-24 rotate-[1.2deg]",
    bandBg: "bg-[#A8E6C1]",
  },
  {
    id: "disputes",
    slashFirst: "#806172",
    slashSecond: "#0B0F0D",
    title: "FAIR 2-OF-3 DISPUTES.",
    description:
      "Client approves to release payouts instantly. If anything goes wrong, a neutral arbiter settles it on-chain.",
    mobileSticky: "top-32 -rotate-[0.6deg]",
    bandBg: "bg-[#806172]",
  },
] as const;

const STEPS = [
  {
    number: "01",
    title: "Connect",
    description: "Sign in with Freighter or a 1-click local Testnet key.",
  },
  {
    number: "02",
    title: "Encrypt & send",
    description: "Lock invoice details locally and share the private #key= link.",
  },
  {
    number: "03",
    title: "Fund escrow",
    description: "Client deposits USDC with zero gas. Vault yield starts accruing.",
  },
  {
    number: "04",
    title: "Release",
    description: "Approve delivery and settle principal plus yield in seconds.",
  },
] as const;

const CONTRACTS = [
  { label: "Escrow", id: ESCROW_CONTRACT_ID },
  { label: "Yield Vault", id: YIELD_VAULT_CONTRACT_ID },
  { label: "Testnet USDC", id: TEST_USDC_CONTRACT_ID },
] as const;

function VaultCenterpiece({ compact = false }: { compact?: boolean }) {
  const sizeClass = compact
    ? "h-[220px] w-[220px]"
    : "h-[280px] w-[280px] sm:h-[340px] sm:w-[340px] lg:h-[440px] lg:w-[440px]";
  const logoSize = compact ? 104 : 184;

  return (
    <div
      className={`relative flex shrink-0 items-center justify-center ${sizeClass}`}
    >
      {!compact && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-6 rounded-full opacity-70 blur-3xl"
          style={{
            background:
              "radial-gradient(circle at 48% 44%, rgba(31, 61, 51, 0.72) 0%, rgba(128, 97, 114, 0.24) 55%, transparent 78%)",
          }}
        />
      )}

      <svg
        viewBox="0 0 480 480"
        className="relative h-full w-full"
        role="img"
        aria-label="KovaVault layered vault emblem"
      >
        <defs>
          <linearGradient
            id="kv-hex-outer"
            x1="80"
            y1="60"
            x2="400"
            y2="420"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#A8E6C1" stopOpacity="0.45" />
            <stop offset="50%" stopColor="#1F3D33" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#806172" stopOpacity="0.45" />
          </linearGradient>
          <linearGradient
            id="kv-hex-fill"
            x1="120"
            y1="80"
            x2="360"
            y2="400"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#1F3D33" stopOpacity="0.42" />
            <stop offset="100%" stopColor="#0B0F0D" stopOpacity="0.88" />
          </linearGradient>
          <radialGradient id="kv-plum-orb" cx="35%" cy="30%" r="70%">
            <stop offset="0%" stopColor="#E7C8DA" />
            <stop offset="55%" stopColor="#806172" />
            <stop offset="100%" stopColor="#2B1E26" />
          </radialGradient>
        </defs>

        <ellipse
          cx="240"
          cy="240"
          rx="222"
          ry="104"
          transform="rotate(-24 240 240)"
          fill="none"
          stroke="#A8E6C1"
          strokeOpacity="0.16"
          strokeWidth="1.2"
        />
        <ellipse
          cx="240"
          cy="240"
          rx="208"
          ry="84"
          transform="rotate(28 240 240)"
          fill="none"
          stroke="#806172"
          strokeOpacity="0.22"
          strokeWidth="1.1"
        />

        <polygon
          points="240,56 400,148 400,332 240,424 80,332 80,148"
          fill="url(#kv-hex-fill)"
          stroke="url(#kv-hex-outer)"
          strokeWidth="1.8"
        />
        <polygon
          points="240,94 367,167 367,313 240,386 113,313 113,167"
          fill="#101B17"
          fillOpacity="0.72"
          stroke="#A8E6C1"
          strokeOpacity="0.24"
          strokeWidth="1.3"
        />
        <polygon
          points="240,132 334,186 334,294 240,348 146,294 146,186"
          fill="#0B0F0D"
          fillOpacity="0.86"
          stroke="#1F3D33"
          strokeWidth="1.5"
        />

        <circle cx="406" cy="118" r="9" fill="url(#kv-plum-orb)" />
        <circle cx="72" cy="316" r="8" fill="url(#kv-plum-orb)" />
      </svg>

      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <Image
          src="/brand/kovavault-logo.png"
          alt="KovaVault logo"
          width={logoSize}
          height={logoSize}
          priority={!compact}
          className={
            compact
              ? "h-[104px] w-[104px] object-contain mix-blend-lighten"
              : "h-[126px] w-[126px] object-contain mix-blend-lighten sm:h-[148px] sm:w-[148px] lg:h-[184px] lg:w-[184px]"
          }
        />
      </div>
    </div>
  );
}

export default function HomePage() {
  return (
    <div className="min-h-screen bg-[#0B0F0D] text-[#F8FAF9] selection:bg-[#A8E6C1] selection:text-[#0B0F0D]">
      {/* Band 1: Obsidian Hero */}
      <div className="relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-28 -bottom-24 h-[420px] w-[520px] rounded-full opacity-60 blur-3xl"
          style={{
            background:
              "radial-gradient(circle at 65% 65%, rgba(128, 97, 114, 0.55) 0%, rgba(31, 61, 51, 0.42) 45%, transparent 72%)",
          }}
        />
        <svg
          aria-hidden="true"
          viewBox="0 0 500 320"
          className="pointer-events-none absolute right-0 bottom-0 h-[200px] w-[320px] opacity-75 sm:h-[280px] sm:w-[440px]"
        >
          <defs>
            <linearGradient
              id="kv-corner-arc"
              x1="120"
              y1="320"
              x2="500"
              y2="80"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#1F3D33" stopOpacity="0.2" />
              <stop offset="55%" stopColor="#806172" stopOpacity="0.48" />
              <stop offset="100%" stopColor="#C9A8BB" stopOpacity="0.22" />
            </linearGradient>
          </defs>
          <path
            d="M140,320 C190,190 320,120 500,110 L500,320 Z"
            fill="url(#kv-corner-arc)"
          />
          <path
            d="M140,320 C190,190 320,120 500,110"
            fill="none"
            stroke="#C9A8BB"
            strokeOpacity="0.35"
            strokeWidth="1.5"
          />
          <path
            d="M210,320 C260,220 370,165 500,160"
            fill="none"
            stroke="#A8E6C1"
            strokeOpacity="0.18"
            strokeWidth="1"
          />
        </svg>

        <header className="relative z-10 mx-auto flex h-20 max-w-[1200px] items-center gap-4 px-6 lg:px-12">
          <Link href="/" className="flex items-center gap-2.5">
            <img
              src="/brand/kovavault-mark.svg"
              alt="KovaVault"
              width={28}
              height={28}
              className="h-7 w-7"
            />
            <span className="font-display text-[19px] font-bold tracking-tight">
              <span className="text-[#F8FAF9]">Kova</span>
              <span className="text-[#A8E6C1]">Vault</span>
            </span>
          </Link>

          <span className="flex-1" />

          <nav className="hidden items-center gap-8 text-sm text-[#9AA9A2] md:flex">
            <a
              href="#product"
              className="transition-colors hover:text-[#F8FAF9]"
            >
              Product
            </a>
            <a href="#how" className="transition-colors hover:text-[#F8FAF9]">
              How it works
            </a>
            <a
              href="#contracts"
              className="transition-colors hover:text-[#F8FAF9]"
            >
              Contracts
            </a>
          </nav>

          <Link
            href="/dashboard"
            className="inline-flex min-h-[42px] items-center justify-center rounded-full bg-[#A8E6C1] px-5 text-sm font-semibold text-[#0B0F0D] transition-opacity hover:opacity-90"
          >
            Get started
          </Link>
        </header>

        <section className="relative z-10 mx-auto grid max-w-[1200px] grid-cols-1 items-center gap-12 px-6 pt-12 pb-16 lg:grid-cols-[1.08fr_0.92fr] lg:gap-12 lg:px-12 lg:py-24">
          <div>
            <h1 className="font-display mb-5 text-[40px] leading-[1.06] font-bold tracking-[-0.03em] text-[#F8FAF9] sm:text-[52px] lg:text-[62px] lg:leading-[1.04]">
              Your money works.
              <br />
              Your contracts stay{" "}
              <span className="text-[#C9A8BB]">private.</span>
            </h1>

            <p className="mb-9 max-w-[430px] text-[17px] leading-[1.6] text-[#9AA9A2] lg:text-[19px]">
              Private invoices. Gasless escrow. Yield while you wait.
            </p>

            <div className="flex flex-col gap-3.5 sm:flex-row">
              <Link
                href="/dashboard"
                className="inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-full bg-[#A8E6C1] px-7 text-[15px] font-semibold text-[#0B0F0D] transition-opacity hover:opacity-90 sm:w-auto"
              >
                Open Dashboard →
              </Link>
              <Link
                href="/pay/1"
                className="inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-full border border-[#F8FAF9]/25 bg-transparent px-7 text-[15px] font-semibold text-[#F8FAF9] transition-colors hover:border-[#A8E6C1]/60 hover:bg-[#111917] sm:w-auto"
              >
                View Demo Invoice
              </Link>
            </div>

            <div className="mt-12 flex flex-wrap items-center gap-x-6 gap-y-3 text-[13px] text-[#C5D1CB]">
              <span className="inline-flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#A8E6C1]" />
                Verified on Stellar Testnet
              </span>
              <span className="hidden h-3.5 w-px bg-[#25322C] sm:inline-block" />
              <span className="font-mono-tabular inline-flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-[#9AA9A2]" />
                4.50% APY
              </span>
              <span className="hidden h-3.5 w-px bg-[#25322C] sm:inline-block" />
              <span className="inline-flex items-center gap-2">
                <Zap className="h-4 w-4 text-[#9AA9A2]" />
                Gasless Transactions
              </span>
            </div>
          </div>

          <div className="relative flex items-center justify-center">
            <VaultCenterpiece />
          </div>
        </section>
      </div>

      {/* Band 2: Paper Contrast Workspace (3-Col Bento on Desktop, Sticky Stacked Deck on Mobile) */}
      <div className="bg-[#F8FAF9] text-[#0B0F0D]">
        <section
          id="product"
          className="mx-auto max-w-[1200px] px-6 py-16 lg:px-12 lg:py-28"
        >
          <div className="mb-10 max-w-[540px] lg:mb-14">
            <p className="text-[11px] font-semibold tracking-[0.12em] uppercase text-[#1F3D33]">
              Product
            </p>
            <h2 className="font-display mt-3 text-[32px] leading-[1.12] font-bold tracking-[-0.03em] text-[#0B0F0D] lg:text-[42px] lg:leading-[1.08]">
              Everything a serious invoice needs.
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-6 pb-8 lg:grid-cols-3 lg:gap-7 lg:pb-0">
            {BENTO_CARDS.map((card) => (
              <div
                key={card.id}
                className={`sticky ${card.mobileSticky} flex flex-col overflow-hidden rounded-2xl border-2 border-[#0B0F0D] bg-white shadow-[5px_5px_0px_#0B0F0D] transition-transform lg:static lg:rotate-0`}
              >
                <div className="flex-1 p-7">
                  <DualSlashMark
                    firstColor={card.slashFirst}
                    secondColor={card.slashSecond}
                  />
                  <h3 className="font-display mt-4 text-[20px] font-bold tracking-[-0.02em] text-[#0B0F0D]">
                    {card.title}
                  </h3>
                  <p className="mt-2.5 text-[14px] leading-[1.55] text-[#4B5E56]">
                    {card.description}
                  </p>
                </div>

                {/* Color-Blocked Bottom Illustration Strip */}
                <div
                  className={`relative flex h-48 items-center justify-center overflow-hidden border-t-2 border-[#0B0F0D] ${card.bandBg}`}
                >
                  {card.id === "private" && (
                    <svg
                      viewBox="0 0 320 180"
                      className="h-full w-full"
                      role="img"
                      aria-label="Encrypted invoice illustration"
                    >
                      <circle cx="34" cy="30" r="28" fill="#A8E6C1" fillOpacity="0.22" />
                      <circle cx="290" cy="150" r="34" fill="#806172" fillOpacity="0.35" />
                      <rect
                        x="72"
                        y="22"
                        width="148"
                        height="136"
                        rx="14"
                        fill="#F8FAF9"
                        stroke="#0B0F0D"
                        strokeWidth="2.5"
                      />
                      <rect x="92" y="44" width="84" height="10" rx="5" fill="#1F3D33" />
                      <rect x="92" y="66" width="108" height="8" rx="4" fill="#D4E2DA" />
                      <rect x="92" y="82" width="92" height="8" rx="4" fill="#D4E2DA" />
                      <rect x="92" y="98" width="108" height="8" rx="4" fill="#D4E2DA" />
                      <rect
                        x="92"
                        y="120"
                        width="72"
                        height="22"
                        rx="6"
                        fill="#A8E6C1"
                        stroke="#0B0F0D"
                        strokeWidth="2"
                      />
                      <circle
                        cx="222"
                        cy="122"
                        r="28"
                        fill="#806172"
                        stroke="#0B0F0D"
                        strokeWidth="2.5"
                      />
                      <rect
                        x="210"
                        y="119"
                        width="24"
                        height="18"
                        rx="4"
                        fill="#F8FAF9"
                        stroke="#0B0F0D"
                        strokeWidth="2"
                      />
                      <path
                        d="M215 119v-5a7 7 0 0 1 14 0v5"
                        fill="none"
                        stroke="#F8FAF9"
                        strokeWidth="2.5"
                      />
                    </svg>
                  )}

                  {card.id === "yield" && (
                    <svg
                      viewBox="0 0 320 180"
                      className="h-full w-full"
                      role="img"
                      aria-label="Gasless escrow and 4.50% APY yield illustration"
                    >
                      <circle cx="284" cy="28" r="30" fill="#1F3D33" fillOpacity="0.18" />
                      <circle cx="28" cy="152" r="24" fill="#806172" fillOpacity="0.28" />
                      <rect
                        x="42"
                        y="32"
                        width="236"
                        height="118"
                        rx="16"
                        fill="#0B0F0D"
                        stroke="#0B0F0D"
                        strokeWidth="2.5"
                      />
                      <rect x="64" y="98" width="22" height="30" rx="5" fill="#1F3D33" />
                      <rect x="94" y="84" width="22" height="44" rx="5" fill="#2A5645" />
                      <rect x="124" y="68" width="22" height="60" rx="5" fill="#5FA386" />
                      <rect x="154" y="50" width="22" height="78" rx="5" fill="#A8E6C1" />
                      <rect
                        x="192"
                        y="52"
                        width="68"
                        height="28"
                        rx="14"
                        fill="#806172"
                        stroke="#F8FAF9"
                        strokeWidth="1.5"
                      />
                      <text
                        x="226"
                        y="70"
                        textAnchor="middle"
                        fontFamily="Inter, sans-serif"
                        fontSize="11"
                        fontWeight="700"
                        fill="#F8FAF9"
                      >
                        0 XLM
                      </text>
                      <text
                        x="226"
                        y="108"
                        textAnchor="middle"
                        fontFamily="Inter, sans-serif"
                        fontSize="18"
                        fontWeight="700"
                        fill="#A8E6C1"
                      >
                        4.50%
                      </text>
                      <text
                        x="226"
                        y="124"
                        textAnchor="middle"
                        fontFamily="Inter, sans-serif"
                        fontSize="10"
                        fontWeight="600"
                        fill="#C5D1CB"
                      >
                        APY LIVE
                      </text>
                    </svg>
                  )}

                  {card.id === "disputes" && (
                    <svg
                      viewBox="0 0 320 180"
                      className="h-full w-full"
                      role="img"
                      aria-label="2-of-3 escrow dispute resolution illustration"
                    >
                      <circle cx="32" cy="144" r="30" fill="#1F3D33" fillOpacity="0.35" />
                      <circle cx="290" cy="34" r="26" fill="#A8E6C1" fillOpacity="0.28" />
                      <path
                        d="M78 132 L160 44 L242 132 Z"
                        fill="none"
                        stroke="#0B0F0D"
                        strokeWidth="2.8"
                        strokeLinejoin="round"
                      />
                      <circle
                        cx="160"
                        cy="44"
                        r="26"
                        fill="#0B0F0D"
                        stroke="#F8FAF9"
                        strokeWidth="2"
                      />
                      <text
                        x="160"
                        y="48"
                        textAnchor="middle"
                        fontFamily="Inter, sans-serif"
                        fontSize="10"
                        fontWeight="700"
                        fill="#A8E6C1"
                      >
                        ARBITER
                      </text>
                      <circle
                        cx="78"
                        cy="132"
                        r="26"
                        fill="#A8E6C1"
                        stroke="#0B0F0D"
                        strokeWidth="2.5"
                      />
                      <text
                        x="78"
                        y="136"
                        textAnchor="middle"
                        fontFamily="Inter, sans-serif"
                        fontSize="11"
                        fontWeight="700"
                        fill="#0B0F0D"
                      >
                        YOU
                      </text>
                      <circle
                        cx="242"
                        cy="132"
                        r="26"
                        fill="#F8FAF9"
                        stroke="#0B0F0D"
                        strokeWidth="2.5"
                      />
                      <text
                        x="242"
                        y="136"
                        textAnchor="middle"
                        fontFamily="Inter, sans-serif"
                        fontSize="11"
                        fontWeight="700"
                        fill="#0B0F0D"
                      >
                        CLIENT
                      </text>
                    </svg>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* How It Works: Framed step cards on soft Vault Mint tint (#EDF7F1) */}
        <div className="border-t border-[#D6EADF] bg-[#EDF7F1]">
          <section
            id="how"
            className="mx-auto max-w-[1200px] px-6 py-16 lg:px-12 lg:py-28"
          >
            <p className="text-[11px] font-semibold tracking-[0.12em] uppercase text-[#1F3D33]">
              How it works
            </p>
            <h2 className="font-display mt-3 mb-10 text-[32px] leading-[1.12] font-bold tracking-[-0.03em] text-[#0B0F0D] lg:mb-12 lg:text-[42px] lg:leading-[1.08]">
              Paid in four steps.
            </h2>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4 lg:gap-5">
              {STEPS.map((step) => (
                <div
                  key={step.number}
                  className="flex flex-col justify-between rounded-2xl border-[1.5px] border-[#0B0F0D]/85 bg-white p-6 transition-colors hover:border-[#1F3D33]"
                >
                  <div className="flex items-center justify-between">
                    <svg
                      width="22"
                      height="14"
                      viewBox="0 0 22 14"
                      aria-hidden="true"
                    >
                      <polygon points="4,14 9,0 13,0 8,14" fill="#1F3D33" />
                      <polygon points="12,14 17,0 21,0 16,14" fill="#806172" />
                    </svg>
                    <span className="font-mono-tabular text-xs font-semibold text-[#4B5E56]">
                      {step.number}
                    </span>
                  </div>

                  <div className="mt-6">
                    <h3 className="font-display text-[17px] font-bold tracking-[0.01em] uppercase text-[#0B0F0D]">
                      {step.title}
                    </h3>
                    <p className="mt-1.5 text-[14px] leading-[1.55] text-[#4B5E56]">
                      {step.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      {/* Band 3: Forest CTA + Clean Contract Ledger + Footer */}
      <div className="bg-black text-[#F8FAF9]">
        <section className="mx-auto max-w-[1200px] px-6 pt-16 lg:px-12 lg:pt-24">
          <div className="relative flex flex-col justify-between gap-8 overflow-hidden rounded-[24px] border border-[#2F5A4A] bg-[#1F3D33] px-7 py-12 lg:flex-row lg:items-center lg:px-16 lg:py-14">
            <div className="relative z-10 max-w-lg">
              <h2 className="font-display mb-3 text-[32px] leading-[1.1] font-bold tracking-[-0.03em] text-[#F8FAF9] lg:text-[44px] lg:leading-[1.08]">
                Try it on testnet.
                <br />
                Two minutes, no signup.
              </h2>
              <p className="mb-7 text-[15px] text-[#C5D1CB] lg:text-[16px]">
                Free test USDC included.
              </p>
              <Link
                href="/dashboard"
                className="inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-full bg-[#A8E6C1] px-7 text-[15px] font-semibold text-[#0B0F0D] transition-opacity hover:opacity-90 sm:w-auto"
              >
                Open Dashboard →
              </Link>
            </div>

            <div className="pointer-events-none hidden lg:block">
              <VaultCenterpiece compact />
            </div>
          </div>
        </section>

        {/* Clean Hairline Contract Ledger (Zero Pill Chips) */}
        <section
          id="contracts"
          className="mx-auto max-w-[1200px] px-6 pt-14 pb-16 lg:px-12 lg:pt-16 lg:pb-20"
        >
          <p className="mb-4 text-[11px] font-semibold tracking-[0.12em] uppercase text-[#9AA9A2]">
            Verified Stellar Testnet Contracts
          </p>
          <div className="grid grid-cols-1 divide-y divide-[#1E2A25] border-y border-[#1E2A25] md:grid-cols-3 md:divide-x md:divide-y-0">
            {CONTRACTS.map((item) => (
              <a
                key={item.label}
                href={stellarExpertContractUrl(item.id)}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between py-4 text-sm transition-colors hover:text-[#A8E6C1] md:px-6 md:first:pl-0 md:last:pr-0"
              >
                <span className="text-[#9AA9A2]">{item.label}</span>
                <span className="font-mono-tabular inline-flex items-center gap-1.5 text-[#F8FAF9]">
                  {truncateAddress(item.id, 6, 5)}
                  <ArrowUpRight className="h-3.5 w-3.5 text-[#A8E6C1]" />
                </span>
              </a>
            ))}
          </div>
        </section>

        <footer className="bg-black text-[#9AA9A2]">
          <div className="mx-auto max-w-[1200px] border-t border-[#1E2A25] px-6 py-7 text-center text-[13px] lg:px-12">
            <span className="whitespace-nowrap">
              &copy; 2026 KovaVault. All rights reserved.
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}
