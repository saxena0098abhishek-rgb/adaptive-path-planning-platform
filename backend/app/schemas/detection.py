from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel


class DetectionItem(BaseModel):
    label: str
    confidence: float
    bbox: list[float]
    object_group: str = "detected_object"
    hazard_review: bool = False
    review_note: str | None = None
    distance_estimate_m: float | None = None
    distance_range_m: list[float] | None = None
    distance_method: str | None = None


class DetectionResponse(BaseModel):
    id: int
    model_name: str
    model_configured: bool
    detections: list[DetectionItem]
    processing_ms: float
    image_url: str | None
    created_at: datetime
    message: str


class DetectionFrameResponse(BaseModel):
    model_name: str
    model_configured: bool
    detections: list[DetectionItem]
    processing_ms: float
    width: int | None = None
    height: int | None = None
    message: str
