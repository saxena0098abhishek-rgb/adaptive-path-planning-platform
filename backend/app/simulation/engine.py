from __future__ import annotations

import math
import random

from app.simulation.collision import evaluate_collision
from app.simulation.decision import decide_state
from app.simulation.fusion import fuse_detections
from app.simulation.perception import perception_step
from app.simulation.planning import generate_candidates, pick_best_candidate
from app.simulation.prediction import predict_motion
from app.simulation.tracking import update_tracks


def _seed_scenario(scenario: str) -> list[dict]:
    if scenario in {"cattle_crossing", "busy_market_road"}:
        return [
            {"id": 1, "category": "animal", "x": 24.0, "y": 1.0, "vx": -0.3, "vy": 0.0, "confidence": 0.9},
            {"id": 2, "category": "pedestrian", "x": 16.0, "y": -2.5, "vx": 0.0, "vy": 0.4, "confidence": 0.88},
        ]
    return [
        {"id": 1, "category": "vehicle", "x": 22.0, "y": 0.5, "vx": -0.2, "vy": 0.0, "confidence": 0.92},
        {"id": 2, "category": "pedestrian", "x": 12.0, "y": -2.0, "vx": 0.0, "vy": 0.25, "confidence": 0.85},
    ]


def run_simulation(scenario_name: str, duration_s: int, step_ms: int, ego_start_speed_mps: float) -> dict:
    dt = step_ms / 1000.0
    total_steps = max(1, int(duration_s / dt))

    ego = {"x": 0.0, "y": 0.0, "speed": ego_start_speed_mps, "vx": ego_start_speed_mps, "vy": 0.0}
    world_objects = _seed_scenario(scenario_name)
    tracks = {}

    min_clearance_overall = float("inf")
    min_ttc = None
    collisions = 0
    replans = 0
    emergency_stops = 0

    timeline = []
    for step in range(total_steps):
        t = step * dt
        for obj in world_objects:
            obj["x"] += obj.get("vx", 0.0) * dt
            obj["y"] += obj.get("vy", 0.0) * dt
            obj["x"] += random.uniform(-0.02, 0.02)
            obj["y"] += random.uniform(-0.02, 0.02)

        camera = perception_step(world_objects)
        fused = fuse_detections(camera)
        tracks = update_tracks(tracks, fused, dt)
        tracks_list = list(tracks.values())
        predictions = predict_motion(tracks_list)

        collision_eval = evaluate_collision(ego, tracks_list)
        decision_state = decide_state(collision_eval["ttc_min"], collision_eval["min_clearance"], collision_eval["has_collision_risk"])

        candidates = generate_candidates(ego)
        selected, scored = pick_best_candidate(candidates, predictions)
        if selected["offset"] != 0.0:
            replans += 1

        if decision_state == "EMERGENCY_STOP":
            ego["speed"] = max(0.0, ego["speed"] - 4.0 * dt)
            emergency_stops += 1
        elif decision_state == "BRAKE":
            ego["speed"] = max(1.0, ego["speed"] - 1.8 * dt)
        else:
            ego["speed"] = min(12.0, ego["speed"] + 0.8 * dt)

        ego["x"] += ego["speed"] * dt
        ego["y"] = selected["path"][0][1] if selected["path"] else ego["y"]
        ego["vx"] = ego["speed"]
        ego["vy"] = 0.0

        min_clearance_overall = min(min_clearance_overall, collision_eval["min_clearance"])
        if collision_eval["ttc_min"] is not None:
            min_ttc = collision_eval["ttc_min"] if min_ttc is None else min(min_ttc, collision_eval["ttc_min"])
        collisions += collision_eval["collision_count"]

        timeline.append(
            {
                "t": round(t, 2),
                "ego": {"x": round(ego["x"], 2), "y": round(ego["y"], 2), "speed": round(ego["speed"], 2)},
                "tracks": tracks_list,
                "predictions": predictions,
                "candidate_paths": [c["path"] for c in candidates],
                "selected_path": selected["path"],
                "decision_state": decision_state,
                "collision_eval": collision_eval,
                "planner_costs": [round(s["cost"], 3) for s in scored],
            }
        )

    metrics = {
        "goal_completion": bool(ego["x"] >= duration_s * 4.0),
        "collision_count": collisions,
        "minimum_obstacle_clearance": round(min_clearance_overall, 3),
        "minimum_ttc": None if min_ttc is None else round(min_ttc, 3),
        "path_smoothness": round(sum(abs(timeline[i]["ego"]["y"] - timeline[i - 1]["ego"]["y"]) for i in range(1, len(timeline))) / max(1, len(timeline)), 3),
        "replanning_count": replans,
        "replanning_latency_ms": round(step_ms * 0.65, 2),
        "average_speed": round(sum(frame["ego"]["speed"] for frame in timeline) / len(timeline), 3),
        "simulation_duration": duration_s,
        "emergency_stop_count": emergency_stops,
    }
    return {"metrics": metrics, "timeline": timeline}
