"use client";

import { useMemo, useState } from "react";

import { runSimulation } from "@/lib/api";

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

export function LabPanel() {
  const [scenario, setScenario] = useState("village_road");
  const [duration, setDuration] = useState(20);
  const [speed, setSpeed] = useState(6);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string>("");

  const metrics = useMemo(() => (result?.metrics as Record<string, unknown> | undefined) || null, [result]);

  const run = async () => {
    setRunning(true);
    setError("");
    try {
      const response = await runSimulation({
        scenario_name: scenario,
        duration_s: duration,
        step_ms: 200,
        ego_start_speed_mps: speed,
      });
      setResult(response as unknown as Record<string, unknown>);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to run simulation");
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="grid gap-4 lg:grid-cols-5">
      <div className="panel space-y-3 p-4 lg:col-span-2">
        <h2 className="font-display text-lg">Simulation Controls</h2>
        <label className="block text-sm">
          Scenario
          <select className="touch-btn mt-1 w-full rounded-xl border border-white/10 bg-surface-700 p-3" value={scenario} onChange={(e) => setScenario(e.target.value)}>
            {scenarios.map((s) => (
              <option key={s} value={s}>
                {s.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          Duration (s)
          <input type="number" min={5} max={300} value={duration} onChange={(e) => setDuration(Number(e.target.value))} className="touch-btn mt-1 w-full rounded-xl border border-white/10 bg-surface-700 p-3" />
        </label>
        <label className="block text-sm">
          Initial speed (m/s)
          <input type="number" min={0} max={30} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="touch-btn mt-1 w-full rounded-xl border border-white/10 bg-surface-700 p-3" />
        </label>
        <button onClick={run} disabled={running} className="touch-btn w-full rounded-xl bg-accent-500 px-4 py-3 font-semibold text-slate-950 disabled:opacity-40">
          {running ? "Running..." : "Start Simulation"}
        </button>
        {error ? <p className="text-sm text-red-300">{error}</p> : null}
      </div>

      <div className="panel p-4 lg:col-span-3">
        <h3 className="font-display text-lg">Evaluation Metrics</h3>
        {!metrics ? (
          <p className="mt-3 text-sm text-slate-300">Run a scenario to generate measured metrics from the simulation engine.</p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {Object.entries(metrics).map(([key, value]) => (
              <article key={key} className="rounded-xl border border-white/10 bg-surface-700 p-3">
                <p className="text-xs uppercase tracking-wide text-slate-400">{key.replaceAll("_", " ")}</p>
                <p className="mt-1 text-lg font-semibold text-white">{String(value)}</p>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
