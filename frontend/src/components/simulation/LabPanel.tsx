"use client";

import { useEffect, useMemo, useState } from "react";

import { getIntegrationStatus, runSimulation } from "@/lib/api";
import type { SimulationResult } from "@/types";

const scenarios = [
  "village_road",
  "urban_intersection",
  "highway_merging",
  "busy_market_road",
  "cattle_crossing",
  "pedestrian_crossing",
  "static_obstacle",
  "sudden_obstacle",
  "mixed_traffic",
];

type Point = [number, number];
type SimulationTrack = { id: number; category: string; x: number; y: number };
type SimulationFrame = {
  t: number;
  ego: { x: number; y: number; speed: number };
  tracks: SimulationTrack[];
  selected_path: Point[];
  planner: { found_path: boolean; is_detouring: boolean; replan_event: boolean };
  decision_state: string;
};
type PlaybackState = "idle" | "playing" | "paused" | "finished";

function parseFrame(value: Record<string, unknown>): SimulationFrame | null {
  const ego = value.ego as Record<string, unknown> | undefined;
  if (
    typeof value.t !== "number" ||
    !ego ||
    typeof ego.x !== "number" ||
    typeof ego.y !== "number" ||
    typeof ego.speed !== "number"
  ) {
    return null;
  }

  const tracks = Array.isArray(value.tracks)
    ? value.tracks.flatMap((item): SimulationTrack[] => {
        if (!item || typeof item !== "object") return [];
        const track = item as Record<string, unknown>;
        if (typeof track.x !== "number" || typeof track.y !== "number") return [];
        return [{
          id: typeof track.id === "number" ? track.id : 0,
          category: typeof track.category === "string" ? track.category : "obstacle",
          x: track.x,
          y: track.y,
        }];
      })
    : [];
  const selectedPath = Array.isArray(value.selected_path)
    ? value.selected_path.flatMap((point): Point[] =>
        Array.isArray(point) && typeof point[0] === "number" && typeof point[1] === "number"
          ? [[point[0], point[1]]]
          : [],
      )
    : [];
  const planner = value.planner as Record<string, unknown> | undefined;

  return {
    t: value.t,
    ego: { x: ego.x, y: ego.y, speed: ego.speed },
    tracks,
    selected_path: selectedPath,
    planner: {
      found_path: planner?.found_path === true,
      is_detouring: planner?.is_detouring === true,
      replan_event: planner?.replan_event === true,
    },
    decision_state: typeof value.decision_state === "string" ? value.decision_state : "UNKNOWN",
  };
}

function metricNumber(metrics: Record<string, unknown> | null, key: string): number | null {
  const value = metrics?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function LabPanel() {
  const [scenario, setScenario] = useState("village_road");
  const [duration, setDuration] = useState(20);
  const [speed, setSpeed] = useState(6);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [frames, setFrames] = useState<SimulationFrame[]>([]);
  const [frameIndex, setFrameIndex] = useState(0);
  const [playbackState, setPlaybackState] = useState<PlaybackState>("idle");
  const [hasStartedPlayback, setHasStartedPlayback] = useState(false);
  const [error, setError] = useState<string>("");

  const [integrationStatus, setIntegrationStatus] = useState<Record<string, unknown> | null>(null);
  const [integrationError, setIntegrationError] = useState("");

  const metrics = result?.metrics ?? null;
  const frame = frames[frameIndex] ?? null;
  const view = useMemo(() => {
    const allX = frames.flatMap((item) => [item.ego.x, ...item.selected_path.map((point) => point[0])]);
    const minX = Math.min(0, ...allX);
    const maxX = Math.max(18, ...allX);
    const mapX = (x: number) => 38 + ((x - minX) / Math.max(1, maxX - minX)) * 704;
    const mapY = (y: number) => 210 - ((y + 3) / 6) * 156;
    return { minX, maxX, mapX, mapY };
  }, [frames]);

  useEffect(() => {
    if (playbackState !== "playing" || frames.length < 2) return;
    const timer = window.setInterval(() => {
      setFrameIndex((current) => Math.min(current + 1, frames.length - 1));
    }, 180);
    return () => window.clearInterval(timer);
  }, [frames.length, playbackState]);

  useEffect(() => {
    if (playbackState === "playing" && frames.length > 0 && frameIndex >= frames.length - 1) {
      setPlaybackState("finished");
    }
  }, [frameIndex, frames.length, playbackState]);

  useEffect(() => {
    let active = true;
    getIntegrationStatus()
      .then((status) => {
        if (active) setIntegrationStatus(status);
      })
      .catch((integrationRequestError) => {
        if (active) setIntegrationError(integrationRequestError instanceof Error ? integrationRequestError.message : "Could not check integration status.");
      });
    return () => { active = false; };
  }, []);

  const run = async () => {
    setRunning(true);
    setError("");
    setPlaybackState("idle");
    setHasStartedPlayback(false);
    setFrames([]);
    setResult(null);
    try {
      const response = await runSimulation({
        scenario_name: scenario,
        duration_s: duration,
        step_ms: 200,
        ego_start_speed_mps: speed,
      });
      const parsedFrames = response.timeline.map(parseFrame).filter((item): item is SimulationFrame => item !== null);
      if (parsedFrames.length === 0) throw new Error("The simulation returned no usable timeline frames.");
      setResult(response);
      setFrames(parsedFrames);
      setFrameIndex(0);
      setPlaybackState("paused");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to run simulation");
    } finally {
      setRunning(false);
    }
  };

  const resetPlayback = () => {
    setFrameIndex(0);
    setHasStartedPlayback(false);
    setPlaybackState("paused");
  };

  const routePoints = frame?.selected_path ?? [];
  const routePolyline = routePoints.map(([x, y]) => `${view.mapX(x)},${view.mapY(y)}`).join(" ");
  const originalPolyline = `${view.mapX(view.minX)},${view.mapY(0)} ${view.mapX(view.maxX)},${view.mapY(0)}`;

  return (
    <section className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[minmax(260px,0.8fr)_minmax(0,1.7fr)]">
        <div className="panel space-y-4 p-4">
          <div>
            <h2 className="font-display text-lg">Scenario setup</h2>
            <p className="mt-1 text-xs text-slate-400">Deterministic synthetic obstacles; no live sensor feed.</p>
          </div>
          <div className="rounded-xl border border-white/10 bg-surface-700 p-3 text-xs">
            <p className="font-semibold text-slate-200">External integration status</p>
            {integrationError ? <p role="alert" className="mt-2 text-red-300">{integrationError}</p> : null}
            {integrationStatus ? (
              <div className="mt-2 grid grid-cols-2 gap-2 text-slate-300">
                <span>CARLA: <b>{String((integrationStatus.carla as Record<string, unknown> | undefined)?.status ?? "unknown")}</b></span>
                <span>MATLAB: <b>{String((integrationStatus.matlab as Record<string, unknown> | undefined)?.status ?? "unknown")}</b></span>
                <span className="col-span-2">Real sensor/control: <b>not available by this backend</b></span>
              </div>
            ) : !integrationError ? <p className="mt-2 text-slate-400">Checking adapters…</p> : null}
          </div>
          <label className="block text-sm">
            Road scenario
            <select className="touch-btn mt-1 w-full rounded-xl border border-white/10 bg-surface-700 p-3" value={scenario} onChange={(e) => setScenario(e.target.value)}>
              {scenarios.map((s) => <option key={s} value={s}>{s.replaceAll("_", " ")}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm">
              Duration (s)
              <input type="number" min={5} max={300} value={duration} onChange={(e) => setDuration(Math.min(300, Math.max(5, Number(e.target.value))))} className="touch-btn mt-1 w-full rounded-xl border border-white/10 bg-surface-700 p-3" />
            </label>
            <label className="block text-sm">
              Initial speed
              <div className="relative mt-1">
                <input type="number" min={0} max={30} value={speed} onChange={(e) => setSpeed(Math.min(30, Math.max(0, Number(e.target.value))))} className="touch-btn w-full rounded-xl border border-white/10 bg-surface-700 p-3 pr-12" />
                <span className="absolute right-3 top-3 text-xs text-slate-400">m/s</span>
              </div>
            </label>
          </div>
          <button onClick={run} disabled={running} className="touch-btn w-full rounded-xl bg-accent-500 px-4 py-3 font-semibold text-slate-950 disabled:opacity-40">
            {running ? "Computing scenario…" : "Generate simulation run"}
          </button>
          {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : null}
          {frames.length > 0 ? (
            <div className="flex flex-wrap gap-2 border-t border-white/10 pt-4">
              {playbackState === "playing" ? (
                <button onClick={() => setPlaybackState("paused")} className="touch-btn rounded-lg border border-white/15 px-3 py-2 text-sm">Pause</button>
              ) : (
                <button onClick={() => { setHasStartedPlayback(true); setPlaybackState("playing"); }} disabled={playbackState === "finished"} className="touch-btn rounded-lg border border-white/15 px-3 py-2 text-sm disabled:opacity-40">
                  {hasStartedPlayback ? "Resume" : "Start playback"}
                </button>
              )}
              <button onClick={resetPlayback} className="touch-btn rounded-lg border border-white/15 px-3 py-2 text-sm">Reset</button>
              <span className="self-center text-xs text-slate-400">Recorded run playback · 5.6× accelerated</span>
            </div>
          ) : null}
        </div>

        <div className="panel min-w-0 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="font-display text-lg">Local path-planning view</h2>
              <p className="mt-1 text-xs text-slate-400">A* on a simplified local road corridor · synthetic scenario playback</p>
            </div>
            {frame ? <span className="rounded-full border border-white/10 px-3 py-1 text-xs text-slate-300">{frame.decision_state.replaceAll("_", " ")}</span> : null}
          </div>
          <div className="mt-4 overflow-hidden rounded-xl border border-white/10 bg-slate-950/70">
            {frame ? (
              <svg role="img" aria-label="Simulation playback showing nominal path, A-star path, obstacles, and vehicle" viewBox="0 0 780 250" className="block h-auto w-full">
                <rect x="38" y="54" width="704" height="156" rx="8" fill="#0c1726" />
                <line x1="38" y1="54" x2="742" y2="54" stroke="#334155" strokeDasharray="5 5" />
                <line x1="38" y1="210" x2="742" y2="210" stroke="#334155" strokeDasharray="5 5" />
                <line x1="38" y1="132" x2="742" y2="132" stroke="#475569" strokeDasharray="7 8" />
                <polyline points={originalPolyline} fill="none" stroke="#94a3b8" strokeWidth="2" strokeDasharray="6 6" />
                {frame.planner.found_path && routePoints.length > 1 ? <polyline points={routePolyline} fill="none" stroke="#34d399" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" /> : null}
                {frame.tracks.map((track) => (
                  <g key={`${track.id}-${track.category}`}>
                    <circle cx={view.mapX(track.x)} cy={view.mapY(track.y)} r="8" fill="#fb7185" stroke="#ffe4e6" strokeWidth="2" />
                    <text x={view.mapX(track.x)} y={view.mapY(track.y) - 13} textAnchor="middle" fill="#fecdd3" fontSize="10">{track.category}</text>
                  </g>
                ))}
                <circle cx={view.mapX(frame.ego.x)} cy={view.mapY(frame.ego.y)} r="8" fill="#38bdf8" stroke="#e0f2fe" strokeWidth="2" />
                <text x="42" y="30" fill="#94a3b8" fontSize="11">Simplified corridor boundaries · not a geographic map</text>
              </svg>
            ) : (
              <div className="grid min-h-56 place-items-center px-6 text-center text-sm text-slate-400">Generate a scenario run to view tracked obstacles and the planned path.</div>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-400">
            <span className="flex items-center gap-2"><i className="h-2 w-5 border-t-2 border-dashed border-slate-400" />Nominal centerline</span>
            <span className="flex items-center gap-2"><i className="h-1 w-5 bg-emerald-400" />A* planned route</span>
            <span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-sky-400" />Vehicle</span>
            <span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-rose-400" />Scenario obstacle</span>
          </div>
          {frame ? (
            <div className="mt-4 space-y-2">
              <input aria-label="Playback position" type="range" min={0} max={Math.max(0, frames.length - 1)} value={frameIndex} onChange={(e) => { setFrameIndex(Number(e.target.value)); setPlaybackState("paused"); }} className="w-full accent-emerald-400" />
              <div className="flex justify-between text-xs text-slate-400">
                <span>t = {frame.t.toFixed(1)} s · {frameIndex + 1}/{frames.length} frames</span>
                <span>{frame.ego.speed.toFixed(1)} m/s · {frame.tracks.length} tracked obstacles</span>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <div className="panel p-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 className="font-display text-lg">Run measurements</h3>
            <p className="mt-1 text-xs text-slate-400">Simulation metrics only; no detection accuracy or real-world safety claim.</p>
          </div>
          {metrics ? <span className="text-xs text-slate-400">Scenario: {scenario.replaceAll("_", " ")}</span> : null}
        </div>
        {!metrics ? (
          <p className="mt-3 text-sm text-slate-300">Run a scenario to record planner timing, reroutes, and collision checks.</p>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              ["Reroute events", metricNumber(metrics, "reroute_events")],
              ["Modeled collisions", metricNumber(metrics, "collision_count")],
              ["Planner success", metricNumber(metrics, "planning_success_rate") === null ? null : `${(Number(metrics.planning_success_rate) * 100).toFixed(0)}%`],
              ["Mean A* time", metricNumber(metrics, "replanning_latency_ms") === null ? null : `${Number(metrics.replanning_latency_ms).toFixed(2)} ms`],
              ["Mean speed", metricNumber(metrics, "average_speed") === null ? null : `${Number(metrics.average_speed).toFixed(1)} m/s`],
              ["Goal reached", typeof metrics.goal_completion === "boolean" ? (metrics.goal_completion ? "Yes" : "No") : null],
            ].map(([label, value]) => (
              <article key={String(label)} className="rounded-xl border border-white/10 bg-surface-700 p-3">
                <p className="text-xs text-slate-400">{String(label)}</p>
                <p className="mt-1 text-lg font-semibold text-white">{value === null ? "—" : String(value)}</p>
              </article>
            ))}
          </div>
        )}
      </div>

      <div className="panel p-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 className="font-display text-lg">Integration status</h3>
            <p className="mt-1 text-xs text-slate-400">Real-time data and planner integration availability</p>
          </div>
          {integrationStatus ? (
            <span className="text-xs text-slate-400">Last checked: {new Date().toLocaleTimeString()}</span>
          ) : null}
        </div>
        {integrationError ? (
          <p className="mt-3 text-sm text-red-300">{integrationError}</p>
        ) : integrationStatus ? (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {Object.entries(integrationStatus).map(([key, value]) => (
              <article key={key} className="rounded-xl border border-white/10 bg-surface-700 p-3">
                <p className="text-xs text-slate-400">{String(key).replaceAll("_", " ")}</p>
                <p className="mt-1 text-lg font-semibold text-white">{String(value)}</p>
              </article>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-sm text-slate-300">Checking integration status...</p>
        )}
      </div>
    </section>
  );
}
