"use client";

import { useState } from "react";

import { uploadDetection } from "@/lib/api";

export default function AIDetectionPage() {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const detect = async () => {
    if (!file) return;
    setLoading(true);
    setError("");
    try {
      const response = await uploadDetection(file);
      setResult(response);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Detection failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="space-y-4">
      <h1 className="font-display text-2xl">AI Camera Hazard Detection</h1>
      <p className="text-sm text-slate-300">
        Upload or capture an image to run hazard detection. If no configured model is available, the system reports model-unavailable honestly.
      </p>

      <div className="panel space-y-3 p-4">
        <input type="file" accept="image/*" capture="environment" className="touch-btn w-full rounded-xl border border-white/10 bg-surface-700 p-3" onChange={(e) => setFile(e.target.files?.[0] || null)} />
        <button disabled={!file || loading} onClick={detect} className="touch-btn rounded-xl bg-accent-500 px-4 py-3 font-semibold text-slate-950 disabled:opacity-40">
          {loading ? "Running Detection..." : "Run Detection"}
        </button>
      </div>

      {error ? <p className="text-sm text-red-300">{error}</p> : null}

      {result ? (
        <div className="panel p-4">
          <p className="text-sm text-slate-200">Model: {String(result.model_name)} | Configured: {String(result.model_configured)}</p>
          <p className="mt-1 text-sm text-slate-300">{String(result.message)}</p>
          <pre className="mt-3 overflow-auto rounded-xl border border-white/10 bg-surface-900 p-3 text-xs">{JSON.stringify(result.detections, null, 2)}</pre>
        </div>
      ) : null}
    </section>
  );
}
