from __future__ import annotations

import os
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.session import get_db
from app.models.hazard_report import HazardReport
from app.schemas.hazard import HazardConfirmRequest, HazardCreate, HazardResponse, HazardStatusUpdate
from app.services.hazard_service import confirm_hazard, create_hazard, list_hazards, update_status

router = APIRouter(prefix="/hazards", tags=["hazards"])


@router.post("", response_model=HazardResponse, status_code=status.HTTP_201_CREATED)
async def create_hazard_endpoint(
    category: str = Form(...),
    severity: int = Form(...),
    latitude: float = Form(...),
    longitude: float = Form(...),
    description: str | None = Form(default=None),
    photo: UploadFile | None = File(default=None),
    db: Session = Depends(get_db),
) -> HazardReport:
    payload = HazardCreate(
        category=category,
        severity=severity,
        latitude=latitude,
        longitude=longitude,
        description=description,
    )

    photo_path = None
    if photo:
        data = await photo.read()
        max_bytes = settings.max_upload_size_mb * 1024 * 1024
        if len(data) > max_bytes:
            raise HTTPException(status_code=413, detail=f"File too large. Max {settings.max_upload_size_mb}MB")
        os.makedirs(settings.upload_dir, exist_ok=True)
        ext = os.path.splitext(photo.filename or "")[1].lower() or ".jpg"
        filename = f"hazard_{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}_{uuid.uuid4().hex[:8]}{ext}"
        photo_path = os.path.join(settings.upload_dir, filename)
        with open(photo_path, "wb") as fp:
            fp.write(data)

    return create_hazard(db, payload, photo_path=photo_path)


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
def confirm_hazard_endpoint(hazard_id: int, payload: HazardConfirmRequest, db: Session = Depends(get_db)) -> dict:
    hazard = db.get(HazardReport, hazard_id)
    if not hazard:
        raise HTTPException(status_code=404, detail="Hazard report not found")
    confirmation = confirm_hazard(db, hazard_id, payload.action)
    return {"id": confirmation.id, "hazard_id": hazard_id, "action": confirmation.action}


@router.patch("/{hazard_id}/status", response_model=HazardResponse)
def update_hazard_status(hazard_id: int, payload: HazardStatusUpdate, db: Session = Depends(get_db)) -> HazardReport:
    updated = update_status(db, hazard_id, payload.new_status, payload.reason)
    if not updated:
        raise HTTPException(status_code=404, detail="Hazard report not found")
    return updated
