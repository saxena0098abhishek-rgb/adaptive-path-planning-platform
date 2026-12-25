from __future__ import annotations

from io import BytesIO

from PIL import Image


def test_image_endpoint_does_not_claim_model_inference(client, tmp_path, monkeypatch):
    monkeypatch.setattr("app.api.v1.detections.settings.upload_dir", str(tmp_path))
    from app.services.ai_service import inference_service

    monkeypatch.setattr(inference_service, "model_ready", False)
    monkeypatch.setattr(inference_service, "weights_file_present", False)
    monkeypatch.setattr(inference_service, "model_name", "learned-inference-unavailable")
    image_bytes = BytesIO()
    Image.new("RGB", (64, 64), (100, 100, 100)).save(image_bytes, format="JPEG")

    response = client.post(
        "/api/v1/detections/image",
        files={"image": ("road.jpg", image_bytes.getvalue(), "image/jpeg")},
    )

    assert response.status_code == 503
    payload = response.json()
    assert payload["error"]["code"] == "503"
    assert "MODEL_PATH" in payload["error"]["message"]


def test_camera_frame_endpoint_returns_dimensions_and_model_status(client, monkeypatch):
    from app.services.ai_service import inference_service

    monkeypatch.setattr(inference_service, "model_ready", False)
    monkeypatch.setattr(inference_service, "weights_file_present", False)
    monkeypatch.setattr(inference_service, "model_name", "learned-inference-unavailable")
    image_bytes = BytesIO()
    Image.new("RGB", (96, 64), (100, 100, 100)).save(image_bytes, format="JPEG")

    response = client.post(
        "/api/v1/detections/frame",
        files={"image": ("frame.jpg", image_bytes.getvalue(), "image/jpeg")},
    )

    assert response.status_code == 503
    payload = response.json()
    assert payload["error"]["code"] == "503"
    assert "MODEL_PATH" in payload["error"]["message"]


def test_camera_frame_endpoint_returns_model_boxes_and_confidence(client, monkeypatch):
    from app.services.ai_service import Detection, inference_service

    monkeypatch.setattr(
        inference_service,
        "run_detection_bytes",
        lambda _data: (
            [Detection(label="person", confidence=0.73, bbox=[10.0, 12.0, 45.0, 60.0], object_group="pedestrian", hazard_review=True, distance_estimate_m=3.88, distance_range_m=[2.7, 5.3], distance_method="bbox_height_class_prior_nominal_fov")],
            12.5,
            "Detection completed by the configured learned model. Confidence is model output.",
            (96, 64),
        ),
    )
    image_bytes = BytesIO()
    Image.new("RGB", (96, 64), (100, 100, 100)).save(image_bytes, format="JPEG")

    response = client.post(
        "/api/v1/detections/frame",
        files={"image": ("frame.jpg", image_bytes.getvalue(), "image/jpeg")},
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["detections"] == [
        {
            "label": "person",
            "confidence": 0.73,
            "bbox": [10.0, 12.0, 45.0, 60.0],
            "object_group": "pedestrian",
            "hazard_review": True,
            "review_note": None,
            "distance_estimate_m": 3.88,
            "distance_range_m": [2.7, 5.3],
            "distance_method": "bbox_height_class_prior_nominal_fov",
        }
    ]
    assert payload["processing_ms"] == 12.5


def test_camera_frame_endpoint_rejects_invalid_image(client):
    response = client.post(
        "/api/v1/detections/frame",
        files={"image": ("frame.jpg", b"not an image", "image/jpeg")},
    )

    assert response.status_code == 422
