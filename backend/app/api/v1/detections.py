from __future__ import annotations

import asyncio
import os
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import require_mutation_identity
from app.db.session import get_db
from app.models.detection_record import DetectionRecord
from app.schemas.detection import DetectionFrameResponse, DetectionResponse
from app.services.ai_service import inference_service, validate_image_bytes

router = APIRouter(prefix="/detections", tags=["detections"])


@router.post("/frame", response_model=DetectionFrameResponse)
async def detect_camera_frame(image: UploadFile = File(...), _identity: dict = Depends(require_mutation_identity)) -> DetectionFrameResponse:
    max_bytes = settings.max_upload_size_mb * 1024 * 1024
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await image.read(256 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(status_code=413, detail=f"Frame too large. Max {settings.max_upload_size_mb}MB")
        chunks.append(chunk)

    data = b"".join(chunks)
    try:
        validate_image_bytes(data, max_bytes)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    if not inference_service.model_ready:
        raise HTTPException(status_code=503, detail=inference_service.model_status_message())

    try:
        detections, processing_ms, message, (width, height) = await asyncio.to_thread(inference_service.run_detection_bytes, data)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    if message.startswith("Inference failed safely"):
        raise HTTPException(status_code=502, detail=message)

    return DetectionFrameResponse(
        model_name=inference_service.model_name,
        model_configured=inference_service.model_ready,
        detections=[
            {
                "label": item.label,
                "confidence": item.confidence,
                "bbox": item.bbox,
                "object_group": item.object_group,
                "hazard_review": item.hazard_review,
                "review_note": item.review_note,
                "distance_estimate_m": item.distance_estimate_m,
                "distance_range_m": item.distance_range_m,
                "distance_method": item.distance_method,
            }
            for item in detections
        ],
        processing_ms=processing_ms,
        width=width,
        height=height,
        message=message,
    )


@router.post("/image", response_model=DetectionResponse, status_code=status.HTTP_201_CREATED)
async def detect_from_image(image: UploadFile = File(...), db: Session = Depends(get_db), _identity: dict = Depends(require_mutation_identity)) -> DetectionResponse:
    max_bytes = settings.max_upload_size_mb * 1024 * 1024
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await image.read(1024 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(status_code=413, detail=f"File too large. Max {settings.max_upload_size_mb}MB")
        chunks.append(chunk)

    data = b"".join(chunks)
    try:
        image_format, (width, height) = validate_image_bytes(data, max_bytes)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    if not inference_service.model_ready:
        raise HTTPException(status_code=503, detail=inference_service.model_status_message())

    os.makedirs(settings.upload_dir, exist_ok=True)
    ext = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}[image_format]
    filepath = os.path.join(settings.upload_dir, f"detection_{uuid.uuid4().hex[:10]}{ext}")
    with open(filepath, "wb") as fp:
        fp.write(data)

    detections, processing_ms, message = await asyncio.to_thread(inference_service.run_detection, filepath)

    if message.startswith("Inference failed safely"):
        raise HTTPException(status_code=502, detail=message)

    record = DetectionRecord(
        image_path=filepath,
        model_name=inference_service.model_name,
        model_configured=1 if inference_service.model_ready else 0,
        detections=[{"label": d.label, "confidence": d.confidence, "bbox": d.bbox, "object_group": d.object_group, "hazard_review": d.hazard_review, "review_note": d.review_note, "distance_estimate_m": d.distance_estimate_m, "distance_range_m": d.distance_range_m, "distance_method": d.distance_method} for d in detections],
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
        width=width,
        height=height,
        created_at=record.created_at,
        message=message,
    )
