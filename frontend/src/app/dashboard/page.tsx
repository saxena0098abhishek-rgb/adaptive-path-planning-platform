"use client";

import Link from "next/link";
import type { Route } from "next";
import { useEffect, useState } from "react";

import { StatCard } from "@/components/ui/StatCard";
import { StatusPill } from "@/components/ui/StatusPill";
import { getDashboardSummary } from "@/lib/api";
import { useGeolocation } from "@/hooks/useGeolocation";

export default function DashboardPage() {
  const [summary, setSummary] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState("");
  const geo = useGeolocation();

  useEffect(() => {
    getDashboardSummary().then(setSummary).catch((e) => setError(e.message));
  }, []);

  return (
    <section className="space-y-4">
      <div className="panel p-4">
        <h1 className="font-display text-2xl">Main Dashboard</h1>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <StatusPill label={`GPS: ${geo.permission}`} tone={geo.permission === "granted" ? "ok" : geo.permission === "denied" ? "danger" : "warn"} />
          <StatusPill label={geo.coords ? "Location available" : "No location lock"} tone={geo.coords ? "ok" : "warn"} />
          <StatusPill label={geo.summary} tone="neutral" />
          <button onClick={geo.request} className="touch-btn rounded-xl border border-white/20 px-3 py-2 text-sm">
            Refresh GPS
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total Hazards" value={String(summary?.total_hazards ?? "-")} />
        <StatCard label="Recent 24h" value={String(summary?.recent_hazards_24h ?? "-")} />
        <StatCard label="Route Status" value="Advisory Ready" hint="Risk scored on reported hazards" />
        <StatCard label="Data Mode" value={summary?.is_demo_data ? "Demo" : "Live DB"} />
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {([
          ["Open Live Map", "/map"],
          ["Report Hazard", "/report"],
          ["AI Detection", "/ai-detection"],
          ["Simulation Lab", "/lab"],
        ] as [string, Route][]).map(([label, href]) => (
          <Link key={href} href={href} className="touch-btn panel flex items-center justify-between p-4 text-sm hover:border-accent-400/40">
            <span>{label}</span>
            <span>Open</span>
          </Link>
        ))}
      </div>

      {error ? <p className="text-sm text-red-300">{error}</p> : null}
    </section>
  );
}
