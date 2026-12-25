# Road-Damage Vision Integration

The backend loads the trained Ultralytics YOLOv8 checkpoint at `models/best.pt`.

The verified model properties are:

- Task: `detect`
- Model file: `models/best.pt`
- Classes: `pothole`, `construction_zone`, `crack`, `waterlogged_road`, `broken_edges`, `open_manholes`
- Runtime: Ultralytics YOLO with `conf=0.25` and `iou=0.45`

No separate accuracy or precision claim is made by the application. Confidence values are raw model outputs and detections require human verification before use in safety decisions.

## Deployment

Local backend:

```bash
MODEL_PATH=../models/best.pt
```

Docker Compose mounts the repository checkpoint and sets:

```bash
MODEL_PATH=/app/models/best.pt
```

Restart the backend after changing `MODEL_PATH`. `/api/v1/detections/image` will report `model_ready=false` and emit no detections if loading fails.

## Camera distance estimates

Live camera detections may include a rough monocular distance interval when the detected class has a documented nominal-size prior and the object is sufficiently large and not clipped by the frame. The estimate uses focal length inferred from `CAMERA_HORIZONTAL_FOV_DEG`. The default 70° is only a nominal setting.

No camera intrinsic calibration or ground-truth distance measurements are present in the repository. Estimates are not validated for safety use.
