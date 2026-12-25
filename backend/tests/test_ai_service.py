from __future__ import annotations

from app.services.distance_estimation import estimate_bbox_distance
from app.services.ai_service import InferenceService


def test_existing_weights_file_does_not_claim_model_is_loaded(tmp_path, monkeypatch):
    weights = tmp_path / "weights.pt"
    weights.write_bytes(b"not-a-loaded-model")
    monkeypatch.setattr("app.services.ai_service.settings.model_path", str(weights))

    service = InferenceService()
    detections, processing_ms, message = service.run_detection(str(tmp_path / "road.jpg"))

    assert service.weights_file_present is True
    assert service.model_ready is False
    assert detections == []
    assert processing_ms >= 0
    assert "could not be loaded" in message
    assert "No detections were emitted" in message


def test_missing_weights_does_not_emit_pseudo_detections(tmp_path, monkeypatch):
    monkeypatch.setattr("app.services.ai_service.settings.model_path", str(tmp_path / "missing.pt"))
    service = InferenceService()

    detections, _, message = service.run_detection(str(tmp_path / "road.jpg"))

    assert service.model_ready is False
    assert detections == []
    assert "inference is not configured" in message.lower()


def test_bbox_distance_uses_configured_fov_and_returns_conservative_range():
    estimate = estimate_bbox_distance("person", [100.0, 100.0, 200.0, 300.0], 640, 480, 70.0)

    assert estimate is not None
    assert estimate["distance_estimate_m"] == 3.88
    assert estimate["distance_range_m"] == [2.7, 5.3]
    assert estimate["distance_method"] == "bbox_height_class_prior_nominal_fov"


def test_bbox_distance_is_unavailable_for_unknown_or_truncated_objects():
    unknown_class = estimate_bbox_distance("pothole", [100.0, 100.0, 200.0, 300.0], 640, 480, 70.0)
    cropped_object = estimate_bbox_distance("person", [100.0, 100.0, 200.0, 479.0], 640, 480, 70.0)

    assert unknown_class is None
    assert cropped_object is None
