from __future__ import annotations

import csv
import io
import json

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import PlainTextResponse
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.simulation_result import SimulationResult
from app.models.simulation_session import SimulationSession
from app.schemas.simulation import SimulationResultResponse, SimulationSessionResponse, SimulationStartRequest
from app.simulation.engine import run_simulation

router = APIRouter(prefix="/simulation", tags=["simulation"])


@router.post("/start", response_model=SimulationSessionResponse)
def start_simulation(payload: SimulationStartRequest, db: Session = Depends(get_db)) -> SimulationSessionResponse:
    session = SimulationSession(scenario_name=payload.scenario_name, parameters=payload.model_dump(), status="running")
    db.add(session)
    db.commit()
    db.refresh(session)

    result_data = run_simulation(
        scenario_name=payload.scenario_name,
        duration_s=payload.duration_s,
        step_ms=payload.step_ms,
        ego_start_speed_mps=payload.ego_start_speed_mps,
    )

    db_result = SimulationResult(session_id=session.id, metrics=result_data["metrics"], timeline=result_data["timeline"])
    db.add(db_result)
    session.status = "completed"
    db.commit()

    return SimulationSessionResponse(session_id=session.id, scenario_name=payload.scenario_name, status=session.status)


@router.get("/{session_id}", response_model=SimulationResultResponse)
def get_simulation(session_id: int, db: Session = Depends(get_db)) -> SimulationResultResponse:
    session = db.get(SimulationSession, session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Simulation session not found")
    result = db.query(SimulationResult).filter(SimulationResult.session_id == session_id).order_by(SimulationResult.id.desc()).first()
    if not result:
        raise HTTPException(status_code=404, detail="Simulation result not found")
    return SimulationResultResponse(session_id=session_id, metrics=result.metrics, timeline=result.timeline)


@router.get("/{session_id}/export")
def export_simulation(session_id: int, format: str = "json", db: Session = Depends(get_db)) -> PlainTextResponse:
    result = db.query(SimulationResult).filter(SimulationResult.session_id == session_id).order_by(SimulationResult.id.desc()).first()
    if not result:
        raise HTTPException(status_code=404, detail="Simulation result not found")

    if format == "csv":
        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow(["t", "ego_x", "ego_y", "ego_speed", "decision_state", "min_clearance", "ttc_min"])
        for frame in result.timeline:
            writer.writerow(
                [
                    frame.get("t"),
                    frame.get("ego", {}).get("x"),
                    frame.get("ego", {}).get("y"),
                    frame.get("ego", {}).get("speed"),
                    frame.get("decision_state"),
                    frame.get("collision_eval", {}).get("min_clearance"),
                    frame.get("collision_eval", {}).get("ttc_min"),
                ]
            )
        return PlainTextResponse(output.getvalue(), media_type="text/csv")

    return PlainTextResponse(json.dumps({"metrics": result.metrics, "timeline": result.timeline}), media_type="application/json")
