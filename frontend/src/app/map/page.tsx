"use client";

import { useEffect, useMemo, useState } from "react";

import { MapViewDynamic } from "@/components/maps/MapViewDynamic";
import { StatusPill } from "@/components/ui/StatusPill";
import { useGeolocation } from "@/hooks/useGeolocation";
import { useNavigationAlerts } from "@/hooks/useNavigationAlerts";
import { getHazards, planRoute } from "@/lib/api";
import { formatDistance, formatDuration } from "@/lib/utils";
import type { Hazard, RouteAlternative } from "@/types";

export default function MapPage() {
  const [hazards, setHazards] = useState<Hazard[]>([]);
  const [destination, setDestination] = useState("");
  const [destCoord, setDestCoord] = useState<{ lat: number; lon: number } | null>(null);
  const [routes, setRoutes] = useState<RouteAlternative[]>([]);
  const [selected, setSelected] = useState<RouteAlternative | null>(null);
  const [error, setError] = useState("");
  const [loadingRoute, setLoadingRoute] = useState(false);

  const geo = useGeolocation();
  const position = useMemo(
    () =>
      geo.coords
        ? {
            lat: geo.coords.latitude,
            lon: geo.coords.longitude,
            speed: geo.coords.speed,
          }
        : null,
    [geo.coords],
  );

  const alerts = useNavigationAlerts(Boolean(position && selected), position);

  useEffect(() => {
    void getHazards().then(setHazards).catch((e) => setError(e.message));
  }, []);

  const center: [number, number] = position ? [position.lat, position.lon] : [28.6139, 77.209];

  const parseDestination = () => {
    const [lat, lon] = destination.split(",").map((v) => Number(v.trim()));
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      setDestCoord({ lat, lon });
      setError("");
    } else {
      setError("Enter destination as: latitude, longitude");
    }
  };

  const calculateRoute = async () => {
    if (!position || !destCoord) return;
    setLoadingRoute(true);
    setError("");
    try {
      const response = await planRoute({ lat: position.lat, lon: position.lon }, destCoord);
      setRoutes(response.alternatives);
      setSelected(response.alternatives[0] || null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Route calculation failed");
    } finally {
      setLoadingRoute(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="panel space-y-3 p-4">
        <h1 className="font-display text-xl">Live Road-Safety Map</h1>
        <div className="flex flex-wrap gap-2 text-xs">
          <StatusPill label={`Permission: ${geo.permission}`} tone={geo.permission === "granted" ? "ok" : "warn"} />
          <StatusPill label={geo.coords ? "GPS locked" : "GPS unavailable"} tone={geo.coords ? "ok" : "warn"} />
          <StatusPill label={`${hazards.length} hazards loaded`} tone="neutral" />
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto_auto]">
          <input
            placeholder="Destination lat,lon (example 28.67,77.22)"
            className="touch-btn rounded-xl border border-white/10 bg-surface-700 p-3"
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
          />
          <button onClick={parseDestination} className="touch-btn rounded-xl border border-white/20 px-4 py-3">
            Set Destination
          </button>
          <button onClick={calculateRoute} disabled={!destCoord || !position || loadingRoute} className="touch-btn rounded-xl bg-accent-500 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50">
            {loadingRoute ? "Planning..." : "Plan Route"}
          </button>
        </div>

        {error ? <p className="text-sm text-red-300">{error}</p> : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <div className="panel h-[56vh] min-h-[420px] p-2 md:h-[66vh]">
          <MapViewDynamic center={center} hazards={hazards} selectedRoute={selected} />
        </div>

        <aside className="space-y-3">
          <div className="panel p-4">
            <h2 className="font-display text-lg">Route Alternatives</h2>
            {routes.length === 0 ? <p className="mt-2 text-sm text-slate-300">No route selected.</p> : null}
            <div className="mt-3 space-y-2">
              {routes.map((route, idx) => (
                <button key={idx} className={`w-full rounded-xl border p-3 text-left ${selected === route ? "border-accent-400 bg-accent-500/10" : "border-white/15"}`} onClick={() => setSelected(route)}>
                  <p className="text-sm font-semibold">Option {idx + 1}</p>
                  <p className="text-xs text-slate-300">{formatDistance(route.distance_m)} | {formatDuration(route.duration_s)}</p>
                  <p className="mt-1 text-xs text-amber-300">Risk: {route.risk_score.toFixed(1)} | Hazards near route: {route.risk_summary.hazard_count_near_route}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="panel p-4">
            <h2 className="font-display text-lg">Live Hazard Alerts</h2>
            {alerts.length === 0 ? <p className="mt-2 text-sm text-slate-300">No active alert.</p> : null}
            <div className="mt-2 space-y-2">
              {alerts.map((alert) => (
                <article key={alert.hazard_id} className="rounded-xl border border-red-300/30 bg-red-500/10 p-3">
                  <p className="text-sm font-semibold text-red-200">{alert.message}</p>
                  <p className="text-xs text-red-100">Severity: {alert.severity} | Distance: {Math.round(alert.distance_m)} m</p>
                </article>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}
