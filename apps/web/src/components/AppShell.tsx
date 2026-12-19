"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Navbar } from "@/components/Navbar";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  if (pathname === "/") {
    return <div className="min-h-full bg-[#0B0F0D] text-[#F8FAF9]">{children}</div>;
  }

  return (
    <div className="min-h-full flex flex-col bg-[#F8FAF9] text-[#0B0F0D]">
      <Navbar />
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10">
        {children}
      </main>
    </div>
  );
}
