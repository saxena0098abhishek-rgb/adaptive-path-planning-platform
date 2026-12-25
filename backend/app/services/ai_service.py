from __future__ import annotations

import io
import os
import threading
import time
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, UnidentifiedImageError

from app.core.config import settings
from app.services.distance_estimation import estimate_bbox_distance


@dataclass
class Detection:
    label: str
    confidence: float
    bbox: list[float]
    object_group: str = "detected_object"
    hazard_review: bool = False
    review_note: str | None = None
    distance_estimate_m: float | None = None
    distance_range_m: list[float] | None = None
    distance_method: str | None = None


_ANIMAL_LABELS = {"bird", "cat", "dog", "horse", "sheep", "cow", "elephant", "bear", "zebra", "giraffe"}
_OBSTACLE_REVIEW_LABELS = {
    "pothole", "road_crack", "broken_road", "road_debris", "debris", "traffic_cone",
    "backpack", "handbag", "suitcase", "sports_ball", "skateboard", "bottle", "chair", "bench",
}
_ROAD_HAZARD_LABELS = {
    "pothole",
    "construction_zone",
    "crack",
    "waterlogged_road",
    "broken_edges",
    "open_manholes",
}


def _object_review(label: str) -> tuple[str, bool, str | None]:
    normalized = label.strip().lower().replace(" ", "_")
    if normalized == "person":
        return "pedestrian", True, "Pedestrian presence warrants human review; this class alone does not establish danger."
    if normalized in _ANIMAL_LABELS:
        return "animal", True, "Animal presence warrants human review; this class alone does not establish danger."
    if normalized in _OBSTACLE_REVIEW_LABELS:
        return "possible_obstacle", True, "Possible obstacle class; verify its position and context before reporting."
    if normalized in {"bicycle", "car", "motorcycle", "bus", "truck"}:
        return "road_user", False, None
    if normalized in _ROAD_HAZARD_LABELS:
        return "road_hazard", True, "Detected road hazard; verify location and context before reporting or rerouting."
    return "detected_object", False, None


class InferenceService:
    def __init__(self) -> None:
        configured_path = settings.model_path
        if configured_path and not os.path.isabs(configured_path):
            backend_root = Path(__file__).resolve().parents[2]
            candidates = (
                (backend_root / configured_path).resolve(),
                (backend_root.parent / configured_path).resolve(),
                (Path.cwd() / configured_path).resolve(),
            )
            configured_path = next((str(candidate) for candidate in candidates if candidate.is_file()), str(candidates[0]))
        self.model_path = configured_path
        self.weights_file_present = bool(self.model_path and os.path.isfile(self.model_path))
        self.model = None
        self.model_ready = False
        self.model_name = "learned-inference-unavailable"
        self.load_error: str | None = None
        self._inference_lock = threading.Lock()

        if not self.weights_file_present:
            return

        try:
            if self.model_path.lower().endswith(".onnx"):
                self.model = cv2.dnn.readNetFromONNX(self.model_path)
                self.model_ready = True
                self.model_name = os.path.basename(self.model_path or "road-damage-model")
            else:
                try:
                    from ultralytics import YOLO  # type: ignore[import-not-found]

                    self.model = YOLO(self.model_path)
                    names = getattr(self.model, "names", {})
                    class_names = ([str(name) for name in names.values()] if isinstance(names, dict) else [str(name) for name in names])
                    expected_names = [name.strip() for name in settings.model_class_names.split(",") if name.strip()]
                    if set(class_names) != set(expected_names) or len(class_names) != len(expected_names):
                        self.model = None
                        self.load_error = (
                            f"Loaded model classes do not match the configured road-hazard classes. "
                            f"Found {class_names}; expected {expected_names}."
                        )
                        return
                    self.model_ready = True
                    self.model_name = os.path.basename(self.model_path or "road-damage-model")
                except ImportError:
                    self.load_error = "Ultralytics is not installed; export the licensed road-damage model to ONNX for CPU deployment."
        except Exception as exc:
            self.load_error = f"{type(exc).__name__}: {exc}"

    def model_status_message(self) -> str:
        if self.weights_file_present:
            if self.load_error:
                return f"The trained YOLO model could not be loaded: {self.load_error}"
            return "The trained YOLO model is unavailable."
        return "MODEL_PATH does not point to an existing trained YOLO weights file."

    def run_detection(self, image_path: str) -> tuple[list[Detection], float, str]:
        start = time.perf_counter()

        if not self.model_ready:
            elapsed = (time.perf_counter() - start) * 1000
            if self.weights_file_present:
                message = "The configured weights file could not be loaded. No detections were emitted."
                if self.load_error:
                    message += f" Loader error: {self.load_error}"
            else:
                message = "YOLO inference is not configured. Set MODEL_PATH to a compatible Ultralytics YOLO weights file. No detections were emitted."
            return [], elapsed, message

        try:
            image = cv2.imread(image_path)
            if image is None:
                raise ValueError("The uploaded image could not be decoded by OpenCV.")
            return self._run_detection(image, start)
        except Exception as exc:
            elapsed = (time.perf_counter() - start) * 1000
            return [], elapsed, f"Inference failed safely. No detections were emitted. Loader error: {type(exc).__name__}: {exc}"

    def run_detection_bytes(self, data: bytes) -> tuple[list[Detection], float, str, tuple[int, int]]:
        start = time.perf_counter()
        image = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR)
        if image is None:
            raise ValueError("The camera frame could not be decoded by OpenCV.")
        height, width = image.shape[:2]
        detections, processing_ms, message = self._run_detection(image, start)
        return detections, processing_ms, message, (width, height)

    def _run_detection(self, image: np.ndarray, start: float) -> tuple[list[Detection], float, str]:
        if not self.model_ready:
            elapsed = (time.perf_counter() - start) * 1000
            if self.weights_file_present:
                message = "The configured weights file could not be loaded. No detections were emitted."
                if self.load_error:
                    message += f" Loader error: {self.load_error}"
            else:
                message = "YOLO inference is not configured. Set MODEL_PATH to a compatible Ultralytics YOLO weights file. No detections were emitted."
            return [], elapsed, message

        try:
            detections: list[Detection] = []
            if str(self.model_path).lower().endswith(".onnx"):
                height, width = image.shape[:2]
                blob = cv2.dnn.blobFromImage(image, 1 / 255.0, (640, 640), swapRB=True, crop=False)
                with self._inference_lock:
                    self.model.setInput(blob)
                    outputs = self.model.forward()
                output = np.asarray(outputs)
                if output.ndim == 3:
                    output = output[0]
                    if output.shape[0] < output.shape[1]:
                        output = output.T

                class_names = [name.strip() for name in settings.model_class_names.split(",") if name.strip()]
                boxes: list[list[float]] = []
                confidences: list[float] = []
                class_ids: list[int] = []
                for row in output:
                    if row.size < 6:
                        continue
                    cx, cy, w, h = [float(v) for v in row[:4]]
                    score_values = row[4:]
                    class_count = max(1, len(class_names))
                    if score_values.size > class_count:
                        class_id = int(np.argmax(score_values[:class_count]))
                        confidence = float(score_values[class_count]) * float(score_values[class_id])
                    else:
                        class_id = int(np.argmax(score_values[:class_count]))
                        confidence = float(score_values[class_id])
                    if confidence < 0.25:
                        continue
                    scale_x = width / 640.0
                    scale_y = height / 640.0
                    x1 = (cx - w / 2.0) * scale_x
                    y1 = (cy - h / 2.0) * scale_y
                    x2 = (cx + w / 2.0) * scale_x
                    y2 = (cy + h / 2.0) * scale_y
                    boxes.append([x1, y1, x2, y2])
                    confidences.append(confidence)
                    class_ids.append(class_id)

                indices = cv2.dnn.NMSBoxes(boxes, confidences, 0.25, 0.45) if boxes else []
                for index in np.asarray(indices).reshape(-1).tolist():
                    class_id = class_ids[index]
                    label = class_names[class_id] if class_id < len(class_names) else f"class_{class_id}"
                    group, review, note = _object_review(label)
                    detections.append(Detection(label=label, confidence=confidences[index], bbox=boxes[index], object_group=group, hazard_review=review, review_note=note))
            else:
                with self._inference_lock:
                    results = self.model.predict(source=image, conf=0.25, iou=0.45, imgsz=640, device="cpu", half=False, max_det=100, verbose=False)
                for result in results:
                    names = result.names or {}
                    result_boxes = getattr(result, "boxes", None)
                    if result_boxes is None:
                        continue
                    for box in result_boxes:
                        xyxy = box.xyxy[0].detach().cpu().tolist()
                        confidence = float(box.conf[0].detach().cpu().item())
                        class_id = int(box.cls[0].detach().cpu().item())
                        label = str(names.get(class_id, f"class_{class_id}"))
                        group, review, note = _object_review(label)
                        detections.append(Detection(label=label, confidence=confidence, bbox=[float(v) for v in xyxy], object_group=group, hazard_review=review, review_note=note))

            image_height, image_width = image.shape[:2]
            for detection in detections:
                distance = estimate_bbox_distance(
                    detection.label,
                    detection.bbox,
                    image_width,
                    image_height,
                    settings.camera_horizontal_fov_deg,
                )
                if distance is not None:
                    detection.distance_estimate_m = float(distance["distance_estimate_m"])
                    detection.distance_range_m = [float(value) for value in distance["distance_range_m"]]
                    detection.distance_method = str(distance["distance_method"])

            elapsed = (time.perf_counter() - start) * 1000
            return detections[:100], elapsed, "Detection completed by the configured learned model. Confidence is model output."
        except Exception as exc:
            elapsed = (time.perf_counter() - start) * 1000
            return [], elapsed, f"Inference failed safely. No detections were emitted. Loader error: {type(exc).__name__}: {exc}"


def validate_image_bytes(data: bytes, max_bytes: int) -> tuple[str, tuple[int, int]]:
    if len(data) > max_bytes:
        raise ValueError(f"File too large. Max {max_bytes // (1024 * 1024)}MB")
    if len(data) == 0:
        raise ValueError("The uploaded image is empty.")

    try:
        with Image.open(io.BytesIO(data)) as image:
            image.verify()
        with Image.open(io.BytesIO(data)) as image:
            image_format = (image.format or "").upper()
            width, height = image.size
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise ValueError("The upload is not a readable JPEG, PNG, or WebP image.") from exc

    if image_format not in {"JPEG", "PNG", "WEBP"}:
        raise ValueError("Only JPEG, PNG, and WebP images are accepted.")
    if width < 32 or height < 32:
        raise ValueError("Image dimensions are too small. Minimum size is 32 x 32 pixels.")
    if width * height > 40_000_000:
        raise ValueError("Image dimensions are too large. Maximum supported area is 40 megapixels.")
    return image_format, (width, height)


inference_service = InferenceService()
