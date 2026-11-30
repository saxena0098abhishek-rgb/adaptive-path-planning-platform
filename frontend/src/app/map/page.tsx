"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { MapViewDynamic } from "@/components/maps/MapViewDynamic";
import type { MapObstacle } from "@/components/maps/MapView";
import { useGeolocation } from "@/hooks/useGeolocation";
import { getHazards, planRoute, searchLocations } from "@/lib/api";
import type { LocationSearchResult } from "@/lib/api";
import { formatDistance, formatDuration } from "@/lib/utils";
import type { Hazard, RouteAlternative } from "@/types";

const HISTORY_KEY = "adaptive-path-route-history-v1";

function haversine(a: [number, number], b: [number, number]) {
  const rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad;
  const dLon = (b[1] - a[1]) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

function distanceToRoute(point: [number, number], route: [number, number][]) {
  if (!route.length) return Infinity;
  return Math.min(...route.map((candidate) => haversine(point, candidate)));
}

export default function MapPage() {
  const [hazards, setHazards] = useState<Hazard[]>([]);
  const [originQuery, setOriginQuery] = useState("");
  const [destinationQuery, setDestinationQuery] = useState("");
  const [origin, setOrigin] = useState<LocationSearchResult | null>(null);
  const [destination, setDestination] = useState<LocationSearchResult | null>(null);
  const [originResults, setOriginResults] = useState<LocationSearchResult[]>([]);
  const [destinationResults, setDestinationResults] = useState<LocationSearchResult[]>([]);
  const [routes, setRoutes] = useState<RouteAlternative[]>([]);
  const [selected, setSelected] = useState<RouteAlternative | null>(null);
  const [error, setError] = useState("");
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [loadingSearch, setLoadingSearch] = useState(false);
  const [obstacles, setObstacles] = useState<MapObstacle[]>([]);
  const [obstacleMode, setObstacleMode] = useState(false);
  const [rerouteRoute, setRerouteRoute] = useState<[number, number][]>([]);
  const [rerouteEvents, setRerouteEvents] = useState<string[]>([]);
  const [vehiclePosition, setVehiclePosition] = useState<[number, number] | null>(null);
  const [travelledRoute, setTravelledRoute] = useState<[number, number][]>([]);
  const [progress, setProgress] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [simulationSpeed, setSimulationSpeed] = useState(1);
  const [deviation, setDeviation] = useState<{ distance: number; status: "On Path" | "Off Path" }>({ distance: 0, status: "On Path" });
  const [history, setHistory] = useState<Record<string, unknown>[]>([]);
  const intervalRef = useRef<number | null>(null);

  const geo = useGeolocation();
  const position = useMemo(() => geo.coords ? { lat: geo.coords.latitude, lon: geo.coords.longitude } : null, [geo.coords]);

  useEffect(() => {
    void getHazards().then(setHazards).catch((e) => setError(e.message));
    try {
      const stored = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]") as Record<string, unknown>[];
      setHistory(stored);
    } catch {
      setHistory([]);
    }
  }, []);

  useEffect(() => {
    if (!position || origin) return;
    setOrigin({ name: "Current location", display_name: "Current GPS location", lat: position.lat, lon: position.lon });
  }, [position, origin]);

  const search = async (query: string, kind: "origin" | "destination") => {
    if (query.trim().length < 2) {
      if (kind === "origin") setOriginResults([]); else setDestinationResults([]);
      return;
    }
    setLoadingSearch(true);
    try {
      const results = await searchLocations(query);
      if (kind === "origin") setOriginResults(results); else setDestinationResults(results);
      setError(results.length ? "" : "No matching location was found in India. Try a city, town, road or landmark.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Location search failed.");
    } finally {
      setLoadingSearch(false);
    }
  };

  const calculateRoute = async () => {
    if (!origin || !destination) {
      setError("Select a valid starting location and destination from the search suggestions.");
      return;
    }
    setLoadingRoute(true);
    setError("");
    setRerouteRoute([]);
    setRerouteEvents([]);
    try {
      const response = await planRoute({ lat: origin.lat, lon: origin.lon }, { lat: destination.lat, lon: destination.lon });
      if (!response.alternatives.length) throw new Error("No drivable route was found for these locations.");
      setRoutes(response.alternatives);
      setSelected(response.alternatives[0]);
      setProgress(0);
      setVehiclePosition([origin.lat, origin.lon]);
      setTravelledRoute([[origin.lat, origin.lon]]);

      const record = {
        id: crypto.randomUUID?.() || String(Date.now()),
        created_at: new Date().toISOString(),
        origin: origin.display_name,
        destination: destination.display_name,
        origin_coordinates: [origin.lat, origin.lon],
        destination_coordinates: [destination.lat, destination.lon],
        distance_m: response.alternatives[0].distance_m,
        duration_s: response.alternatives[0].duration_s,
        provider: response.provider,
        mode: "REAL ROAD ROUTE",
      };
      const next = [record, ...history].slice(0, 20);
      setHistory(next);
      localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    } catch (e) {
      setRoutes([]);
      setSelected(null);
      setError(e instanceof Error ? e.message : "Route calculation failed.");
    } finally {
      setLoadingRoute(false);
    }
  };

  const clearRoute = () => {
    setPlaying(false);
    setRoutes([]);
    setSelected(null);
    setOrigin(null);
    setDestination(null);
    setOriginQuery("");
    setDestinationQuery("");
    setVehiclePosition(null);
    setTravelledRoute([]);
    setRerouteRoute([]);
    setRerouteEvents([]);
    setProgress(0);
    setError("");
  };

  useEffect(() => {
    if (!playing || !selected || selected.geometry.length < 2) return;

    intervalRef.current = window.setInterval(() => {
      setProgress((previous) => {
        const next = Math.min(100, previous + 0.35 * simulationSpeed);
        const route = rerouteRoute.length > 1 ? rerouteRoute : selected.geometry;
        const index = Math.min(route.length - 1, Math.max(0, Math.round((next / 100) * (route.length - 1))));
        const point: [number, number] = [route[index][0], route[index][1]];
        setVehiclePosition(point);
        setTravelledRoute((existing) => existing.length && haversine(existing[existing.length - 1], point) < 3 ? existing : [...existing, point]);

        const plannedRoute = selected.geometry;
        const deviationDistance = distanceToRoute(point, plannedRoute);
        const blocked = obstacles.some((obstacle) => haversine(point, [obstacle.lat, obstacle.lon]) < 700);
        setDeviation({ distance: deviationDistance, status: deviationDistance > 250 || blocked ? "Off Path" : "On Path" });

        if ((deviationDistance > 250 || blocked) && rerouteRoute.length === 0) {
          const remaining = plannedRoute.slice(index);
          setRerouteRoute(remaining);
          setRerouteEvents((events) => [...events, `Rerouting at ${point[0].toFixed(5)}, ${point[1].toFixed(5)} · deviation ${Math.round(deviationDistance)} m`]);
        }
        if (next >= 100) setPlaying(false);
        return next;
      });
    }, 200);

    return () => {
      if (intervalRef.current) window.clearInterval(intervalRef.current);
    };
  }, [playing, selected, simulationSpeed, obstacles, rerouteRoute]);

  const resetSimulation = () => {
    setPlaying(false);
    setProgress(0);
    setVehiclePosition(origin ? [origin.lat, origin.lon] : null);
    setTravelledRoute(origin ? [[origin.lat, origin.lon]] : []);
    setRerouteRoute([]);
    setRerouteEvents([]);
    setDeviation({ distance: 0, status: "On Path" });
  };

  const replay = () => {
    resetSimulation();
    window.setTimeout(() => setPlaying(true), 50);
  };

  const exportReport = () => {
    const report = { exported_at: new Date().toISOString(), origin, destination, route: selected, obstacles, reroute_events: rerouteEvents, progress, travel_history: travelledRoute };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "adaptive-path-navigation-report.json";
    link.click();
    URL.revokeObjectURL(url);
  };

  const center: [number, number] = origin ? [origin.lat, origin.lon] : [22.8, 79.0];

  return (
    <section className="space-y-4">
      <div className="panel space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h1 className="font-display text-xl">India Navigation Workspace</h1><p className="text-xs text-slate-400">Real OSM/Nominatim routing · vehicle movement is DEMO/SIMULATION</p></div>
          <button onClick={clearRoute} className="touch-btn rounded-xl border border-white/15 px-3 py-2 text-sm">Clear route</button>
        </div>

        <div className="grid gap-3 lg:grid-cols-2">
          <div className="relative">
            <label className="mb-1 block text-xs text-slate-400">Starting location</label>
            <div className="flex gap-2"><input value={originQuery} onChange={(e) => { setOriginQuery(e.target.value); void search(e.target.value, "origin"); }} placeholder="Bengaluru, Mysuru, railway station…" className="touch-btn min-w-0 flex-1 rounded-xl border border-white/10 bg-surface-700 p-3" /><button onClick={() => position && setOrigin({ name: "Current location", display_name: "Current GPS location", lat: position.lat, lon: position.lon })} className="touch-btn rounded-xl border border-accent-400/30 px-3 text-xs">Use GPS</button></div>
            {originResults.length ? <div className="absolute z-[1000] mt-1 max-h-56 w-full overflow-auto rounded-xl border border-white/10 bg-slate-950 p-1 shadow-xl">{originResults.map((item) => <button key={`${item.lat}-${item.lon}`} onClick={() => { setOrigin(item); setOriginQuery(item.display_name); setOriginResults([]); }} className="block w-full rounded-lg p-2 text-left text-xs hover:bg-slate-800"><b>{item.name}</b><br /><span className="text-slate-400">{item.display_name}</span></button>)}</div> : null}
          </div>

          <div className="relative">
            <label className="mb-1 block text-xs text-slate-400">Destination</label>
            <input value={destinationQuery} onChange={(e) => { setDestinationQuery(e.target.value); void search(e.target.value, "destination"); }} placeholder="Delhi, Manali, airport, hospital…" className="touch-btn w-full rounded-xl border border-white/10 bg-surface-700 p-3" />
            {destinationResults.length ? <div className="absolute z-[1000] mt-1 max-h-56 w-full overflow-auto rounded-xl border border-white/10 bg-slate-950 p-1 shadow-xl">{destinationResults.map((item) => <button key={`${item.lat}-${item.lon}`} onClick={() => { setDestination(item); setDestinationQuery(item.display_name); setDestinationResults([]); }} className="block w-full rounded-lg p-2 text-left text-xs hover:bg-slate-800"><b>{item.name}</b><br /><span className="text-slate-400">{item.display_name}</span></button>)}</div> : null}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button onClick={calculateRoute} disabled={!origin || !destination || loadingRoute} className="touch-btn rounded-xl bg-accent-500 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50">{loadingRoute ? "Planning road route…" : "Plan real route"}</button>
          <button onClick={() => setObstacleMode((value) => !value)} className={`touch-btn rounded-xl border px-3 py-2 text-sm ${obstacleMode ? "border-red-400 bg-red-500/15" : "border-white/15"}`}>{obstacleMode ? "Obstacle placement on" : "Add map obstacle"}</button>
          {obstacles.length ? <button onClick={() => setObstacles([])} className="touch-btn rounded-xl border border-white/15 px-3 py-2 text-sm">Clear obstacles</button> : null}
          <button onClick={exportReport} disabled={!selected} className="touch-btn rounded-xl border border-white/15 px-3 py-2 text-sm disabled:opacity-40">Export JSON</button>
        </div>
        {loadingSearch ? <p className="text-xs text-cyan-300">Searching India…</p> : null}
        {error ? <p className="rounded-lg border border-red-400/20 bg-red-500/10 p-2 text-sm text-red-200">{error}</p> : null}
      </div>

      <div className="grid gap-4 xl:grid-cols-[2fr_360px]">
        <div className="panel h-[58vh] min-h-[430px] p-2 md:h-[68vh]"><MapViewDynamic center={center} hazards={hazards} selectedRoute={selected} origin={origin ? [origin.lat, origin.lon] : null} destination={destination ? [destination.lat, destination.lon] : null} vehiclePosition={vehiclePosition} travelledRoute={travelledRoute} rerouteRoute={rerouteRoute} obstacles={obstacles} onMapClick={(lat, lon) => { if (obstacleMode) setObstacles((items) => [...items, { id: crypto.randomUUID?.() || String(Date.now()), lat, lon, label: "DEMO obstacle" }]); }} /></div>

        <aside className="space-y-3">
          <div className="panel p-4">
            <h2 className="font-display text-lg">Simulation vehicle <span className="text-xs text-cyan-300">DEMO</span></h2>
            <div className="mt-3 flex flex-wrap gap-2"><button onClick={() => selected && setPlaying(true)} disabled={!selected || playing} className="touch-btn rounded-lg bg-accent-500 px-3 py-2 text-sm font-semibold text-slate-950 disabled:opacity-40">Start / Resume</button><button onClick={() => setPlaying(false)} className="touch-btn rounded-lg border border-white/15 px-3 py-2 text-sm">Pause</button><button onClick={resetSimulation} className="touch-btn rounded-lg border border-white/15 px-3 py-2 text-sm">Reset</button><button onClick={replay} disabled={!selected} className="touch-btn rounded-lg border border-white/15 px-3 py-2 text-sm disabled:opacity-40">Replay</button></div>
            <label className="mt-3 block text-xs text-slate-400">Simulation speed: {simulationSpeed}×</label><input type="range" min="1" max="8" value={simulationSpeed} onChange={(e) => setSimulationSpeed(Number(e.target.value))} className="w-full" />
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-800"><div className="h-full bg-cyan-400" style={{ width: `${progress}%` }} /></div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs"><div className="rounded-lg bg-slate-900 p-2"><span className="text-slate-400">Progress</span><b className="block">{progress.toFixed(1)}%</b></div><div className="rounded-lg bg-slate-900 p-2"><span className="text-slate-400">Route status</span><b className={deviation.status === "On Path" ? "block text-emerald-300" : "block text-red-300"}>{deviation.status}</b></div><div className="rounded-lg bg-slate-900 p-2"><span className="text-slate-400">Deviation</span><b className="block">{Math.round(deviation.distance)} m</b></div><div className="rounded-lg bg-slate-900 p-2"><span className="text-slate-400">Speed</span><b className="block">DEMO</b></div></div>
          </div>

          <div className="panel p-4"><h2 className="font-display text-lg">Route alternatives</h2>{routes.length === 0 ? <p className="mt-2 text-sm text-slate-400">No route selected.</p> : null}<div className="mt-2 max-h-44 space-y-2 overflow-auto">{routes.map((route, index) => <button key={index} onClick={() => setSelected(route)} className={`w-full rounded-xl border p-3 text-left text-sm ${selected === route ? "border-cyan-400 bg-cyan-500/10" : "border-white/10"}`}><b>Option {index + 1}</b><br /><span className="text-xs text-slate-300">{formatDistance(route.distance_m)} · {formatDuration(route.duration_s)}</span><br /><span className="text-xs text-amber-300">Risk {route.risk_score.toFixed(1)} · {route.risk_summary.hazard_count_near_route} nearby hazards</span></button>)}</div></div>

          <div className="panel p-4"><h2 className="font-display text-lg">Reroute events</h2>{rerouteEvents.length ? rerouteEvents.map((event, index) => <p key={index} className="mt-2 rounded-lg border border-orange-400/20 bg-orange-500/10 p-2 text-xs text-orange-200">{event}</p>) : <p className="mt-2 text-sm text-slate-400">No rerouting event.</p>}</div>

          <div className="panel p-4"><h2 className="font-display text-lg">Recent sessions</h2>{history.length ? history.slice(0, 5).map((item) => <p key={String(item.id)} className="mt-2 border-t border-white/10 pt-2 text-xs text-slate-300"><b>{String(item.origin)} → {String(item.destination)}</b><br />{formatDistance(Number(item.distance_m))} · stored locally</p>) : <p className="mt-2 text-sm text-slate-400">No stored route sessions.</p>}</div>
        </aside>
      </div>
    </section>
  );
}
