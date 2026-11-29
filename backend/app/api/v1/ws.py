from __future__ import annotations

import json

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models.hazard_report import HazardReport
from app.services.warning_service import detect_upcoming_hazards

router = APIRouter(tags=["websocket"])


@router.websocket("/ws/navigation")
async def navigation_ws(websocket: WebSocket) -> None:
    await websocket.accept()
    alerted_ids: set[int] = set()
    try:
        while True:
            raw = await websocket.receive_text()
            payload = json.loads(raw)
            lat = float(payload["latitude"])
            lon = float(payload["longitude"])
            speed_mps = payload.get("speed_mps")

            db: Session = SessionLocal()
            hazards = [
                {
                    "id": h.id,
                    "category": h.category,
                    "severity": h.severity,
                    "latitude": h.latitude,
                    "longitude": h.longitude,
                }
                for h in db.scalars(select(HazardReport).where(HazardReport.status.in_(["pending_verification", "verified"]))).all()
            ]
            db.close()

            alerts = detect_upcoming_hazards(lat, lon, speed_mps, hazards, alerted_ids)
            await websocket.send_json({"alerts": alerts})
    except WebSocketDisconnect:
        return
