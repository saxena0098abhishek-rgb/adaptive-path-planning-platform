export type Hazard = {
  id: number;
  category: string;
  severity: number;
  latitude: number;
  longitude: number;
  description?: string | null;
  photo_path?: string | null;
  status: string;
  source?: string;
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

export type DetectionItem = {
  label: string;
  confidence: number;
  bbox: [number, number, number, number];
  object_group: string;
  hazard_review: boolean;
  review_note?: string | null;
  distance_estimate_m?: number | null;
  distance_range_m?: [number, number] | null;
  distance_method?: string | null;
  track_id?: number | null;
};

export type DetectionResponse = {
  id?: number;
  model_name: string;
  model_configured: boolean;
  detections: DetectionItem[];
  processing_ms: number;
  image_url?: string | null;
  created_at?: string;
  message: string;
  width?: number;
  height?: number;
};

export type DetectionFrameResponse = DetectionResponse & {
  width: number;
  height: number;
};
