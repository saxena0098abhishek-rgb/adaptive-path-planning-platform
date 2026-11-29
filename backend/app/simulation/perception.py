from __future__ import annotations


def perception_step(objects: list[dict]) -> list[dict]:
    detections = []
    for obj in objects:
        detections.append(
            {
                "id": obj["id"],
                "category": obj["category"],
                "x": obj["x"],
                "y": obj["y"],
                "vx": obj.get("vx", 0.0),
                "vy": obj.get("vy", 0.0),
                "confidence": obj.get("confidence", 0.8),
            }
        )
    return detections
