from __future__ import annotations


def generate_candidates(ego: dict) -> list[dict]:
    x, y, speed = ego["x"], ego["y"], ego["speed"]
    offsets = [-2.0, -1.0, 0.0, 1.0, 2.0]
    candidates = []
    for offset in offsets:
        path = [[x + i * max(speed, 2.0) * 0.5, y + offset * (i / 6)] for i in range(1, 7)]
        candidates.append({"offset": offset, "path": path})
    return candidates


def pick_best_candidate(candidates: list[dict], predictions: list[dict]) -> tuple[dict, list[dict]]:
    scored = []
    for c in candidates:
        clearance_penalty = 0.0
        smoothness_penalty = abs(c["offset"]) * 0.6
        for pred in predictions:
            for p in pred["trajectory"][:3]:
                for cp in c["path"][:3]:
                    d = ((cp[0] - p[0]) ** 2 + (cp[1] - p[1]) ** 2) ** 0.5
                    if d < 3.0:
                        clearance_penalty += (3.0 - d) * 3.0

        cost = smoothness_penalty + clearance_penalty
        scored.append({"candidate": c, "cost": cost})

    scored.sort(key=lambda s: s["cost"])
    return scored[0]["candidate"], scored
