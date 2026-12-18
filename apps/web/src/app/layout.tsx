import { Suspense } from "react";
import type { Metadata } from "next";
import { Navbar } from "@/components/Navbar";
import { WalletProvider } from "@/components/WalletProvider";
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
        <WalletProvider>
          <Suspense
            fallback={
              <header className="h-16 border-b border-[#E4E4E7] bg-white" />
            }
          >
            <Navbar />
          </Suspense>
          <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10">
            {children}
          </main>
        </WalletProvider>
      </body>
    </html>
  );
}
