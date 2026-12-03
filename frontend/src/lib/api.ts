import { API_BASE } from "@/lib/config";
import type { Hazard, RouteAlternative, SimulationResult } from "@/types";

async function handle<T>(res: Response): Promise<T> {
  const contentType = res.headers.get("content-type") || "";
  const text = await res.text();

  if (!res.ok) {
    if (contentType.includes("application/json") && text) {
      try {
        const payload = JSON.parse(text) as { error?: { message?: string }; detail?: string };
        throw new Error(payload.error?.message || payload.detail || `Request failed with ${res.status}`);
      } catch (error) {
        if (error instanceof Error && error.message !== text) throw error;
      }
    }

    if (text.trim().startsWith("<!DOCTYPE") || text.trim().startsWith("<html")) {
      throw new Error(`The API returned an unexpected HTML response (${res.status}). Please retry.`);
    }
    throw new Error(text || `Request failed with ${res.status}`);
  }

  if (!contentType.includes("application/json") || !text) {
    throw new Error("The API returned an unexpected response format.");
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error("The API returned invalid JSON.");
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  try {
    const res = await fetch(url, { ...init, cache: init?.cache ?? "no-store" });
    return handle<T>(res);
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error("Could not reach the route service. Check your connection and retry.");
    }
    throw error;
  }
}

export async function getHazards(): Promise<Hazard[]> {
  return request<Hazard[]>(`${API_BASE}/hazards`);
}

export async function getDashboardSummary(): Promise<Record<string, unknown>> {
  return request<Record<string, unknown>>(`${API_BASE}/dashboard/summary`);
}

export async function createHazardReport(formData: FormData): Promise<Hazard> {
  return request<Hazard>(`${API_BASE}/hazards`, { method: "POST", body: formData });
}

export async function planRoute(origin: { lat: number; lon: number }, destination: { lat: number; lon: number }) {
  return request<{ provider: string; alternatives: RouteAlternative[]; disclaimer: string }>(`${API_BASE}/routing/plan`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ origin, destination, alternatives: true }),
  });
}

export type LocationSearchResult = {
  name: string;
  display_name: string;
  lat: number;
  lon: number;
  type?: string;
  category?: string;
  city?: string;
  state?: string;
  country?: string;
};

export async function searchLocations(query: string): Promise<LocationSearchResult[]> {
  const response = await request<{ provider: string; results: LocationSearchResult[] }>(
    `${API_BASE}/location/search?q=${encodeURIComponent(query)}&limit=8`,
  );
  return response.results;
}

export async function uploadDetection(file: File) {
  const fd = new FormData();
  fd.append("image", file);
  return request<Record<string, unknown>>(`${API_BASE}/detections/image`, { method: "POST", body: fd });
}

export async function runSimulation(payload: { scenario_name: string; duration_s: number; step_ms: number; ego_start_speed_mps: number }) {
  const started = await request<{ session_id: number }>(`${API_BASE}/simulation/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return request<SimulationResult>(`${API_BASE}/simulation/${started.session_id}`);
}

export async function getIntegrationStatus() {
  return request<Record<string, unknown>>(`${API_BASE}/integrations/status`);
}
