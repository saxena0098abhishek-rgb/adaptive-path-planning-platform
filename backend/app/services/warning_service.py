from __future__ import annotations

from collections.abc import Iterable

from app.core.config import settings
from app.services.geo import haversine_m


def compute_warning_distance_m(speed_mps: float | None) -> float:
    if speed_mps is None or speed_mps <= 0:
        return settings.warning_base_distance_m
    return settings.warning_base_distance_m + settings.warning_speed_factor * speed_mps * 3.6


def detect_upcoming_hazards(
    current_lat: float,
    current_lon: float,
    speed_mps: float | None,
    hazards: Iterable[dict],
    alerted_ids: set[int],
) -> list[dict]:
    threshold = compute_warning_distance_m(speed_mps)
    alerts = []

    for h in hazards:
        hazard_id = int(h["id"])
        if hazard_id in alerted_ids:
            continue
        d = haversine_m(current_lat, current_lon, h["latitude"], h["longitude"])
        if d <= threshold:
            severity = "high" if h["severity"] >= 4 else "medium" if h["severity"] >= 2 else "low"
            alerts.append(
                {
                    "hazard_id": hazard_id,
                    "category": h["category"],
                    "distance_m": round(d, 1),
                    "severity": severity,
                    "message": f"Warning: {h['category'].replace('_', ' ')} ahead - approximately {int(d)} metres.",
                }
            )
            alerted_ids.add(hazard_id)
    return sorted(alerts, key=lambda a: a["distance_m"])
