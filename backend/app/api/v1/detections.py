from __future__ import annotations

import os
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.session import get_db
from app.models.detection_record import DetectionRecord
from app.schemas.detection import DetectionResponse
from app.services.ai_service import inference_service

router = APIRouter(prefix="/detections", tags=["detections"])


@router.post("/image", response_model=DetectionResponse, status_code=status.HTTP_201_CREATED)
async def detect_from_image(image: UploadFile = File(...), db: Session = Depends(get_db)) -> DetectionResponse:
    data = await image.read()
    max_bytes = settings.max_upload_size_mb * 1024 * 1024
    if len(data) > max_bytes:
        raise HTTPException(status_code=413, detail=f"File too large. Max {settings.max_upload_size_mb}MB")

    os.makedirs(settings.upload_dir, exist_ok=True)
    ext = os.path.splitext(image.filename or "")[1].lower() or ".jpg"
    filepath = os.path.join(settings.upload_dir, f"detection_{uuid.uuid4().hex[:10]}{ext}")
    with open(filepath, "wb") as fp:
        fp.write(data)

    detections, processing_ms, message = inference_service.run_detection(filepath)

    record = DetectionRecord(
        image_path=filepath,
        model_name=inference_service.model_name,
        model_configured=1 if inference_service.model_ready else 0,
        detections=[{"label": d.label, "confidence": d.confidence, "bbox": d.bbox} for d in detections],
        processing_ms=processing_ms,
    )
    db.add(record)
    db.commit()
    db.refresh(record)

    return DetectionResponse(
        id=record.id,
        model_name=record.model_name,
        model_configured=bool(record.model_configured),
        detections=record.detections,
        processing_ms=record.processing_ms,
        image_url=record.image_path,
        created_at=record.created_at,
        message=message,
    )
