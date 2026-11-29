"use client";

import { FormEvent, useMemo, useState } from "react";

import { createHazardReport } from "@/lib/api";
import { useOfflineQueue } from "@/hooks/useOfflineQueue";

const categories = [
  "pothole",
  "open_manhole",
  "broken_road",
  "road_crack",
  "waterlogging",
  "speed_breaker",
  "road_construction",
  "debris",
  "accident",
  "cattle_or_animals",
  "pedestrian_crossing",
  "other",
];

export function HazardForm() {
  const [category, setCategory] = useState("pothole");
  const [severity, setSeverity] = useState("3");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [description, setDescription] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [status, setStatus] = useState<string>("");
  const [loading, setLoading] = useState(false);

  const { enqueue, queuedCount } = useOfflineQueue(async (item) => {
    const fd = new FormData();
    fd.append("category", item.category);
    fd.append("severity", item.severity);
    fd.append("latitude", item.latitude);
    fd.append("longitude", item.longitude);
    fd.append("description", item.description);
    await createHazardReport(fd);
  });

  const canSubmit = useMemo(() => category && severity && latitude && longitude, [category, severity, latitude, longitude]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      enqueue({ category, severity, latitude, longitude, description, createdAt: new Date().toISOString() });
      setStatus("Offline: report saved to queue and marked pending sync.");
      return;
    }

    setLoading(true);
    setStatus("");
    try {
      const fd = new FormData();
      fd.append("category", category);
      fd.append("severity", severity);
      fd.append("latitude", latitude);
      fd.append("longitude", longitude);
      fd.append("description", description);
      if (photo) fd.append("photo", photo);
      const response = await createHazardReport(fd);
      setStatus(`Report submitted with ID #${response.id}. Status: ${response.status}.`);
    } catch (error) {
      setStatus(error instanceof Error ? `Submission failed: ${error.message}` : "Submission failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={submit} className="panel space-y-4 p-4">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-lg">Report Road Hazard</h2>
        <span className="text-xs text-slate-300">Queued offline: {queuedCount}</span>
      </div>

      <label className="block text-sm">
        Category
        <select className="touch-btn mt-1 w-full rounded-xl border border-white/10 bg-surface-700 p-3" value={category} onChange={(e) => setCategory(e.target.value)}>
          {categories.map((item) => (
            <option key={item} value={item}>
              {item.replaceAll("_", " ")}
            </option>
          ))}
        </select>
      </label>

      <label className="block text-sm">
        Severity (1-5)
        <input
          className="touch-btn mt-1 w-full rounded-xl border border-white/10 bg-surface-700 p-3"
          type="number"
          min={1}
          max={5}
          value={severity}
          onChange={(e) => setSeverity(e.target.value)}
          required
        />
      </label>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          Latitude
          <input className="touch-btn mt-1 w-full rounded-xl border border-white/10 bg-surface-700 p-3" value={latitude} onChange={(e) => setLatitude(e.target.value)} required />
        </label>
        <label className="block text-sm">
          Longitude
          <input className="touch-btn mt-1 w-full rounded-xl border border-white/10 bg-surface-700 p-3" value={longitude} onChange={(e) => setLongitude(e.target.value)} required />
        </label>
      </div>

      <label className="block text-sm">
        Description
        <textarea
          className="mt-1 w-full rounded-xl border border-white/10 bg-surface-700 p-3"
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>

      <label className="block text-sm">
        Optional Photo
        <input className="touch-btn mt-1 w-full rounded-xl border border-white/10 bg-surface-700 p-3" type="file" accept="image/*" capture="environment" onChange={(e) => setPhoto(e.target.files?.[0] || null)} />
      </label>

      <button disabled={!canSubmit || loading} className="touch-btn w-full rounded-xl bg-accent-500 px-4 py-3 font-semibold text-slate-950 disabled:opacity-40">
        {loading ? "Submitting..." : "Submit Hazard"}
      </button>

      {status ? <p className="text-sm text-slate-200">{status}</p> : null}
    </form>
  );
}
