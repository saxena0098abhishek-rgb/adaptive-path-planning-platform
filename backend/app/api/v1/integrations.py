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
            response = await client.get(
                f"{settings.osrm_base_url.rstrip('/')}/route/v1/driving/77.5946,12.9716;77.1025,28.7041",
                params={"overview": "false"},
            )
            if response.status_code == 200:
                data = response.json()
                if data.get("code") == "Ok":
                    return {"status": "connected", "provider": "OSRM"}
    except (httpx.HTTPError, ValueError):
        pass
    return {"status": "disconnected", "provider": "OSRM", "detail": "A real test route call did not complete successfully."}


async def check_supabase() -> dict:
    url = (
        os.getenv("SUPABASE_URL")
        or os.getenv("NEXT_PUBLIC_SUPABASE_URL")
    )
    key = (
        os.getenv("SUPABASE_PUBLISHABLE_KEY")
        or os.getenv("SUPABASE_ANON_KEY")
        or os.getenv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY")
        or os.getenv("NEXT_PUBLIC_SUPABASE_ANON_KEY")
    )
    if not url or not key:
        return {"status": "unconfigured", "provider": "Supabase"}
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.get(
                f"{url.rstrip('/')}/rest/v1/",
                headers={"apikey": key, "Authorization": f"Bearer {key}"},
            )
            if 200 <= response.status_code < 400:
                return {"status": "connected", "provider": "Supabase REST"}
            return {
                "status": "disconnected",
                "provider": "Supabase REST",
                "detail": f"Supabase REST endpoint returned HTTP {response.status_code}.",
            }
    except httpx.HTTPError:
        pass
    return {"status": "disconnected", "provider": "Supabase REST", "detail": "Configured endpoint did not respond successfully."}


async def check_nominatim() -> dict:
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.get(
                f"{settings.nominatim_base_url.rstrip('/')}/search",
                params={"q": "India Gate, New Delhi", "format": "json", "limit": 1},
                headers={"User-Agent": "AdaptivePathPlanning/1.0"},
            )
            if response.status_code == 200 and isinstance(response.json(), list):
                return {"status": "connected", "provider": "Nominatim"}
    except (httpx.HTTPError, ValueError):
        pass
    return {"status": "disconnected", "provider": "Nominatim"}


@router.get("/status")
async def integration_status() -> dict:
    supabase = await check_supabase()
    nominatim = await check_nominatim()
    carla = check_carla_connection()
    matlab = check_matlab_available()
    carla["control_enabled"] = os.getenv("CARLA_CONTROL_ENABLED", "").lower() == "true"
    carla["real_vehicle_control"] = carla["control_enabled"] and carla["connected"]
    matlab["real_model_execution"] = matlab["status"] in {"connected", "available"}
    return {
        "backend": {"status": "connected", "mode": "serverless" if os.getenv("VERCEL") else "local"},
        "supabase": supabase,
        "realtime": {"status": supabase["status"] if supabase["status"] in {"connected", "unconfigured", "disconnected"} else "unconfigured", "provider": "Supabase Realtime", "detail": "Realtime availability requires migration and channel subscription testing."},
        "map": {"status": "connected", "provider": "OpenStreetMap", "detail": "Public tiles are available when the tile service responds."},
        "geocoding": nominatim,
        "routing": await check_osrm(),
        "path_planning": {"status": "connected", "provider": "OSRM road routing plus local hazard risk scoring"},
        "carla": carla,
        "matlab": matlab,
        "simulation": {"status": "demo_mode", "mode": "DEMO/SIMULATION MODE", "real_sensor_input": False, "real_vehicle_control": False, "engine": "synthetic deterministic local A*"},
    }
