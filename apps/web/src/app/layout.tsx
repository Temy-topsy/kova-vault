import { Suspense } from "react";
import type { Metadata } from "next";
import { AppShell } from "@/components/AppShell";
import { CurrencyProvider } from "@/components/CurrencyProvider";
import { WalletProvider } from "@/components/WalletProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "KovaVault | Private Invoices, Gasless Escrow & Yield on Stellar",
  description:
    "Your money works. Your contracts stay private. Private AES-256-GCM invoicing, gasless Soroban escrow, and 4.50% APY yield on Stellar Testnet.",
  icons: {
    icon: "/brand/kovavault-mark.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-[#0B0F0D] text-[#F8FAF9]">
        <CurrencyProvider>
          <WalletProvider>
            <Suspense
              fallback={
                <div className="min-h-full bg-[#0B0F0D] text-[#F8FAF9]" />
              }
            >
              <AppShell>{children}</AppShell>
            </Suspense>
          </WalletProvider>
        </CurrencyProvider>
      </body>
    </html>
  );
}
