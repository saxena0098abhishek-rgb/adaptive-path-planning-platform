from __future__ import annotations

import os
import shutil

import httpx


def check_matlab_available() -> dict:
    matlab_bin = os.getenv("MATLAB_BIN") or shutil.which("matlab")
    health_url = os.getenv("MATLAB_HEALTH_URL")

    if health_url:
        try:
            response = httpx.get(health_url, timeout=3.0)
            response.raise_for_status()
            return {"connected": True, "status": "connected", "binary": matlab_bin, "health_url": health_url}
        except httpx.HTTPError as exc:
            return {"connected": False, "status": "unavailable", "binary": matlab_bin, "health_url": health_url, "reason": str(exc)}

    if matlab_bin:
        return {"connected": True, "status": "available", "binary": matlab_bin}

    return {"connected": False, "status": "unavailable", "binary": None}
