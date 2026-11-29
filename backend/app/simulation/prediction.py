from __future__ import annotations


def predict_motion(tracks: list[dict], horizon_s: float = 3.0, steps: int = 6) -> list[dict]:
    predictions = []
    dt = horizon_s / steps
    for t in tracks:
        traj = []
        for i in range(1, steps + 1):
            px = t["x"] + t.get("vx", 0.0) * dt * i
            py = t["y"] + t.get("vy", 0.0) * dt * i
            traj.append([px, py])

        speed = (t.get("vx", 0.0) ** 2 + t.get("vy", 0.0) ** 2) ** 0.5
        behavior = "stopped" if speed < 0.2 else "normal_movement"
        predictions.append(
            {
                "id": t["id"],
                "category": t["category"],
                "behavior": behavior,
                "trajectory": traj,
                "uncertainty": 0.15 + speed * 0.03,
            }
        )
    return predictions
