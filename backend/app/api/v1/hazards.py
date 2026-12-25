from __future__ import annotations

import os
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import require_mutation_identity
from app.db.session import get_db
from app.models.hazard_report import HazardReport
from app.schemas.hazard import HazardConfirmRequest, HazardCreate, HazardResponse, HazardStatusUpdate
from app.services.hazard_service import confirm_hazard, create_hazard, find_duplicate_hazard, list_hazards, update_status
from app.services.ai_service import validate_image_bytes

router = APIRouter(prefix="/hazards", tags=["hazards"])


@router.post("", response_model=HazardResponse, status_code=status.HTTP_201_CREATED)
async def create_hazard_endpoint(
    category: str = Form(...),
    severity: int = Form(...),
    latitude: float = Form(...),
    longitude: float = Form(...),
    description: str | None = Form(default=None),
    source: str = Form(default="user"),
    reject_duplicates: bool = Form(default=True),
    photo: UploadFile | None = File(default=None),
    db: Session = Depends(get_db),
    _identity: dict = Depends(require_mutation_identity),
) -> HazardReport:
    payload = HazardCreate(
        category=category,
        severity=severity,
        latitude=latitude,
        longitude=longitude,
        description=description,
    )
    if source not in {"user", "camera_detection"}:
        raise HTTPException(status_code=422, detail="Unsupported hazard report source.")
    if reject_duplicates:
        duplicate = find_duplicate_hazard(db, payload)
        if duplicate:
            raise HTTPException(status_code=409, detail=f"Matching hazard report #{duplicate.id} already exists within 30 m.")

    photo_path = None
    if photo:
        max_bytes = settings.max_upload_size_mb * 1024 * 1024
        chunks: list[bytes] = []
        total = 0
        while True:
            chunk = await photo.read(1024 * 1024)
            if not chunk:
                break
            total += len(chunk)
            if total > max_bytes:
                raise HTTPException(status_code=413, detail=f"File too large. Max {settings.max_upload_size_mb}MB")
            chunks.append(chunk)

        data = b"".join(chunks)
        try:
            image_format, _ = validate_image_bytes(data, max_bytes)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

        os.makedirs(settings.upload_dir, exist_ok=True)
        ext = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}[image_format]
        filename = f"hazard_{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}_{uuid.uuid4().hex[:8]}{ext}"
        photo_path = os.path.join(settings.upload_dir, filename)
        with open(photo_path, "wb") as fp:
            fp.write(data)

    return create_hazard(db, payload, photo_path=photo_path, source=source)


@router.get("", response_model=list[HazardResponse])
def list_hazards_endpoint(
    category: str | None = None,
    status: str | None = None,
    min_severity: int | None = None,
    max_age_hours: int | None = None,
    limit: int = 100,
    offset: int = 0,
    db: Session = Depends(get_db),
) -> list[HazardReport]:
    return list_hazards(db, category, status, min_severity, max_age_hours, min(limit, 500), offset)


@router.get("/{hazard_id}", response_model=HazardResponse)
def get_hazard(hazard_id: int, db: Session = Depends(get_db)) -> HazardReport:
    hazard = db.get(HazardReport, hazard_id)
    if not hazard:
        raise HTTPException(status_code=404, detail="Hazard report not found")
    return hazard


@router.post("/{hazard_id}/confirm")
def confirm_hazard_endpoint(hazard_id: int, payload: HazardConfirmRequest, db: Session = Depends(get_db), _identity: dict = Depends(require_mutation_identity)) -> dict:
    hazard = db.get(HazardReport, hazard_id)
    if not hazard:
        raise HTTPException(status_code=404, detail="Hazard report not found")
    confirmation = confirm_hazard(db, hazard_id, payload.action)
    return {"id": confirmation.id, "hazard_id": hazard_id, "action": confirmation.action}


@router.patch("/{hazard_id}/status", response_model=HazardResponse)
def update_hazard_status(hazard_id: int, payload: HazardStatusUpdate, db: Session = Depends(get_db), _identity: dict = Depends(require_mutation_identity)) -> HazardReport:
    updated = update_status(db, hazard_id, payload.new_status, payload.reason)
    if not updated:
        raise HTTPException(status_code=404, detail="Hazard report not found")
    return updated
