"use client";

import { useEffect, useState } from "react";

import { LabPanel } from "@/components/simulation/LabPanel";
import { getIntegrationStatus } from "@/lib/api";

export default function LabPage() {
  const [integration, setIntegration] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const loadStatus = () => {
    setLoading(true);
    setError("");
    getIntegrationStatus()
      .then(setIntegration)
      .catch((e) => setError(e instanceof Error ? e.message : "Integration status unavailable"))
      .finally(() => setLoading(false));
  };

  useEffect(loadStatus, []);

  return (
    <section className="space-y-4">
      <h1 className="font-display text-2xl">Autonomous Driving Laboratory</h1>
      <p className="text-sm text-slate-300">
        DEMO/SIMULATION MODE — this interface does not control real vehicles or claim real-world Indian-road testing.
      </p>

      <div className="panel p-4 text-sm">
        {loading ? (
          <p>Checking integrations…</p>
        ) : (
          <>
            <p>CARLA status: {String((integration?.carla as Record<string, unknown> | undefined)?.status ?? "unknown")}</p>
            <p>MATLAB status: {String((integration?.matlab as Record<string, unknown> | undefined)?.status ?? "unknown")}</p>
          </>
        )}
        {error ? <p className="mt-2 text-red-300">{error}</p> : null}
        <button onClick={loadStatus} className="mt-3 rounded-lg border border-white/15 px-3 py-2">
          Retry status
        </button>
      </div>

      <LabPanel />
    </section>
  );
}
