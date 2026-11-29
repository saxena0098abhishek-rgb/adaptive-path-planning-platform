from __future__ import annotations

from fastapi import APIRouter

from app.integrations.carla_adapter import check_carla_connection
from app.integrations.matlab_adapter import check_matlab_available

router = APIRouter(prefix="/integrations", tags=["integrations"])


@router.get("/status")
def integration_status() -> dict:
    return {
        "carla": check_carla_connection(),
        "matlab": check_matlab_available(),
    }
