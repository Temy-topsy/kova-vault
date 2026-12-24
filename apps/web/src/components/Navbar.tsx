"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ExternalLink,
  FilePlus2,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Scale,
  TrendingUp,
  X,
} from "lucide-react";
import {
  DISPLAY_CURRENCIES,
  useCurrency,
} from "@/components/CurrencyProvider";
import { useWallet } from "@/components/WalletProvider";
import {
  formatUsdc,
  stellarExpertTxUrl,
  truncateAddress,
} from "@/lib/stellar";

interface AppChromeProps {
  children: ReactNode;
  focusedCheckout?: boolean;
}

export function AppChrome({
  children,
  focusedCheckout = false,
}: AppChromeProps) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const {
    address,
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
  const { currency, setCurrency } = useCurrency();

  const renderCurrencySwitcher = (dark = false) => (
    <div
      role="group"
      aria-label="Display currency"
      className={`inline-flex items-center rounded-[10px] border p-0.5 text-[11px] font-medium ${
        dark
          ? "border-[#2C3A34] bg-[#111916]"
          : "border-[#DCE5DF] bg-white"
      }`}
    >
      {DISPLAY_CURRENCIES.map((code) => {
        const active = currency === code;
        return (
          <button
            key={code}
            type="button"
            onClick={() => setCurrency(code)}
            className={`rounded-lg px-2 py-1 transition-colors ${
              active
                ? dark
                  ? "bg-[#1F3D33] text-[#F8FAF9]"
                  : "bg-[#1F3D33] text-[#F8FAF9]"
                : dark
                ? "text-[#9FB0A8] hover:text-[#F8FAF9]"
                : "text-[#4B5E56] hover:text-[#0B0F0D]"
            }`}
          >
            {code}
          </button>
        );
      })}
    </div>
  );

  const navItems = [
    {
      href: "/dashboard",
      label: "Dashboard",
      icon: LayoutDashboard,
      active: pathname === "/dashboard",
    },
    {
      href: "/dashboard?create=1",
      label: "Create Invoice",
      icon: FilePlus2,
      active: false,
    },
    {
      href: "/admin",
      label: "Arbiter",
      icon: Scale,
      active: pathname === "/admin",
    },
  ];

  const renderWalletControls = (compact = false) => {
    if (!address) {
      return (
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void connectFreighter()}
            disabled={isConnecting}
            className="inline-flex h-9 items-center justify-center rounded-[10px] border border-[#DCE5DF] bg-white px-3.5 text-xs font-medium text-[#0B0F0D] transition-colors hover:bg-[#F1F5F3] disabled:opacity-50"
          >
            Connect Stellar Wallet
          </button>
          <button
            type="button"
            onClick={() => void createLocalKeypair()}
            disabled={isConnecting}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[10px] bg-[#A8E6C1] px-3.5 text-xs font-semibold text-[#0B0F0D] transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {isConnecting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {isConnecting ? "Activating..." : "1-Click Local Key"}
          </button>
        </div>
      );
    }

    return (
      <div className="flex items-center gap-2.5">
        {!compact && (
          <button
            type="button"
            onClick={() => void requestFaucet()}
            disabled={isMintingFaucet}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[10px] border border-[#DCE5DF] bg-white px-3.5 text-xs font-medium text-[#0B0F0D] transition-colors hover:bg-[#F1F5F3] disabled:opacity-50"
          >
            {isMintingFaucet && (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1F3D33]" />
            )}
            {isMintingFaucet ? "Minting..." : "+1,000 USDC"}
          </button>
        )}

        <div className="font-mono-tabular inline-flex h-9 items-center gap-2.5 rounded-[10px] border border-[#BFE6CE] bg-[#E8F7EE] px-3 text-xs text-[#1F3D33]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#1F3D33]" />
          <span className="font-semibold">
            {usdcBalance !== null ? `${formatUsdc(usdcBalance)} USDC` : "..."}
          </span>
          <span className="hidden h-3 w-px bg-[#BFE6CE] sm:inline-block" />
          <span className="hidden font-medium sm:inline">
            {truncateAddress(address, 4, 4)}
          </span>
        </div>

        <button
          type="button"
          onClick={disconnect}
          title="Disconnect wallet"
          aria-label="Disconnect wallet"
          className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-[#DCE5DF] bg-white text-[#4B5E56] transition-colors hover:bg-[#F1F5F3] hover:text-[#0B0F0D]"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    );
  };

  return (
    <div className="min-h-dvh bg-[#F8FAF9] text-[#0B0F0D] print:bg-white">
      {/* Desktop Obsidian Left Sidebar (Hidden on focused checkout /pay/[id]) */}
      {!focusedCheckout && (
        <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-[240px] flex-col bg-[#0B0F0D] px-4 py-6 text-[#F8FAF9] lg:flex">
          <Link href="/" className="flex items-center gap-2.5 px-2.5">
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

          <nav className="mt-9 flex flex-col gap-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  className={`flex h-11 items-center gap-3 rounded-[10px] px-3 text-sm font-medium transition-colors ${item.active
                    ? "bg-[#1F3D33] text-[#F8FAF9]"
                    : "text-[#9FB0A8] hover:bg-[#141D19] hover:text-[#F8FAF9]"
                    }`}
                >
                  <Icon
                    strokeWidth={1.75}
                    className={`h-4 w-4 ${item.active ? "text-[#A8E6C1]" : "text-[#7F9189]"
                      }`}
                  />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="mt-auto">
            <div className="rounded-xl border border-[#1E2B25] bg-[#111916] p-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1F3D33] text-[#A8E6C1]">
                  <TrendingUp strokeWidth={1.75} className="h-4 w-4" />
                </div>
                <div>
                  <p className="font-mono-tabular text-sm font-semibold text-[#F8FAF9]">
                    4.50% APY
                  </p>
                  <p className="text-xs text-[#8FA199]">Live vault yield</p>
                </div>
              </div>
            </div>
          </div>
        </aside>
      )}

      {/* Main Column */}
      <div
        className={`flex min-h-dvh flex-col print:pl-0 ${focusedCheckout ? "" : "lg:pl-[240px]"
          }`}
      >
        {/* Mobile Top Bar (< lg) */}
        <header className="no-print sticky top-0 z-20 flex h-14 items-center justify-between border-b border-[#1E2B25] bg-[#0B0F0D] px-4 text-[#F8FAF9] lg:hidden">
          <Link href="/" className="flex items-center gap-2">
            <img
              src="/brand/kovavault-mark.svg"
              alt="KovaVault"
              width={24}
              height={24}
              className="h-6 w-6"
            />
            <span className="font-display text-[17px] font-bold tracking-tight">
              <span className="text-[#F8FAF9]">Kova</span>
              <span className="text-[#A8E6C1]">Vault</span>
            </span>
          </Link>

          <div className="flex items-center gap-2.5">
            {address && (
              <span className="font-mono-tabular text-xs font-medium text-[#A8E6C1]">
                {usdcBalance !== null ? `${formatUsdc(usdcBalance)} USDC` : "..."}
              </span>
            )}
            <button
              type="button"
              onClick={() => setDrawerOpen((prev) => !prev)}
              aria-label={drawerOpen ? "Close menu" : "Open menu"}
              className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-[#2C3A34] text-[#F8FAF9]"
            >
              {drawerOpen ? (
                <X className="h-4.5 w-4.5" />
              ) : (
                <Menu className="h-4.5 w-4.5" />
              )}
            </button>
          </div>
        </header>

        {/* Desktop Top Utility Bar (>= lg) */}
        <header className="no-print sticky top-0 z-20 hidden h-[68px] items-center justify-between border-b border-[#E3EAE6] bg-[#F8FAF9]/90 px-10 backdrop-blur-sm lg:flex">
          {focusedCheckout ? (
            <Link href="/" className="flex items-center gap-2.5">
              <img
                src="/brand/kovavault-mark.svg"
                alt="KovaVault"
                width={26}
                height={26}
                className="h-6.5 w-6.5"
              />
              <span className="font-display text-[18px] font-bold tracking-tight text-[#0B0F0D]">
                Kova<span className="text-[#1F3D33]">Vault</span>
              </span>
            </Link>
          ) : (
            renderCurrencySwitcher(false)
          )}

          <div className="flex items-center gap-3">
            {focusedCheckout && renderCurrencySwitcher(false)}
            {renderWalletControls(false)}
          </div>
        </header>

        {/* Workspace Content */}
        <main
          className={`mx-auto flex w-full flex-1 flex-col px-5 py-8 sm:px-10 sm:py-10 lg:py-12 print:max-w-none print:p-0 ${focusedCheckout ? "max-w-[980px]" : "max-w-[1040px]"
            }`}
        >
          {children}
        </main>
      </div>

      {/* Mobile Slide-Over Obsidian Drawer */}
      {drawerOpen && (
        <div className="no-print fixed inset-x-0 top-14 bottom-0 z-40 flex flex-col bg-[#0B0F0D] p-5 text-[#F8FAF9] lg:hidden">
          <nav className="flex flex-col gap-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  onClick={() => setDrawerOpen(false)}
                  className={`flex h-12 items-center gap-3 rounded-[10px] px-3.5 text-base font-medium ${item.active
                    ? "bg-[#1F3D33] text-[#F8FAF9]"
                    : "text-[#9FB0A8] hover:text-[#F8FAF9]"
                    }`}
                >
                  <Icon
                    strokeWidth={1.75}
                    className={`h-4.5 w-4.5 ${item.active ? "text-[#A8E6C1]" : "text-[#7F9189]"
                      }`}
                  />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="mt-6 border-t border-[#1E2B25] pt-6">
            <div className="mb-4 flex items-center justify-between">
              <p className="text-xs font-medium text-[#8FA199]">
                Display currency
              </p>
              {renderCurrencySwitcher(true)}
            </div>

            <p className="mb-3 text-xs font-medium text-[#8FA199]">Wallet</p>

            {!address ? (
              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    void connectFreighter();
                  }}
                  disabled={isConnecting}
                  className="inline-flex h-11 w-full items-center justify-center rounded-[10px] border border-[#2C3A34] text-sm font-medium text-[#F8FAF9]"
                >
                  Connect Stellar Wallet
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    void createLocalKeypair();
                  }}
                  disabled={isConnecting}
                  className="inline-flex h-11 w-full items-center justify-center rounded-[10px] bg-[#A8E6C1] text-sm font-semibold text-[#0B0F0D]"
                >
                  {isConnecting ? "Activating..." : "1-Click Local Key"}
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                <div className="font-mono-tabular flex h-11 items-center justify-between rounded-[10px] border border-[#2C3A34] bg-[#111916] px-3.5 text-sm">
                  <span>{truncateAddress(address, 6, 5)}</span>
                  <span className="text-[#A8E6C1]">
                    {usdcBalance !== null
                      ? `${formatUsdc(usdcBalance)} USDC`
                      : "..."}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void requestFaucet()}
                  disabled={isMintingFaucet}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-[#A8E6C1] text-sm font-semibold text-[#0B0F0D] disabled:opacity-50"
                >
                  {isMintingFaucet && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  {isMintingFaucet ? "Minting..." : "+1,000 test USDC"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    disconnect();
                    setDrawerOpen(false);
                  }}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[10px] border border-[#2C3A34] text-sm font-medium text-[#9FB0A8]"
                >
                  <LogOut className="h-4 w-4" />
                  Disconnect
                </button>
              </div>
            )}
          </div>

          <div className="mt-auto rounded-xl border border-[#1E2B25] bg-[#111916] p-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1F3D33] text-[#A8E6C1]">
                <TrendingUp strokeWidth={1.75} className="h-4 w-4" />
              </div>
              <div>
                <p className="font-mono-tabular text-sm font-semibold text-[#F8FAF9]">
                  4.50% APY
                </p>
                <p className="text-xs text-[#8FA199]">Live vault yield</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Light-Mode Paper Toast Notification */}
      {toast && (
        <div
          role="status"
          className="no-print fixed right-4 bottom-4 left-4 z-50 flex items-start gap-3 rounded-xl border border-[#E3EAE6] bg-white p-4 shadow-[0_10px_30px_rgba(11,15,13,0.10)] sm:right-6 sm:bottom-6 sm:left-auto sm:max-w-[400px]"
        >
          <span
            className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${toast.type === "success" ? "bg-[#1F3D33]" : "bg-[#806172]"
              }`}
          />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-[13px] leading-[1.5] font-medium text-[#0B0F0D]">
              {toast.message}
            </p>
            {toast.txHash && (
              <a
                href={stellarExpertTxUrl(toast.txHash)}
                target="_blank"
                rel="noreferrer"
                className="font-mono-tabular inline-flex items-center gap-1 text-xs font-medium text-[#1F3D33] hover:underline"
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
            className="text-[#4B5E56] hover:text-[#0B0F0D]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
