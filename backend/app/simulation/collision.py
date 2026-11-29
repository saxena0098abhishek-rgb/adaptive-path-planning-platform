from __future__ import annotations


def evaluate_collision(ego: dict, tracks: list[dict]) -> dict:
    min_clearance = float("inf")
    ttc_min: float | None = None
    collisions = 0

    for t in tracks:
        dx = t["x"] - ego["x"]
        dy = t["y"] - ego["y"]
        dist = (dx**2 + dy**2) ** 0.5
        min_clearance = min(min_clearance, dist)
        rel_vx = t.get("vx", 0.0) - ego.get("vx", ego.get("speed", 0.0))
        rel_vy = t.get("vy", 0.0) - ego.get("vy", 0.0)
        rel_speed = (rel_vx**2 + rel_vy**2) ** 0.5
        if rel_speed > 0.01:
            ttc = dist / rel_speed
            if ttc_min is None or ttc < ttc_min:
                ttc_min = ttc
        if dist < 1.2:
            collisions += 1

    if min_clearance == float("inf"):
        min_clearance = 99.0

    return {
        "min_clearance": min_clearance,
        "ttc_min": ttc_min,
        "collision_count": collisions,
        "has_collision_risk": (ttc_min is not None and ttc_min < 2.5) or min_clearance < 2.0,
    }
