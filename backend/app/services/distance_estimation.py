from __future__ import annotations

import math
from typing import TypedDict


class BBoxDistanceEstimate(TypedDict):
    distance_estimate_m: float
    distance_range_m: list[float]
    distance_method: str


# Approximate upright object heights (low, nominal, high), in metres.
# These broad class priors are not per-instance measurements; unknown classes
# deliberately receive no distance estimate.
_CLASS_HEIGHT_PRIORS_M: dict[str, tuple[float, float, float]] = {
    "person": (1.4, 1.7, 2.0),
    "bicycle": (0.8, 1.1, 1.4),
    "car": (1.2, 1.5, 1.9),
    "motorcycle": (0.8, 1.1, 1.5),
    "bus": (2.2, 3.0, 3.8),
    "truck": (2.0, 3.0, 4.0),
    "dog": (0.25, 0.55, 0.95),
    "horse": (1.3, 1.6, 2.0),
    "sheep": (0.55, 0.85, 1.2),
    "cow": (1.1, 1.5, 1.9),
    "traffic_cone": (0.4, 0.7, 1.0),
    "backpack": (0.3, 0.55, 0.85),
    "handbag": (0.2, 0.35, 0.55),
    "suitcase": (0.4, 0.65, 0.95),
    "sports_ball": (0.15, 0.23, 0.32),
    "skateboard": (0.1, 0.16, 0.24),
    "bottle": (0.15, 0.28, 0.45),
    "chair": (0.6, 0.9, 1.2),
    "bench": (0.65, 0.9, 1.25),
}


def estimate_bbox_distance(
    label: str,
    bbox: list[float],
    image_width: int,
    image_height: int,
    horizontal_fov_deg: float,
) -> BBoxDistanceEstimate | None:
    """Return a rough class-size/bounding-box range, or None when unsupported.

    This is only useful for a roughly upright, fully visible object. It assumes
    a pinhole camera with the configured horizontal field of view and does not
    compensate for pose, occlusion, lens distortion, or camera pitch.
    """
    normalized_label = label.strip().lower().replace(" ", "_")
    height_prior = _CLASS_HEIGHT_PRIORS_M.get(normalized_label)
    if height_prior is None or len(bbox) != 4 or image_width <= 0 or image_height <= 0:
        return None
    if not math.isfinite(horizontal_fov_deg) or not 1.0 < horizontal_fov_deg < 179.0:
        return None

    x1, y1, x2, y2 = bbox
    if not all(math.isfinite(value) for value in (x1, y1, x2, y2)):
        return None
    box_width_px = x2 - x1
    box_height_px = y2 - y1
    if box_width_px < 8 or box_width_px > image_width * 0.98:
        return None
    if box_height_px < 16 or box_height_px > image_height * 0.85:
        return None
    # Cropped objects have an artificially short box and lead to overestimated
    # ranges. Reject boxes touching the top/bottom frame boundaries.
    if x1 <= 1 or x2 >= image_width - 2 or y1 <= 1 or y2 >= image_height - 2:
        return None

    focal_length_px = image_width / (2.0 * math.tan(math.radians(horizontal_fov_deg) / 2.0))
    height_low_m, height_nominal_m, height_high_m = height_prior
    estimate_m = focal_length_px * height_nominal_m / box_height_px
    # Expand the physical-size interval by 15% to represent ordinary box and
    # nominal-FOV error. This is a conservative interval, not a statistical CI.
    range_low_m = focal_length_px * height_low_m / box_height_px * 0.85
    range_high_m = focal_length_px * height_high_m / box_height_px * 1.15

    # Ordinary monocular webcams are not validated for long-range measurement;
    # suppress values beyond this deliberately conservative operating envelope.
    if range_low_m > 20.0 or range_high_m > 30.0 or estimate_m > 15.0:
        return None

    return {
        "distance_estimate_m": round(estimate_m, 2),
        "distance_range_m": [round(max(0.3, range_low_m), 1), round(range_high_m, 1)],
        "distance_method": "bbox_height_class_prior_nominal_fov",
    }
