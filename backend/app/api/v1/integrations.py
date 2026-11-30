from __future__ import annotations

import os

import httpx
from fastapi import APIRouter

from app.core.config import settings
from app.integrations.carla_adapter import check_carla_connection
from app.integrations.matlab_adapter import check_matlab_available

router = APIRouter(prefix="/integrations", tags=["integrations"])


async def check_osrm() -> dict:
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.get(f"{settings.osrm_base_url.rstrip('/')}/status")
            if response.status_code == 200:
                return {"status": "connected", "provider": "osrm"}
    except httpx.HTTPError:
        pass
    return {"status": "unknown", "provider": "osrm", "detail": "No authenticated health endpoint available; route calls determine availability."}


@router.get("/status")
async def integration_status() -> dict:
    return {
        "backend": {"status": "connected", "mode": "serverless" if __import__("os").getenv("VERCEL") else "local"},
        "supabase": {"status": "connected" if os.getenv("SUPABASE_URL") else "unconfigured", "provider": "Supabase" if os.getenv("SUPABASE_URL") else None},
        "realtime": {"status": "connected" if os.getenv("SUPABASE_URL") and os.getenv("SUPABASE_ANON_KEY") else "unconfigured", "provider": "Supabase Realtime"},
        "map": {"status": "connected", "provider": "OpenStreetMap"},
        "geocoding": {"status": "connected", "provider": "Nominatim", "detail": "Availability is verified on each search."},
        "routing": await check_osrm(),
        "path_planning": {"status": "connected", "provider": "OSRM road routing plus local hazard risk scoring"},
        "carla": check_carla_connection(),
        "matlab": check_matlab_available(),
        "simulation": {"status": "demo_mode", "mode": "DEMO/SIMULATION MODE", "real_vehicle_control": False},
    }
