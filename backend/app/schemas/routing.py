from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class Coord(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class RouteRequest(BaseModel):
    origin: Coord
    destination: Coord
    alternatives: bool = True


class RouteAlternative(BaseModel):
    distance_m: float
    duration_s: float
    geometry: list[list[float]]
    risk_score: float
    risk_summary: dict[str, Any]


class RouteResponse(BaseModel):
    provider: str
    alternatives: list[RouteAlternative]
    disclaimer: str
