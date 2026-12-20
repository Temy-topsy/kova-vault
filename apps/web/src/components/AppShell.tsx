"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { AppChrome } from "@/components/Navbar";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  // Keep landing page (/) completely untouched in its Obsidian marketing shell.
  if (pathname === "/") {
    return (
      <div className="min-h-dvh bg-[#0B0F0D] text-[#F8FAF9]">{children}</div>
    );
  }

  // Focused Stripe Checkout layout on /pay/[id] (no freelancer sidebar).
  const isCheckout = pathname.startsWith("/pay/");

  return <AppChrome focusedCheckout={isCheckout}>{children}</AppChrome>;
}
