from __future__ import annotations


def update_tracks(previous_tracks: dict[int, dict], fused: list[dict], dt: float) -> dict[int, dict]:
    next_tracks: dict[int, dict] = {}
    for det in fused:
        tid = int(det["id"])
        prev = previous_tracks.get(tid)
        if prev:
            x = 0.65 * det["x"] + 0.35 * (prev["x"] + prev.get("vx", 0.0) * dt)
            y = 0.65 * det["y"] + 0.35 * (prev["y"] + prev.get("vy", 0.0) * dt)
            vx = 0.5 * det.get("vx", 0.0) + 0.5 * prev.get("vx", 0.0)
            vy = 0.5 * det.get("vy", 0.0) + 0.5 * prev.get("vy", 0.0)
            history = (prev.get("history", []) + [[x, y]])[-20:]
        else:
            x, y = det["x"], det["y"]
            vx, vy = det.get("vx", 0.0), det.get("vy", 0.0)
            history = [[x, y]]

        next_tracks[tid] = {
            "id": tid,
            "category": det["category"],
            "x": x,
            "y": y,
            "vx": vx,
            "vy": vy,
            "confidence": det.get("confidence", 0.8),
            "history": history,
        }
    return next_tracks
