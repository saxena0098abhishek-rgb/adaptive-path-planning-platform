import { describe, expect, it } from "vitest";

import { analyzeRouteHazards, chooseSaferAlternative } from "@/lib/route-hazards";
import type { Hazard, RouteAlternative } from "@/types";

const route: [number, number][] = [
  [12.9716, 77.5946],
  [12.9716, 77.6046],
];

function hazard(id: number, latitude: number, longitude: number, status: string = "verified"): Hazard {
  return {
    id,
    category: "pothole",
    severity: 4,
    latitude,
    longitude,
    status,
    created_at: "2026-12-20T00:00:00Z",
  };
}

function alternative(geometry: [number, number][], risk: number): RouteAlternative {
  return {
    distance_m: 1000,
    duration_s: 120,
    geometry,
    risk_score: risk,
    risk_summary: {
      hazard_count_near_route: 0,
      nearby_hazards: [],
      uncertainty_note: "test fixture",
      confidence: "low",
    },
  };
}

describe("route hazard analysis", () => {
  it("detects only valid, active hazards ahead and close to the route from live GPS", () => {
    const result = analyzeRouteHazards(
      [12.9716, 77.595],
      8,
      route,
      [
        hazard(1, 12.9716, 77.599),
        hazard(2, 12.9716, 77.5947),
        hazard(3, 12.973, 77.599),
        hazard(4, 12.9716, 77.599, "resolved"),
        { ...hazard(5, 12.9716, 77.599), latitude: 91 },
      ],
    );

    expect(result.gpsOnRoute).toBe(true);
    expect(result.affectedHazards.map((item) => item.id)).toEqual([1]);
    expect(result.invalidHazardCount).toBe(1);
  });

  it("does not claim a route hazard when GPS is missing or off the selected route", () => {
    expect(analyzeRouteHazards(null, null, route, [hazard(1, 12.9716, 77.599)]).affectedHazards).toEqual([]);
    const offRoute = analyzeRouteHazards([12.98, 77.595], 8, route, [hazard(1, 12.9716, 77.599)]);
    expect(offRoute.gpsOnRoute).toBe(false);
    expect(offRoute.affectedHazards).toEqual([]);
  });

  it("chooses an available route that avoids verified hazards before comparing risk scores", () => {
    const throughHazard = alternative(route, 5);
    const aroundHazard = alternative([
      [12.973, 77.5946],
      [12.973, 77.6046],
    ], 25);

    expect(chooseSaferAlternative([throughHazard, aroundHazard], [hazard(1, 12.9716, 77.599)])).toBe(aroundHazard);
  });
});
