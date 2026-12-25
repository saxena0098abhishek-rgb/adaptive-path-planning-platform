from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
import polyline
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.hazard_report import HazardReport
from app.services.geo import min_distance_to_polyline

CATEGORY_WEIGHTS: dict[str, float] = {
    "pothole": 1.5,
    "open_manhole": 2.0,
    "open_manholes": 2.0,
    "broken_road": 1.6,
    "broken_edges": 1.6,
    "road_crack": 1.0,
    "crack": 1.0,
    "waterlogging": 1.2,
    "waterlogged_road": 1.2,
    "speed_breaker": 0.6,
    "road_construction": 1.4,
    "construction_zone": 1.4,
    "debris": 1.3,
    "accident": 2.0,
    "cattle_or_animals": 1.8,
    "pedestrian_crossing": 1.0,
    "other": 1.0,
}

STATUS_MULTIPLIER = {
    "verified": 1.0,
    "pending_verification": 0.8,
    "resolved": 0.2,
    "expired": 0.4,
    "rejected": 0.0,
}


class RoutingProviderError(RuntimeError):
    pass


class RoutingProviderTimeout(RoutingProviderError):
    pass


async def fetch_osrm_routes(origin: tuple[float, float], destination: tuple[float, float], alternatives: bool) -> list[dict[str, Any]]:
    origin_lon_lat = f"{origin[1]},{origin[0]}"
    destination_lon_lat = f"{destination[1]},{destination[0]}"
    base_url = settings.osrm_base_url.rstrip("/")
    url = (
        f"{base_url}/route/v1/driving/{origin_lon_lat};{destination_lon_lat}"
        f"?overview=full&geometries=polyline&alternatives={'true' if alternatives else 'false'}"
    )
    headers = {"User-Agent": "AdaptivePathPlanningPlatform/1.0 (road routing)"}
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(10.0, connect=5.0), headers=headers) as client:
            response = await client.get(url, follow_redirects=True)
            response.raise_for_status()
            data = response.json()
    except httpx.TimeoutException as exc:
        raise RoutingProviderTimeout("The road routing provider timed out.") from exc
    except (httpx.RequestError, httpx.HTTPStatusError) as exc:
        raise RoutingProviderError("The road routing provider is unavailable.") from exc
    except (ValueError, TypeError) as exc:
        raise RoutingProviderError("The road routing provider returned an invalid response.") from exc

    if not isinstance(data, dict) or data.get("code") != "Ok":
        code = data.get("code") if isinstance(data, dict) else "InvalidResponse"
        if code in {"NoRoute", "NoSegment"}:
            return []
        raise RoutingProviderError("The road routing provider could not calculate this route.")

    routes = data.get("routes", [])
    return routes if isinstance(routes, list) else []


def _freshness_factor(created_at: datetime) -> float:
    if created_at.tzinfo is None:
        created_at = created_at.replace(tzinfo=timezone.utc)
    age = datetime.now(timezone.utc) - created_at.astimezone(timezone.utc)
    if age <= timedelta(hours=12):
        return 1.0
    if age <= timedelta(days=2):
        return 0.8
    if age <= timedelta(days=7):
        return 0.5
    return 0.3


def assess_route_risk(db: Session, route_points: list[list[float]], distance_m: float, duration_s: float) -> dict[str, Any]:
    try:
        hazards = db.scalars(
            select(HazardReport).where(
                HazardReport.status.in_(["pending_verification", "verified", "resolved", "expired"]),
                or_(HazardReport.source != "camera_detection", HazardReport.status == "verified"),
            )
        ).all()
    except Exception:
        hazards = []

    nearby_hazards = []
    risk_sum = 0.0

    for hazard in hazards:
        proximity_m = min_distance_to_polyline((hazard.latitude, hazard.longitude), route_points)
        if proximity_m > 60:
            continue
        proximity_factor = max(0.1, 1.0 - (proximity_m / 80.0))
        severity_factor = hazard.severity / 5.0
        category_factor = CATEGORY_WEIGHTS.get(hazard.category, 1.0)
        status_factor = STATUS_MULTIPLIER.get(hazard.status, 0.6)
        freshness = _freshness_factor(hazard.created_at)

        hazard_risk = 100 * proximity_factor * severity_factor * category_factor * status_factor * freshness
        risk_sum += hazard_risk
        nearby_hazards.append(
            {
                "id": hazard.id,
                "category": hazard.category,
                "severity": hazard.severity,
                "status": hazard.status,
                "distance_to_route_m": round(proximity_m, 1),
                "estimated_risk_contribution": round(hazard_risk, 2),
            }
        )

    normalized_score = min(100.0, risk_sum / max(1.0, (distance_m / 1000.0) * 2.5))
    confidence = "medium" if nearby_hazards else "low"

    return {
        "risk_score": round(normalized_score, 2),
        "hazard_count_near_route": len(nearby_hazards),
        "nearby_hazards": sorted(nearby_hazards, key=lambda x: x["estimated_risk_contribution"], reverse=True)[:20],
        "uncertainty_note": "Risk depends on report freshness and coverage; unreported hazards may still exist.",
        "confidence": confidence,
        "distance_m": distance_m,
        "duration_s": duration_s,
    }


def decode_polyline(encoded: str) -> list[list[float]]:
    points = polyline.decode(encoded)
    return [[lat, lon] for (lat, lon) in points]
