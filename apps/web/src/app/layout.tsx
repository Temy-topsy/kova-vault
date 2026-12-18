import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "KovaVault | Yield-Bearing Dollar Invoice & Escrow",
  description:
    "Passkey-powered, confidential, yield-bearing dollar invoicing and escrow on Stellar Testnet.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-[#FAFAFA] text-[#09090B]">
        <header className="border-b border-[#E4E4E7] bg-white">
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-6">
            <div className="flex items-center gap-6">
              <Link
                href="/"
                className="text-sm font-semibold tracking-tight text-[#09090B]"
              >
                KovaVault
              </Link>
              <nav className="flex items-center gap-4 text-sm text-[#52525B]">
                <Link
                  href="/dashboard"
                  className="transition-colors hover:text-[#09090B]"
                >
                  Dashboard
                </Link>
                <Link
                  href="/pay/demo"
                  className="transition-colors hover:text-[#09090B]"
                >
                  Demo Checkout
                </Link>
              </nav>
            </div>
            <span className="font-mono-tabular inline-flex items-center gap-2 rounded border border-[#E4E4E7] bg-[#FAFAFA] px-2.5 py-1 text-xs text-[#52525B]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#059669]" />
              Stellar Testnet
            </span>
          </div>
        </header>
        <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-10">
          {children}
        </main>
      </body>
    </html>
  );
}
