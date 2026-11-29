from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.session import get_db
from app.schemas.routing import RouteAlternative, RouteRequest, RouteResponse
from app.services.routing_service import assess_route_risk, decode_polyline, fetch_osrm_routes

router = APIRouter(prefix="/routing", tags=["routing"])


@router.post("/plan", response_model=RouteResponse)
async def plan_route(payload: RouteRequest, db: Session = Depends(get_db)) -> RouteResponse:
    if settings.routing_provider != "osrm":
        raise HTTPException(status_code=503, detail="Configured routing provider is unavailable.")

    try:
        raw_routes = await fetch_osrm_routes(
            origin=(payload.origin.lat, payload.origin.lon),
            destination=(payload.destination.lat, payload.destination.lon),
            alternatives=payload.alternatives,
        )
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"Routing request failed: {exc}") from exc

    alternatives: list[RouteAlternative] = []
    for route in raw_routes:
        points = decode_polyline(route["geometry"])
        summary = assess_route_risk(db, points, route["distance"], route["duration"])
        alternatives.append(
            RouteAlternative(
                distance_m=route["distance"],
                duration_s=route["duration"],
                geometry=points,
                risk_score=summary["risk_score"],
                risk_summary=summary,
            )
        )

    alternatives.sort(key=lambda x: (x.risk_score, x.duration_s))
    return RouteResponse(
        provider="osrm",
        alternatives=alternatives,
        disclaimer="Advisory prototype only. Route risk scores are based on reported hazards and may miss unreported conditions.",
    )
