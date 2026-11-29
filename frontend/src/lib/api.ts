import { API_BASE } from "@/lib/config";
import type { Hazard, RouteAlternative, SimulationResult } from "@/types";

async function handle<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `Request failed with ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export async function getHazards(): Promise<Hazard[]> {
  const res = await fetch(`${API_BASE}/hazards`, { cache: "no-store" });
  return handle<Hazard[]>(res);
}

export async function getDashboardSummary(): Promise<Record<string, unknown>> {
  const res = await fetch(`${API_BASE}/dashboard/summary`, { cache: "no-store" });
  return handle<Record<string, unknown>>(res);
}

export async function createHazardReport(formData: FormData): Promise<Hazard> {
  const res = await fetch(`${API_BASE}/hazards`, {
    method: "POST",
    body: formData,
  });
  return handle<Hazard>(res);
}

export async function planRoute(origin: { lat: number; lon: number }, destination: { lat: number; lon: number }) {
  const res = await fetch(`${API_BASE}/routing/plan`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ origin, destination, alternatives: true }),
  });
  return handle<{ provider: string; alternatives: RouteAlternative[]; disclaimer: string }>(res);
}

export async function uploadDetection(file: File) {
  const fd = new FormData();
  fd.append("image", file);
  const res = await fetch(`${API_BASE}/detections/image`, {
    method: "POST",
    body: fd,
  });
  return handle<Record<string, unknown>>(res);
}

export async function runSimulation(payload: {
  scenario_name: string;
  duration_s: number;
  step_ms: number;
  ego_start_speed_mps: number;
}) {
  const start = await fetch(`${API_BASE}/simulation/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const started = await handle<{ session_id: number }>(start);
  const result = await fetch(`${API_BASE}/simulation/${started.session_id}`);
  return handle<SimulationResult>(result);
}

export async function getIntegrationStatus() {
  const res = await fetch(`${API_BASE}/integrations/status`, { cache: "no-store" });
  return handle<Record<string, unknown>>(res);
}
