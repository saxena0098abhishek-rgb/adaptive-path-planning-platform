"use client";

import { useEffect, useState } from "react";

import { LabPanel } from "@/components/simulation/LabPanel";
import { getIntegrationStatus } from "@/lib/api";

export default function LabPage() {
  const [integration, setIntegration] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    getIntegrationStatus().then(setIntegration).catch(() => setIntegration(null));
  }, []);

  return (
    <section className="space-y-4">
      <h1 className="font-display text-2xl">Autonomous Driving Laboratory</h1>
      <p className="text-sm text-slate-300">
        Simulation-only decision and control framework. This interface does not control real vehicles.
      </p>

      <div className="panel p-4 text-sm">
        <p>CARLA status: {String((integration?.carla as Record<string, unknown> | undefined)?.status ?? "unknown")}</p>
        <p>MATLAB status: {String((integration?.matlab as Record<string, unknown> | undefined)?.status ?? "unknown")}</p>
      </div>

      <LabPanel />
    </section>
  );
}
