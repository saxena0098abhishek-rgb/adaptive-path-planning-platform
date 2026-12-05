"use client";

import Link from "next/link";
import type { Route } from "next";
import { useEffect, useState } from "react";

import { StatCard } from "@/components/ui/StatCard";
import { StatusPill } from "@/components/ui/StatusPill";
import { getDashboardSummary, getIntegrationStatus } from "@/lib/api";
import { useGeolocation } from "@/hooks/useGeolocation";

export default function DashboardPage() {
  const [summary, setSummary] = useState<Record<string, unknown> | null>(null);
  const [integrations, setIntegrations] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const geo = useGeolocation();

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const [nextSummary, nextIntegrations] = await Promise.all([getDashboardSummary(), getIntegrationStatus()]);
      setSummary(nextSummary);
      setIntegrations(nextIntegrations);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Dashboard data could not be loaded.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const statusEntries: [string, string | undefined][] = integrations
    ? ["backend", "supabase", "realtime", "map", "geocoding", "routing", "path_planning", "carla", "matlab", "simulation"]
        .map((key): [string, string | undefined] => [key, (integrations[key] as Record<string, unknown> | undefined)?.status as string | undefined])
    : [];

  return (
    <section className="space-y-4">
      <div className="panel p-4">
        <h1 className="font-display text-2xl">Navigation Operations</h1>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <StatusPill label={`GPS: ${geo.permission}`} tone={geo.permission === "granted" ? "ok" : geo.permission === "denied" ? "danger" : "warn"} />
          <StatusPill label={geo.coords ? "Location available" : "No location lock"} tone={geo.coords ? "ok" : "warn"} />
          <StatusPill label={geo.summary} tone="neutral" />
          <button onClick={() => geo.request()} className="touch-btn rounded-xl border border-white/20 px-3 py-2 text-sm">Refresh GPS</button>
          <button onClick={load} disabled={loading} className="touch-btn rounded-xl border border-cyan-400/30 px-3 py-2 text-sm disabled:opacity-40">{loading ? "Checking…" : "Retry status"}</button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total Hazards" value={loading ? "…" : String(summary?.total_hazards ?? 0)} />
        <StatCard label="Recent 24h" value={loading ? "…" : String(summary?.recent_hazards_24h ?? 0)} />
        <StatCard label="Route Status" value="Advisory" hint="Calculated from real OSRM routes and stored hazard records" />
        <StatCard label="Data Mode" value={summary?.is_demo_data ? "Demo" : "Live DB"} />
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {statusEntries.map(([name, status]) => {
          const tone = status === "connected" || status === "available" ? "ok" : status === "demo_mode" ? "neutral" : "warn";
          return <div key={name} className="panel p-4"><p className="text-xs uppercase tracking-wide text-slate-400">{name.replaceAll("_", " ")}</p><StatusPill label={status || "unknown"} tone={tone} /></div>;
        })}
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {([["Open Live Map", "/map"], ["Report Hazard", "/report"], ["AI Detection", "/ai-detection"], ["Simulation Lab", "/lab"]] as [string, Route][]).map(([label, href]) => (
          <Link key={href} href={href} className="touch-btn panel flex items-center justify-between p-4 text-sm hover:border-accent-400/40"><span>{label}</span><span>Open</span></Link>
        ))}
      </div>

      {error ? <div className="rounded-xl border border-red-400/20 bg-red-500/10 p-3 text-sm text-red-200"><p>{error}</p><button onClick={load} className="mt-2 rounded-lg border border-red-300/30 px-3 py-2">Retry</button></div> : null}
    </section>
  );
}
