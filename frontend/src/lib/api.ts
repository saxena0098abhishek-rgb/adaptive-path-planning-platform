import { API_BASE } from "@/lib/config";
import { supabaseClient } from "@/lib/supabase";
import type { DetectionFrameResponse, DetectionResponse, Hazard, RouteAlternative, SimulationResult } from "@/types";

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
      throw new Error("Could not reach the backend API. Check the connection, NEXT_PUBLIC_API_URL, and the backend CORS allowlist.");
    }
    throw error;
  }
}

async function getMutationHeaders(): Promise<Record<string, string>> {
  if (!supabaseClient) return {};
  try {
    let { data } = await supabaseClient.auth.getSession();
    if (!data.session) {
      const signedIn = await supabaseClient.auth.signInAnonymously();
      data = signedIn.data;
    }
    const token = data.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export async function getHazards(filters: { category?: string; max_age_hours?: number; limit?: number } = {}): Promise<Hazard[]> {
  const query = new URLSearchParams();
  if (filters.category) query.set("category", filters.category);
  if (filters.max_age_hours != null) query.set("max_age_hours", String(filters.max_age_hours));
  if (filters.limit != null) query.set("limit", String(filters.limit));
  const suffix = query.size ? `?${query.toString()}` : "";
  return request<Hazard[]>(`${API_BASE}/hazards${suffix}`);
}

export async function getDashboardSummary(): Promise<Record<string, unknown>> {
  return request<Record<string, unknown>>(`${API_BASE}/dashboard/summary`);
}

export async function createHazardReport(formData: FormData): Promise<Hazard> {
  const headers = await getMutationHeaders();
  return request<Hazard>(`${API_BASE}/hazards`, { method: "POST", body: formData, headers });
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

export async function uploadDetection(file: File): Promise<DetectionResponse> {
  const fd = new FormData();
  fd.append("image", file);
  const headers = await getMutationHeaders();
  return request<DetectionResponse>(`${API_BASE}/detections/image`, { method: "POST", body: fd, headers });
}

export async function detectCameraFrame(frame: Blob): Promise<DetectionFrameResponse> {
  const fd = new FormData();
  fd.append("image", frame, "camera-frame.jpg");
  const headers = await getMutationHeaders();
  return request<DetectionFrameResponse>(`${API_BASE}/detections/frame`, { method: "POST", body: fd, headers });
}

export async function runSimulation(payload: { scenario_name: string; duration_s: number; step_ms: number; ego_start_speed_mps: number }) {
  const headers = await getMutationHeaders();
  const started = await request<{ session_id: number }>(`${API_BASE}/simulation/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(payload),
  });
  return request<SimulationResult>(`${API_BASE}/simulation/${started.session_id}`);
}

export async function getIntegrationStatus() {
  return request<Record<string, unknown>>(`${API_BASE}/integrations/status`);
}
