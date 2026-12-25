"""Import the verified CVAT YOLO export and fine-tune Ultralytics YOLO11."""
from __future__ import annotations

import argparse
import json
import shutil
from collections import Counter
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DATASET = ROOT / "datasets" / "road_damage_yolo_prepared_2026-12-19"
CVAT = ROOT / "datasets" / "cvat_exports"
CLASS_NAMES = [
    "pothole",
    "construction_zone",
    "crack",
    "waterlogged_road",
    "broken_edges",
    "open_manholes",
]


def import_cvat() -> dict:
    split_map = {"train": "train", "valid": "val", "test": "test"}
    report = {"matched": {}, "missing_images": {}, "boxes_by_class": Counter(), "boxes": 0}

    for cv_split, data_split in split_map.items():
        image_dir = DATASET / "images" / data_split
        label_dir = DATASET / "labels" / data_split
        label_dir.mkdir(parents=True, exist_ok=True)

        for old_label in label_dir.glob("*.txt"):
            old_label.unlink()

        images = {image.stem: image for image in image_dir.glob("*") if image.is_file()}
        cv_labels = [
            path for path in (CVAT / cv_split / "obj_train_data").glob("*.txt")
            if path.is_file()
        ]
        matched = 0
        boxes = 0
        for cv_label in cv_labels:
            image = images.get(cv_label.stem)
            if image is None:
                report["missing_images"].setdefault(cv_split, []).append(cv_label.name)
                continue
            destination = label_dir / f"{cv_label.stem}.txt"
            destination.write_text(cv_label.read_text(encoding="utf-8"), encoding="utf-8")
            matched += 1
            for raw_line in cv_label.read_text(encoding="utf-8").strip().splitlines():
                parts = raw_line.split()
                if len(parts) != 5:
                    raise RuntimeError(f"Invalid YOLO line in {cv_label}: {raw_line}")
                class_id = int(parts[0])
                values = [float(value) for value in parts[1:]]
                if class_id not in range(6) or any(value < 0 or value > 1 for value in values):
                    raise RuntimeError(f"Invalid YOLO box in {cv_label}: {raw_line}")
                report["boxes_by_class"][class_id] += 1
                boxes += 1

        for image in images.values():
            label = label_dir / f"{image.stem}.txt"
            if not label.exists():
                label.write_text("", encoding="utf-8")

        report["matched"][data_split] = matched
        report.setdefault("matched_labels_with_boxes", {})[data_split] = sum(
            1 for image in images.values()
            if (label_dir / f"{image.stem}.txt").read_text(encoding="utf-8").strip()
        )

    report["boxes"] = sum(report["boxes_by_class"].values())
    report["boxes_by_class"] = dict(sorted(report["boxes_by_class"].items()))
    return report


def train_model(epochs: int, batch: int, device: str) -> dict:
    from ultralytics import YOLO

    model = YOLO(str(ROOT / "yolo11n.pt"))
    results = model.train(
        data=str(DATASET / "data.yaml"),
        epochs=epochs,
        batch=batch,
        imgsz=640,
        device=device,
        workers=2,
        project=str(ROOT / "runs" / "road_hazards"),
        name="yolo11n-cvat",
        exist_ok=True,
        patience=10,
        pretrained=True,
        plots=True,
        verbose=True,
    )

    save_dir = Path(results.save_dir)
    best = save_dir / "weights" / "best.pt"
    if not best.is_file():
        raise RuntimeError(f"Training completed without best.pt: {save_dir}")

    model_dir = ROOT / "backend" / "models"
    model_dir.mkdir(parents=True, exist_ok=True)
    deployed = model_dir / "road_hazards.pt"
    shutil.copy2(best, deployed)

    metrics = model.val(data=str(DATASET / "data.yaml"), split="test", device=device, verbose=False)
    return {
        "save_dir": str(save_dir),
        "deployed_weights": str(deployed),
        "box_map50": getattr(getattr(metrics, "box", None), "map50", None),
        "box_map": getattr(getattr(metrics, "box", None), "map", None),
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--import-cvat", action="store_true")
    parser.add_argument("--train", action="store_true")
    parser.add_argument("--epochs", type=int, default=20)
    parser.add_argument("--batch", type=int, default=8)
    parser.add_argument("--device", default="cpu")
    args = parser.parse_args()

    if args.import_cvat:
        print(json.dumps(import_cvat(), indent=2))
    if args.train:
        print(json.dumps(train_model(args.epochs, args.batch, args.device), indent=2))
    if not args.import_cvat and not args.train:
        parser.print_help()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
