import type { Hazard, RouteAlternative } from "@/types";

export type LatLon = [number, number];

export type RouteHazardAnalysis = {
  gpsOnRoute: boolean;
  invalidHazardCount: number;
  affectedHazards: Hazard[];
};

const EARTH_RADIUS_M = 6_371_000;
const ROUTE_HAZARD_RADIUS_M = 60;

function validCoordinate(point: unknown): point is LatLon {
  return Array.isArray(point)
    && point.length >= 2
    && Number.isFinite(point[0])
    && Number.isFinite(point[1])
    && point[0] >= -90 && point[0] <= 90
    && point[1] >= -180 && point[1] <= 180;
}

export function isValidHazard(hazard: unknown): hazard is Hazard {
  if (!hazard || typeof hazard !== "object") return false;
  const record = hazard as Partial<Hazard>;
  return Number.isInteger(record.id)
    && typeof record.category === "string"
    && typeof record.status === "string"
    && Number.isFinite(record.latitude)
    && Number(record.latitude) >= -90 && Number(record.latitude) <= 90
    && Number.isFinite(record.longitude)
    && Number(record.longitude) >= -180 && Number(record.longitude) <= 180
    && Number.isFinite(record.severity)
    && Number(record.severity) >= 1 && Number(record.severity) <= 5;
}

function haversine(a: LatLon, b: LatLon): number {
  const radians = Math.PI / 180;
  const dLat = (b[0] - a[0]) * radians;
  const dLon = (b[1] - a[1]) * radians;
  const lat1 = a[0] * radians;
  const lat2 = b[0] * radians;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

type Projection = { distanceM: number; alongM: number };

function projectToRoute(point: LatLon, route: LatLon[]): Projection | null {
  if (route.length < 2 || route.some((coordinate) => !validCoordinate(coordinate))) return null;

  const radians = Math.PI / 180;
  const latitudeScale = Math.cos(point[0] * radians) * EARTH_RADIUS_M * radians;
  const longitudeScale = EARTH_RADIUS_M * radians;
  let travelledM = 0;
  let best: Projection | null = null;

  for (let index = 0; index < route.length - 1; index += 1) {
    const start = route[index];
    const end = route[index + 1];
    const ax = (start[1] - point[1]) * longitudeScale;
    const ay = (start[0] - point[0]) * latitudeScale;
    const bx = (end[1] - point[1]) * longitudeScale;
    const by = (end[0] - point[0]) * latitudeScale;
    const dx = bx - ax;
    const dy = by - ay;
    const segmentLength = haversine(start, end);
    const lengthSquared = dx * dx + dy * dy;
    const fraction = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared));
    const distanceM = Math.hypot(ax + fraction * dx, ay + fraction * dy);

    if (!best || distanceM < best.distanceM) best = { distanceM, alongM: travelledM + fraction * segmentLength };
    travelledM += segmentLength;
  }
  return best;
}

export function analyzeRouteHazards(
  vehicle: LatLon | null,
  accuracyM: number | null,
  route: LatLon[],
  hazards: Hazard[],
): RouteHazardAnalysis {
  const validHazards = hazards.filter(isValidHazard);
  const invalidHazardCount = hazards.length - validHazards.length;
  if (!vehicle || !validCoordinate(vehicle) || !Number.isFinite(accuracyM) || accuracyM == null || accuracyM < 0) {
    return { gpsOnRoute: false, invalidHazardCount, affectedHazards: [] };
  }

  const vehicleProjection = projectToRoute(vehicle, route);
  if (!vehicleProjection) return { gpsOnRoute: false, invalidHazardCount, affectedHazards: [] };

  const gpsRouteToleranceM = Math.min(500, Math.max(100, accuracyM * 1.5));
  if (vehicleProjection.distanceM > gpsRouteToleranceM) {
    return { gpsOnRoute: false, invalidHazardCount, affectedHazards: [] };
  }

  const aheadToleranceM = Math.max(25, accuracyM);
  const affectedHazards = validHazards.filter((hazard) => {
    if (hazard.duplicate_of_id || !["pending_verification", "verified"].includes(hazard.status)) return false;
    const projection = projectToRoute([hazard.latitude, hazard.longitude], route);
    return projection !== null
      && projection.distanceM <= ROUTE_HAZARD_RADIUS_M
      && projection.alongM >= vehicleProjection.alongM - aheadToleranceM;
  });

  return { gpsOnRoute: true, invalidHazardCount, affectedHazards };
}

export function chooseSaferAlternative(routes: RouteAlternative[], hazards: Hazard[]): RouteAlternative | null {
  const confirmedHazards = hazards.filter((hazard) => isValidHazard(hazard)
    && hazard.status === "verified"
    && !hazard.duplicate_of_id);
  const usableRoutes = routes.filter((route) => route.geometry.length >= 2 && route.geometry.every(validCoordinate));
  if (!usableRoutes.length) return null;

  return [...usableRoutes].sort((a, b) => {
    const hazardCountDifference = countConfirmedHazardsOnRoute(a, confirmedHazards) - countConfirmedHazardsOnRoute(b, confirmedHazards);
    if (hazardCountDifference) return hazardCountDifference;
    const riskDifference = (Number.isFinite(a.risk_score) ? a.risk_score : Number.POSITIVE_INFINITY)
      - (Number.isFinite(b.risk_score) ? b.risk_score : Number.POSITIVE_INFINITY);
    return riskDifference || a.duration_s - b.duration_s;
  })[0];
}

export function countConfirmedHazardsOnRoute(route: RouteAlternative, hazards: Hazard[]): number {
  return hazards.filter((hazard) => isValidHazard(hazard)
    && hazard.status === "verified"
    && !hazard.duplicate_of_id)
    .reduce((count, hazard) => {
      const projection = projectToRoute([hazard.latitude, hazard.longitude], route.geometry);
      return count + (projection && projection.distanceM <= ROUTE_HAZARD_RADIUS_M ? 1 : 0);
    }, 0);
}
