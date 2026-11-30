from __future__ import annotations

import os
import socket


def check_carla_connection(host: str | None = None, port: int | None = None, timeout_s: float | None = None) -> dict:
    host = host or os.getenv("CARLA_HOST", "localhost")
    port = port or int(os.getenv("CARLA_PORT", "2000") or "2000")
    timeout_s = timeout_s or float(os.getenv("CARLA_TIMEOUT_S", "0.5") or "0.5")

    try:
        with socket.create_connection((host, port), timeout=timeout_s):
            return {"connected": True, "status": "connected", "host": host, "port": port}
    except OSError as exc:
        return {"connected": False, "status": "unavailable", "host": host, "port": port, "reason": str(exc)}


def can_control_simulated_vehicle() -> bool:
    return bool(os.getenv("CARLA_CONTROL_ENABLED", "").lower() == "true")
