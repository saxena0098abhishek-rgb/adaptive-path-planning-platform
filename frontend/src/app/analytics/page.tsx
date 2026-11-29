"use client";

import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { getHazards } from "@/lib/api";
import type { Hazard } from "@/types";

export default function AnalyticsPage() {
  const [hazards, setHazards] = useState<Hazard[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    getHazards().then(setHazards).catch((e) => setError(e.message));
  }, []);

  const categoryData = useMemo(() => {
    const byCategory = new Map<string, number>();
    for (const h of hazards) byCategory.set(h.category, (byCategory.get(h.category) || 0) + 1);
    return Array.from(byCategory.entries()).map(([name, value]) => ({ name, value }));
  }, [hazards]);

  const severityData = useMemo(() => {
    const bucket = [1, 2, 3, 4, 5].map((s) => ({ severity: `S${s}`, count: 0 }));
    for (const h of hazards) {
      const idx = Math.max(1, Math.min(5, h.severity)) - 1;
      bucket[idx].count += 1;
    }
    return bucket;
  }, [hazards]);

  return (
    <section className="space-y-4">
      <h1 className="font-display text-2xl">Hazard Heatmap and Analytics</h1>
      <p className="text-sm text-slate-300">Charts use stored hazard records from the backend database.</p>

      {error ? <p className="text-sm text-red-300">{error}</p> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="panel h-72 p-4">
          <h2 className="font-display text-lg">Reports by Category</h2>
          <ResponsiveContainer width="100%" height="85%">
            <BarChart data={categoryData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
              <XAxis dataKey="name" tick={{ fill: "#cbd5e1", fontSize: 11 }} />
              <YAxis tick={{ fill: "#cbd5e1", fontSize: 11 }} />
              <Tooltip />
              <Bar dataKey="value" fill="#2dd4bf" />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="panel h-72 p-4">
          <h2 className="font-display text-lg">Severity Distribution</h2>
          <ResponsiveContainer width="100%" height="85%">
            <PieChart>
              <Pie data={severityData} dataKey="count" nameKey="severity" outerRadius={100} fill="#0ea5a4" />
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  );
}
