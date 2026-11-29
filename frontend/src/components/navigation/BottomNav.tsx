"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Route } from "next";
import { Bot, ChartArea, Compass, Home, TriangleAlert } from "lucide-react";

const items: Array<{ href: Route; label: string; icon: typeof Home }> = [
  { href: "/dashboard", label: "Home", icon: Home },
  { href: "/map", label: "Map", icon: Compass },
  { href: "/report", label: "Report", icon: TriangleAlert },
  { href: "/ai-detection", label: "AI", icon: Bot },
  { href: "/analytics", label: "Stats", icon: ChartArea },
];

export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav className="safe-bottom fixed bottom-0 left-0 right-0 z-40 border-t border-white/10 bg-surface-900/95 backdrop-blur md:hidden">
      <ul className="grid grid-cols-5 px-1 py-2">
        {items.map((item) => {
          const active = pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                className={`flex min-h-11 flex-col items-center justify-center rounded-xl text-[11px] ${active ? "text-accent-400" : "text-slate-400"}`}
              >
                <Icon className="mb-1 h-4 w-4" />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
