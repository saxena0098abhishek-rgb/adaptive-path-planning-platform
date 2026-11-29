export type Hazard = {
  id: number;
  category: string;
  severity: number;
  latitude: number;
  longitude: number;
  description?: string | null;
  photo_path?: string | null;
  status: string;
  created_at: string;
  duplicate_of_id?: number | null;
};

export type RouteAlternative = {
  distance_m: number;
  duration_s: number;
  geometry: [number, number][];
  risk_score: number;
  risk_summary: {
    hazard_count_near_route: number;
    nearby_hazards: Array<Record<string, unknown>>;
    uncertainty_note: string;
    confidence: string;
  };
};

export type SimulationResult = {
  session_id: number;
  metrics: Record<string, unknown>;
  timeline: Array<Record<string, unknown>>;
};
