"use client";

import Link from "next/link";
import { Menu, Route } from "lucide-react";

import { APP_NAME } from "@/lib/config";

export function AppHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-white/10 bg-surface-900/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
        <Link href="/" className="flex items-center gap-2">
          <Route className="h-5 w-5 text-accent-400" />
          <span className="font-display text-base font-semibold">{APP_NAME}</span>
        </Link>
        <button className="touch-btn rounded-xl border border-white/15 px-3 py-2 text-sm md:hidden" aria-label="Open menu">
          <Menu className="h-4 w-4" />
        </button>
        <nav className="hidden items-center gap-5 text-sm text-slate-300 md:flex">
          <Link href="/dashboard">Dashboard</Link>
          <Link href="/map">Map</Link>
          <Link href="/report">Report</Link>
          <Link href="/analytics">Analytics</Link>
          <Link href="/lab">Lab</Link>
        </nav>
      </div>
    </header>
  );
}
