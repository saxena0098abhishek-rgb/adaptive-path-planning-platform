from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel


class DetectionItem(BaseModel):
    label: str
    confidence: float
    bbox: list[float]


class DetectionResponse(BaseModel):
    id: int
    model_name: str
    model_configured: bool
    detections: list[DetectionItem]
    processing_ms: float
    image_url: str | None
    created_at: datetime
    message: str
