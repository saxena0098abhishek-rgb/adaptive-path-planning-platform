from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.hazard_report import HazardReport

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


@router.get("/summary")
def dashboard_summary(db: Session = Depends(get_db)) -> dict:
    now = datetime.now(timezone.utc)
    day_ago = now - timedelta(hours=24)

    total_hazards = db.query(func.count(HazardReport.id)).scalar() or 0
    recent_hazards = db.query(func.count(HazardReport.id)).filter(HazardReport.created_at >= day_ago).scalar() or 0
    by_status = dict(db.query(HazardReport.status, func.count(HazardReport.id)).group_by(HazardReport.status).all())
    by_category = dict(db.query(HazardReport.category, func.count(HazardReport.id)).group_by(HazardReport.category).all())

    return {
        "total_hazards": total_hazards,
        "recent_hazards_24h": recent_hazards,
        "status_breakdown": by_status,
        "category_breakdown": by_category,
        "is_demo_data": False,
    }
