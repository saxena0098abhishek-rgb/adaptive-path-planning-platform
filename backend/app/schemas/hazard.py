from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.common import ORMModel

HazardCategory = Literal[
    "pothole",
    "open_manhole",
    "broken_road",
    "road_crack",
    "waterlogging",
    "speed_breaker",
    "road_construction",
    "debris",
    "accident",
    "cattle_or_animals",
    "pedestrian_crossing",
    "other",
]

HazardStatus = Literal[
    "pending_verification",
    "verified",
    "resolved",
    "rejected",
    "expired",
]


class HazardCreate(BaseModel):
    category: HazardCategory
    severity: int = Field(ge=1, le=5)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    description: str | None = Field(default=None, max_length=1000)


class HazardResponse(ORMModel):
    id: int
    category: HazardCategory
    severity: int
    latitude: float
    longitude: float
    description: str | None
    photo_path: str | None
    status: HazardStatus
    source: str
    duplicate_of_id: int | None
    created_at: datetime


class HazardFilter(BaseModel):
    category: HazardCategory | None = None
    status: HazardStatus | None = None
    min_severity: int | None = Field(default=None, ge=1, le=5)
    max_age_hours: int | None = Field(default=None, ge=1)


class HazardConfirmRequest(BaseModel):
    action: Literal["confirm", "flag"]


class HazardStatusUpdate(BaseModel):
    new_status: HazardStatus
    reason: str | None = Field(default=None, max_length=500)
