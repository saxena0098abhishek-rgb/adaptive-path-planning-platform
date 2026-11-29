from __future__ import annotations


def decide_state(ttc_min: float | None, min_clearance: float, has_collision_risk: bool) -> str:
    if has_collision_risk or (ttc_min is not None and ttc_min < 1.3):
        return "EMERGENCY_STOP"
    if ttc_min is not None and ttc_min < 2.5:
        return "BRAKE"
    if min_clearance < 2.0:
        return "AVOID"
    if min_clearance < 4.0:
        return "REPLAN"
    return "CRUISE"
