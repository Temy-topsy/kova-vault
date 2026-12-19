"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Coins,
  ExternalLink,
  KeyRound,
  Loader2,
  LogOut,
  Wallet,
  X,
} from "lucide-react";
import { useWallet } from "@/components/WalletProvider";
import {
  formatUsdc,
  stellarExpertTxUrl,
  truncateAddress,
} from "@/lib/stellar";

export function Navbar() {
  const pathname = usePathname();
  const {
    address,
    walletType,
    usdcBalance,
    isConnecting,
    isMintingFaucet,
    toast,
    connectFreighter,
    createLocalKeypair,
    disconnect,
    requestFaucet,
    dismissToast,
  } = useWallet();

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-[#E4E4E7] bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-6">
          <div className="flex items-center gap-6">
            <Link
              href="/"
              className="flex items-center gap-2 text-sm font-semibold tracking-tight text-[#09090B]"
            >
              <span className="h-2 w-2 rounded-full bg-[#059669]" />
              KovaVault
            </Link>
            <nav className="hidden items-center gap-5 text-sm sm:flex">
              <Link
                href="/dashboard"
                className={
                  pathname === "/dashboard"
                    ? "font-medium text-[#09090B]"
                    : "text-[#52525B] transition-colors hover:text-[#09090B]"
                }
              >
                Dashboard
              </Link>
              <Link
                href="/pay/1"
                className={
                  pathname.startsWith("/pay/")
                    ? "font-medium text-[#09090B]"
                    : "text-[#52525B] transition-colors hover:text-[#09090B]"
                }
              >
                Demo Invoice
              </Link>
              <Link
                href="/admin"
                className={
                  pathname === "/admin"
                    ? "font-medium text-[#09090B]"
                    : "text-[#52525B] transition-colors hover:text-[#09090B]"
                }
              >
                Arbiter
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            {!address ? (
              <>
                <button
                  type="button"
                  onClick={() => void connectFreighter()}
                  disabled={isConnecting}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#09090B] transition-colors hover:bg-[#FAFAFA] disabled:opacity-50"
                >
                  <Wallet className="h-3.5 w-3.5 text-[#52525B]" />
                  Connect Freighter
                </button>
                <button
                  type="button"
                  onClick={() => void createLocalKeypair()}
                  disabled={isConnecting}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#0F172A] px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  {isConnecting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="h-3.5 w-3.5" />
                  )}
                  {isConnecting ? "Activating..." : "1-Click Local Key"}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void requestFaucet()}
                  disabled={isMintingFaucet}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-2.5 py-1.5 text-xs font-medium text-[#09090B] transition-colors hover:bg-white disabled:opacity-50"
                >
                  {isMintingFaucet ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#059669]" />
                  ) : (
                    <Coins className="h-3.5 w-3.5 text-[#059669]" />
                  )}
                  {isMintingFaucet ? "Minting..." : "Get 1,000 Test USDC"}
                </button>

                <div className="hidden items-center gap-2 rounded-md border border-[#E4E4E7] bg-white px-2.5 py-1.5 md:flex">
                  <span className="font-mono-tabular text-xs font-semibold text-[#059669]">
                    {usdcBalance !== null
                      ? `${formatUsdc(usdcBalance)} USDC`
                      : "... USDC"}
                  </span>
                  <span className="h-3 w-px bg-[#E4E4E7]" />
                  <span className="font-mono-tabular text-xs text-[#09090B]">
                    {truncateAddress(address, 5, 4)}
                  </span>
                  <span className="rounded bg-[#FAFAFA] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[#52525B]">
                    {walletType === "local" ? "Local" : "Freighter"}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={disconnect}
                  title="Disconnect wallet"
                  className="inline-flex items-center rounded-md border border-[#E4E4E7] bg-white p-1.5 text-[#52525B] transition-colors hover:bg-[#FAFAFA] hover:text-[#09090B]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {toast && (
        <div
          role="status"
          className="fixed right-6 bottom-6 z-50 flex max-w-md items-start gap-3 rounded-lg border border-[#E4E4E7] bg-white p-4 shadow-sm"
        >
          <span
            className={`mt-1 h-2 w-2 shrink-0 rounded-full ${
              toast.type === "success" ? "bg-[#059669]" : "bg-[#DC2626]"
            }`}
          />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-xs font-medium leading-relaxed text-[#09090B]">
              {toast.message}
            </p>
            {toast.txHash && (
              <a
                href={stellarExpertTxUrl(toast.txHash)}
                target="_blank"
                rel="noreferrer"
                className="font-mono-tabular inline-flex items-center gap-1 text-xs text-[#0284C7] hover:underline"
              >
                View on Stellar Expert
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Dismiss notification"
            className="text-[#52525B] hover:text-[#09090B]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </>
  );
}
