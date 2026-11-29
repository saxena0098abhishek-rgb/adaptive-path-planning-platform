from __future__ import annotations

import os
import socket


def check_carla_connection(host: str = "localhost", port: int = 2000, timeout_s: float = 0.5) -> dict:
    try:
        with socket.create_connection((host, port), timeout=timeout_s):
            return {"connected": True, "status": "connected", "host": host, "port": port}
    except OSError as exc:
        return {"connected": False, "status": "unavailable", "host": host, "port": port, "reason": str(exc)}


def can_control_simulated_vehicle() -> bool:
    return bool(os.getenv("CARLA_CONTROL_ENABLED", "").lower() == "true")
