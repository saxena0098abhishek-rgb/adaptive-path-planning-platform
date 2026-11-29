from __future__ import annotations


def fuse_detections(camera: list[dict], lidar: list[dict] | None = None, radar: list[dict] | None = None) -> list[dict]:
    fused = {d["id"]: dict(d) for d in camera}

    for source in (lidar or []):
        key = source["id"]
        if key in fused:
            fused[key]["x"] = (fused[key]["x"] + source["x"]) / 2
            fused[key]["y"] = (fused[key]["y"] + source["y"]) / 2
        else:
            fused[key] = dict(source)

    for source in (radar or []):
        key = source["id"]
        if key in fused:
            fused[key]["vx"] = (fused[key].get("vx", 0.0) + source.get("vx", 0.0)) / 2
            fused[key]["vy"] = (fused[key].get("vy", 0.0) + source.get("vy", 0.0)) / 2
        else:
            fused[key] = dict(source)

    for f in fused.values():
        f["uncertainty"] = 0.2
    return list(fused.values())
