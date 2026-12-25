from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import and_, desc, func, select
from sqlalchemy.orm import Session

from app.models.hazard_confirmation import HazardConfirmation
from app.models.hazard_report import HazardReport
from app.models.hazard_status_history import HazardStatusHistory
from app.schemas.hazard import HazardCreate
from app.services.geo import haversine_m

DUPLICATE_RADIUS_M = 30
DUPLICATE_WINDOW_H = 2


def create_hazard(db: Session, payload: HazardCreate, photo_path: str | None = None, source: str = "user") -> HazardReport:
    duplicate = find_duplicate_hazard(db, payload)
    duplicate_of = duplicate.id if duplicate else None

    hazard = HazardReport(
        category=payload.category,
        severity=payload.severity,
        latitude=payload.latitude,
        longitude=payload.longitude,
        description=payload.description,
        photo_path=photo_path,
        source=source,
        duplicate_of_id=duplicate_of,
    )
    db.add(hazard)
    db.commit()
    db.refresh(hazard)
    return hazard


def find_duplicate_hazard(db: Session, payload: HazardCreate) -> HazardReport | None:
    recent_cutoff = datetime.now(timezone.utc) - timedelta(hours=DUPLICATE_WINDOW_H)
    query = (
        select(HazardReport)
        .where(
            and_(
                HazardReport.category == payload.category,
                HazardReport.created_at >= recent_cutoff,
                HazardReport.status != "rejected",
            )
        )
        .order_by(desc(HazardReport.created_at))
    )
    candidates = db.scalars(query).all()
    for c in candidates:
        if haversine_m(payload.latitude, payload.longitude, c.latitude, c.longitude) <= DUPLICATE_RADIUS_M:
            return c
    return None


def list_hazards(
    db: Session,
    category: str | None,
    status: str | None,
    min_severity: int | None,
    max_age_hours: int | None,
    limit: int,
    offset: int,
) -> list[HazardReport]:
    query = select(HazardReport)
    if category:
        query = query.where(HazardReport.category == category)
    if status:
        query = query.where(HazardReport.status == status)
    if min_severity:
        query = query.where(HazardReport.severity >= min_severity)
    if max_age_hours:
        cutoff = datetime.now(timezone.utc) - timedelta(hours=max_age_hours)
        query = query.where(HazardReport.created_at >= cutoff)

    query = query.order_by(desc(HazardReport.created_at)).limit(limit).offset(offset)
    return list(db.scalars(query).all())


def confirm_hazard(db: Session, hazard_id: int, action: str) -> HazardConfirmation:
    confirmation = HazardConfirmation(hazard_id=hazard_id, action=action)
    db.add(confirmation)

    counts = dict(
        db.execute(
            select(HazardConfirmation.action, func.count(HazardConfirmation.id))
            .where(HazardConfirmation.hazard_id == hazard_id)
            .group_by(HazardConfirmation.action)
        ).all()
    )
    hazard = db.get(HazardReport, hazard_id)
    if hazard:
        if counts.get("confirm", 0) >= 2 and hazard.status == "pending_verification":
            old_status = hazard.status
            hazard.status = "verified"
            db.add(HazardStatusHistory(hazard_id=hazard_id, old_status=old_status, new_status=hazard.status, reason="community_confirmation"))
    db.commit()
    db.refresh(confirmation)
    return confirmation


def update_status(db: Session, hazard_id: int, new_status: str, reason: str | None) -> HazardReport | None:
    hazard = db.get(HazardReport, hazard_id)
    if not hazard:
        return None

    old_status = hazard.status
    hazard.status = new_status
    db.add(HazardStatusHistory(hazard_id=hazard_id, old_status=old_status, new_status=new_status, reason=reason))
    db.commit()
    db.refresh(hazard)
    return hazard
