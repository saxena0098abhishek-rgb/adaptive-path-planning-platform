"use client";

import Link from "next/link";
import type { Route } from "next";
import { useEffect, useMemo, useState } from "react";

import { StatCard } from "@/components/ui/StatCard";
import { StatusPill } from "@/components/ui/StatusPill";
import { getDashboardSummary, getHazards, getIntegrationStatus } from "@/lib/api";
import { probeSupabaseConnection } from "@/lib/supabase";
import { useGeolocation } from "@/hooks/useGeolocation";
import type { Hazard } from "@/types";

function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number) {
  const radians = Math.PI / 180;
  const dLat = (lat2 - lat1) * radians;
  const dLon = (lon2 - lon1) * radians;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * radians) * Math.cos(lat2 * radians) * Math.sin(dLon / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export default function DashboardPage() {
  const [summary, setSummary] = useState<Record<string, unknown> | null>(null);
  const [integrations, setIntegrations] = useState<Record<string, unknown> | null>(null);
  const [hazards, setHazards] = useState<Hazard[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const geo = useGeolocation();

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const [nextSummary, nextIntegrations, supabaseProbe, nextHazards] = await Promise.all([
        getDashboardSummary(),
        getIntegrationStatus(),
        probeSupabaseConnection(),
        getHazards({ limit: 500 }),
      ]);

      const mergedIntegrations = {
        ...nextIntegrations,
        supabase: {
          status: supabaseProbe.status,
          provider: "Supabase REST",
          detail: supabaseProbe.detail,
        },
        realtime: {
          status: supabaseProbe.status,
          provider: "Supabase Realtime",
          detail: supabaseProbe.status === "connected"
            ? "Supabase REST is reachable; realtime channel availability is separate."
            : supabaseProbe.detail,
        },
      };

      setSummary(nextSummary);
      setIntegrations(mergedIntegrations);
      setHazards(nextHazards.filter((hazard) => Number.isFinite(hazard.latitude) && hazard.latitude >= -90 && hazard.latitude <= 90 && Number.isFinite(hazard.longitude) && hazard.longitude >= -180 && hazard.longitude <= 180 && !hazard.duplicate_of_id));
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

  const activeHazards = useMemo(() => hazards.filter((hazard) => ["pending_verification", "verified"].includes(hazard.status)), [hazards]);
  const visibleHazards = useMemo(() => {
    const withDistance = activeHazards.map((hazard) => ({
      hazard,
      distance: geo.coords ? distanceMeters(geo.coords.latitude, geo.coords.longitude, hazard.latitude, hazard.longitude) : null,
    }));
    return withDistance
      .filter((item) => item.distance == null || item.distance <= 5000)
      .sort((a, b) => itemDistance(a.distance) - itemDistance(b.distance))
      .slice(0, 5);
  }, [activeHazards, geo.coords]);

  const verifiedCount = activeHazards.filter((hazard) => hazard.status === "verified").length;
  const reviewCount = activeHazards.filter((hazard) => hazard.status === "pending_verification").length;
  const cameraReviewCount = activeHazards.filter((hazard) => hazard.source === "camera_detection" && hazard.status === "pending_verification").length;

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

      <div className="panel space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg">Hazard and navigation watch</h2>
            <p className="text-xs text-slate-400">Hazards below come from backend reports; camera-assisted reports remain unverified until reviewed.</p>
          </div>
          <Link href="/map" className="touch-btn rounded-lg border border-cyan-400/30 px-3 py-2 text-sm">Open live map</Link>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-lg bg-slate-900 p-3"><span className="text-xs text-slate-400">Verified hazards</span><b className="block">{loading ? "…" : verifiedCount}</b></div>
          <div className="rounded-lg bg-slate-900 p-3"><span className="text-xs text-slate-400">Pending review</span><b className="block">{loading ? "…" : reviewCount}</b></div>
          <div className="rounded-lg bg-slate-900 p-3"><span className="text-xs text-slate-400">Camera-assisted reviews</span><b className="block">{loading ? "…" : cameraReviewCount}</b></div>
          <div className="rounded-lg bg-slate-900 p-3"><span className="text-xs text-slate-400">GPS context</span><b className="block">{geo.coords ? "Available" : "Not available"}</b></div>
        </div>
        {geo.error ? <p role="alert" className="text-sm text-amber-200">{geo.error}</p> : null}
        {geo.coords ? <p className="text-xs text-slate-400">Using the browser&apos;s current GPS fix (±{Math.round(geo.coords.accuracy)} m); showing reports within 5 km.</p> : <p className="text-xs text-slate-400">Request GPS to sort nearby hazards by distance. Until then, the list shows the latest reports.</p>}
        {loading ? <p className="text-sm text-slate-400">Loading hazard reports…</p> : visibleHazards.length ? (
          <ul className="space-y-2">
            {visibleHazards.map(({ hazard, distance }) => (
              <li key={hazard.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm ${hazard.status === "verified" ? "border-red-400/20 bg-red-500/5" : "border-amber-400/20 bg-amber-500/5"}`}>
                <span><b>{hazard.category.replaceAll("_", " ")}</b> · severity {hazard.severity}/5 · {hazard.status.replaceAll("_", " ")}{hazard.source === "camera_detection" ? " · camera review" : ""}</span>
                <span className="text-xs text-slate-300">{distance == null ? "GPS distance unavailable" : `${(distance / 1000).toFixed(2)} km`}</span>
              </li>
            ))}
          </ul>
        ) : <p className="rounded-lg border border-emerald-400/20 bg-emerald-500/5 p-3 text-sm text-slate-300">{geo.coords ? "No active hazard reports within 5 km of this GPS fix." : "No active hazard reports were returned."}</p>}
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

function itemDistance(distance: number | null) {
  return distance ?? Number.POSITIVE_INFINITY;
}
