"""Prepare and validate a non-destructive YOLO road-hazard dataset copy.

This utility never creates bounding boxes. It keeps the original image-level
CSV as provenance and leaves every YOLO annotation pending until a human has
reviewed the image and the exported boxes.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import shutil
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import cv2


IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png"}
SPLIT_RATIOS = {"train": 0.70, "val": 0.15, "test": 0.15}

# Keep this order identical to datasets/road_damage_yolo/data.yaml. Do not
# rename, merge, or infer project-specific classes here.
CLASS_NAMES = [
    "pothole",
    "construction_zone",
    "crack",
    "waterlogged_road",
    "broken_edges",
    "open_manholes",
]
SOURCE_FOLDER_TO_CLASS_ID = {
    "potholes": 0,
    "construction_zones": 1,
    "cracks": 2,
    "waterlogged_roads": 3,
    "broken_edges": 4,
    "open_manholes": 5,
}
SOURCE_LABEL_TO_FOLDER = {
    "pothole": "potholes",
    "construction_zone": "construction_zones",
    "crack": "cracks",
    "waterlogged_road": "waterlogged_roads",
    "broken_edges": "broken_edges",
    "open_manhole": "open_manholes",
}
REVIEWED_STATES = {"reviewed-positive", "reviewed-negative"}


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read_csv(path: Path) -> list[dict[str, str]]:
    with path.open("r", newline="", encoding="utf-8-sig") as stream:
        return list(csv.DictReader(stream))


def write_csv(path: Path, fieldnames: list[str], rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)


def source_label_audit(
    source_root: Path,
    image_paths: list[Path],
    label_rows: list[dict[str, str]],
) -> tuple[dict[str, tuple[str, str]], list[dict[str, str]], list[dict[str, str]]]:
    """Return exact/proposed image-level labels and a transparent path audit."""
    image_set = {path.resolve() for path in image_paths}
    exact_labels: dict[str, tuple[str, str]] = {}
    candidate_labels: dict[str, tuple[str, str]] = {}
    path_audit: list[dict[str, str]] = []
    candidates: list[dict[str, str]] = []

    for row_number, row in enumerate(label_rows, start=2):
        raw_path = row.get("image", "").strip()
        label = row.get("label", "").strip()
        relative = Path(raw_path)
        if not raw_path or relative.is_absolute() or ".." in relative.parts:
            path_audit.append(
                {
                    "csv_row": str(row_number),
                    "original_csv_path": raw_path,
                    "image_level_label": label,
                    "status": "invalid_source_path",
                    "candidate_image_path": "",
                }
            )
            continue

        exact_path = (source_root / relative).resolve()
        if exact_path in image_set:
            previous = exact_labels.get(str(exact_path))
            if previous and previous[0] != label:
                status = "conflicting_exact_source_labels"
            else:
                exact_labels[str(exact_path)] = (label, "exact_csv_path")
                status = "exact_path"
            path_audit.append(
                {
                    "csv_row": str(row_number),
                    "original_csv_path": raw_path,
                    "image_level_label": label,
                    "status": status,
                    "candidate_image_path": "",
                }
            )
            continue

        folder = SOURCE_LABEL_TO_FOLDER.get(label)
        candidates_for_row: list[Path] = []
        if folder:
            image_folder = source_root / "images" / folder
            candidates_for_row = sorted(
                candidate
                for candidate in image_folder.glob(f"{relative.stem}.*")
                if candidate.is_file()
                and candidate.suffix.lower() in IMAGE_SUFFIXES
                and candidate.resolve() in image_set
            )

        if len(candidates_for_row) == 1:
            candidate = candidates_for_row[0].resolve()
            previous = candidate_labels.get(str(candidate))
            if previous and previous[0] != label:
                status = "conflicting_candidate_labels"
            else:
                candidate_labels[str(candidate)] = (
                    label,
                    "candidate_same_class_folder_and_stem_needs_confirmation",
                )
                status = "candidate_unique_needs_confirmation"
            candidate_relative = candidate.relative_to(source_root.resolve()).as_posix()
            path_audit.append(
                {
                    "csv_row": str(row_number),
                    "original_csv_path": raw_path,
                    "image_level_label": label,
                    "status": status,
                    "candidate_image_path": candidate_relative,
                }
            )
            candidates.append(
                {
                    "csv_row": str(row_number),
                    "original_csv_path": raw_path,
                    "image_level_label": label,
                    "candidate_image_path": candidate_relative,
                    "status": "unverified_suggestion_only",
                }
            )
        else:
            status = "missing_no_candidate" if not candidates_for_row else "ambiguous_candidates"
            path_audit.append(
                {
                    "csv_row": str(row_number),
                    "original_csv_path": raw_path,
                    "image_level_label": label,
                    "status": status,
                    "candidate_image_path": "",
                }
            )

    combined = dict(exact_labels)
    for image_path, value in candidate_labels.items():
        if image_path in combined and combined[image_path][0] != value[0]:
            combined[image_path] = (combined[image_path][0], "conflicting_image_level_labels")
        elif image_path not in combined:
            combined[image_path] = value

    return combined, path_audit, candidates


def assign_grouped_splits(
    records: list[dict[str, Any]],
) -> dict[str, str]:
    """Assign identical-file groups to one split with deterministic balancing."""
    groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    class_totals = Counter()
    for record in records:
        groups[record["sha256"]].append(record)
        class_totals[record["class_id"]] += 1

    target_images = {
        split: len(records) * ratio for split, ratio in SPLIT_RATIOS.items()
    }
    target_classes = {
        split: {
            class_id: class_totals[class_id] * ratio
            for class_id in range(len(CLASS_NAMES))
        }
        for split, ratio in SPLIT_RATIOS.items()
    }
    assigned_images = Counter()
    assigned_classes = {split: Counter() for split in SPLIT_RATIOS}
    assignment: dict[str, str] = {}

    def group_priority(item: tuple[str, list[dict[str, Any]]]) -> tuple[float, int, str]:
        digest, group_records = item
        class_counts = Counter(record["class_id"] for record in group_records)
        rarity = sum(
            count / max(class_totals[class_id], 1)
            for class_id, count in class_counts.items()
        )
        return (-rarity, -len(group_records), digest)

    for digest, group_records in sorted(groups.items(), key=group_priority):
        group_classes = Counter(record["class_id"] for record in group_records)
        group_size = len(group_records)

        def score(split: str) -> float:
            class_score = 0.0
            for class_id, count in group_classes.items():
                target = max(target_classes[split][class_id], 1.0)
                before = ((assigned_classes[split][class_id] - target) / target) ** 2
                after = (
                    (assigned_classes[split][class_id] + count - target) / target
                ) ** 2
                class_score += after - before

            target = max(target_images[split], 1.0)
            before = ((assigned_images[split] - target) / target) ** 2
            after = ((assigned_images[split] + group_size - target) / target) ** 2
            image_score = after - before
            return class_score + image_score

        selected = min(SPLIT_RATIOS, key=lambda split: (score(split), split))
        assignment[digest] = selected
        assigned_images[selected] += group_size
        assigned_classes[selected].update(group_classes)

    return assignment


def export_name(source_relative: str, digest: str) -> str:
    source_path = Path(source_relative)
    source_folder = source_path.parent.name
    return f"{source_folder}__{source_path.stem}__{digest[:10]}{source_path.suffix.lower()}"


def parse_yolo_label_file(
    label_path: Path,
) -> tuple[list[tuple[int, float, float, float, float]], list[str]]:
    boxes: list[tuple[int, float, float, float, float]] = []
    errors: list[str] = []
    for line_number, raw_line in enumerate(
        label_path.read_text(encoding="utf-8").splitlines(), start=1
    ):
        parts = raw_line.split()
        if len(parts) != 5:
            errors.append(f"{label_path.name}:{line_number}: expected 5 fields")
            continue
        try:
            class_id = int(parts[0])
            x_center, y_center, width, height = map(float, parts[1:])
        except ValueError:
            errors.append(f"{label_path.name}:{line_number}: non-numeric field")
            continue
        if not 0 <= class_id < len(CLASS_NAMES):
            errors.append(f"{label_path.name}:{line_number}: class ID out of range")
        if not all(math.isfinite(value) for value in (x_center, y_center, width, height)):
            errors.append(f"{label_path.name}:{line_number}: non-finite coordinate")
        elif (
            not 0 <= x_center <= 1
            or not 0 <= y_center <= 1
            or not 0 < width <= 1
            or not 0 < height <= 1
            or x_center - width / 2 < -1e-6
            or y_center - height / 2 < -1e-6
            or x_center + width / 2 > 1 + 1e-6
            or y_center + height / 2 > 1 + 1e-6
        ):
            errors.append(f"{label_path.name}:{line_number}: box outside normalized image bounds")
        boxes.append((class_id, x_center, y_center, width, height))
    return boxes, errors


def validate_dataset(output_root: Path, write_report: bool = True) -> dict[str, Any]:
    manifest_path = output_root / "reports" / "split_manifest.csv"
    review_path = output_root / "reports" / "visual_review_queue.csv"
    if not manifest_path.is_file() or not review_path.is_file():
        raise FileNotFoundError("Prepared dataset is missing its split manifest or review queue")

    manifest = read_csv(manifest_path)
    review_rows = read_csv(review_path)
    review_by_name = {row["export_name"]: row for row in review_rows}
    source_audit_path = output_root / "reports" / "source_path_audit.csv"
    source_audit_rows = read_csv(source_audit_path) if source_audit_path.is_file() else []
    path_candidates_path = output_root / "reports" / "path_reconciliation_candidates.csv"
    path_candidate_rows = read_csv(path_candidates_path) if path_candidates_path.is_file() else []
    errors: list[str] = []
    pending_images: list[str] = []
    image_hash_splits: dict[str, set[str]] = defaultdict(set)
    expected_labels: dict[str, set[str]] = {split: set() for split in SPLIT_RATIOS}
    boxes_per_class = Counter()
    total_boxes = 0
    present_label_files = 0
    empty_label_files = 0
    missing_label_files = 0
    reviewed_images = 0
    decoded_images = 0

    for row in manifest:
        split = row["split"]
        if split not in SPLIT_RATIOS:
            errors.append(f"Unknown split in manifest: {split}")
            continue
        export_name_value = row["export_name"]
        image_path = output_root / "images" / split / export_name_value
        label_path = output_root / "labels" / split / f"{Path(export_name_value).stem}.txt"
        expected_labels[split].add(label_path.name)
        expected_class_id = SOURCE_FOLDER_TO_CLASS_ID.get(row["source_folder_class"])
        if expected_class_id is None or row["class_id_reference_only"] != str(expected_class_id):
            errors.append(f"Source class reference mismatch: {export_name_value}")
        if not image_path.is_file():
            errors.append(f"Missing image: images/{split}/{export_name_value}")
            continue
        decoded = cv2.imread(str(image_path))
        if decoded is None or decoded.size == 0:
            errors.append(f"Unreadable image: images/{split}/{export_name_value}")
        else:
            decoded_images += 1
        actual_hash = sha256_file(image_path)
        if actual_hash != row["sha256"]:
            errors.append(f"Image content hash mismatch: images/{split}/{export_name_value}")
        image_hash_splits[actual_hash].add(split)

        review = review_by_name.get(export_name_value)
        if review is None:
            errors.append(f"Missing review-queue row: {export_name_value}")
            review = {}
        visual_status = review.get("visual_review_status", "pending")
        bbox_status = review.get("bbox_annotation_status", "pending")
        qa_status = review.get("qa_status", "pending")
        reviewer = review.get("reviewer", "").strip()
        qa_reviewer = review.get("qa_reviewer", "").strip()
        if (
            visual_status in REVIEWED_STATES
            and bbox_status == "complete"
            and qa_status == "verified"
            and reviewer
            and qa_reviewer
            and reviewer != qa_reviewer
        ):
            reviewed_images += 1
        else:
            pending_images.append(export_name_value)
        if visual_status in REVIEWED_STATES:
            if bbox_status != "complete":
                errors.append(f"Bounding-box review is not complete: {export_name_value}")
            if qa_status != "verified":
                errors.append(f"Independent QA is not verified: {export_name_value}")
            if not reviewer or not qa_reviewer:
                errors.append(f"Missing annotator or QA reviewer: {export_name_value}")
            elif reviewer == qa_reviewer:
                errors.append(f"Annotator and QA reviewer must be different: {export_name_value}")

        if not label_path.is_file():
            missing_label_files += 1
            if visual_status in REVIEWED_STATES:
                errors.append(f"Reviewed image has no explicit YOLO label file: {export_name_value}")
            continue
        present_label_files += 1
        boxes, label_errors = parse_yolo_label_file(label_path)
        errors.extend(label_errors)
        if not boxes:
            empty_label_files += 1
        total_boxes += len(boxes)
        for box in boxes:
            if 0 <= box[0] < len(CLASS_NAMES):
                boxes_per_class[box[0]] += 1

        if visual_status == "reviewed-positive" and not boxes:
            errors.append(f"Positive image has no boxes: {export_name_value}")
        if visual_status == "reviewed-negative" and boxes:
            errors.append(f"Negative image has boxes: {export_name_value}")
        if visual_status not in REVIEWED_STATES and boxes:
            errors.append(f"Boxes exist for an image not marked visually reviewed: {export_name_value}")

    cross_split_hashes = {
        digest: sorted(splits)
        for digest, splits in image_hash_splits.items()
        if len(splits) > 1
    }
    if cross_split_hashes:
        errors.append("Byte-identical images occur in more than one split")

    orphan_label_files = []
    for split in SPLIT_RATIOS:
        label_dir = output_root / "labels" / split
        for label_path in label_dir.glob("*.txt"):
            if label_path.name not in expected_labels[split]:
                orphan_label_files.append(f"labels/{split}/{label_path.name}")
    if orphan_label_files:
        errors.append("Orphan YOLO label files exist")

    image_counts = Counter(row["split"] for row in manifest)
    class_counts_by_split = {
        split: dict(
            Counter(
                row["source_folder_class"]
                for row in manifest
                if row["split"] == split
            )
        )
        for split in SPLIT_RATIOS
    }
    hash_group_sizes = Counter(row["sha256"] for row in manifest)
    source_path_status_counts = Counter(row["status"] for row in source_audit_rows)
    annotation_complete = (
        missing_label_files == 0
        and len(manifest) == len(review_rows)
        and reviewed_images == len(manifest)
        and not pending_images
    )
    training_ready = (
        annotation_complete
        and total_boxes > 0
        and not errors
        and not cross_split_hashes
        and not orphan_label_files
    )
    report: dict[str, Any] = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "dataset_state": "ready_for_training" if training_ready else "annotation_pending_or_validation_failed",
        "training_ready": training_ready,
        "manual_visual_truth_provable_by_script": False,
        "manual_visual_qa_attestations_complete": annotation_complete,
        "image_count": len(manifest),
        "images_decoded_successfully": decoded_images,
        "images_by_split": {split: image_counts[split] for split in SPLIT_RATIOS},
        "source_folder_class_counts_by_split": class_counts_by_split,
        "unique_exact_image_hashes": len(hash_group_sizes),
        "exact_duplicate_hash_groups": sum(size > 1 for size in hash_group_sizes.values()),
        "duplicate_image_files_retained": sum(size - 1 for size in hash_group_sizes.values()),
        "duplicate_detection_scope": "exact SHA-256 byte identity only; perceptual near-duplicates are not certified",
        "near_duplicate_manual_review_required": True,
        "source_image_level_csv_rows": len(source_audit_rows),
        "source_csv_path_status_counts": dict(source_path_status_counts),
        "unique_path_reconciliation_suggestions": len(path_candidate_rows),
        "images_reviewed_and_qa_verified": reviewed_images,
        "images_pending_visual_review_or_qa": len(pending_images),
        "annotation_files_present": present_label_files,
        "annotation_files_missing": missing_label_files,
        "empty_annotation_files_reviewed_as_negative_or_pending": empty_label_files,
        "bounding_boxes_validated_syntactically": total_boxes,
        "bounding_boxes_by_class_id": {
            str(class_id): boxes_per_class[class_id]
            for class_id in range(len(CLASS_NAMES))
        },
        "classes": [{"id": class_id, "name": name} for class_id, name in enumerate(CLASS_NAMES)],
        "identical_hashes_crossing_splits": cross_split_hashes,
        "orphan_label_files": orphan_label_files,
        "validation_errors": errors,
        "blocked_reasons": [],
    }
    if missing_label_files:
        report["blocked_reasons"].append("Every image needs an explicit YOLO label file; use an empty file only for a human-reviewed negative.")
    if pending_images:
        report["blocked_reasons"].append("Visual review and independent QA are incomplete for one or more images.")
    if total_boxes == 0:
        report["blocked_reasons"].append("No verified bounding boxes are available.")
    if errors:
        report["blocked_reasons"].append("One or more path, label-format, bounds, class-ID, or review-attestation checks failed.")
    if cross_split_hashes:
        report["blocked_reasons"].append("Identical image content crosses data splits.")

    if write_report:
        report_path = output_root / "reports" / "validation_report.json"
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report


def prepare_dataset(source_root: Path, output_root: Path) -> dict[str, Any]:
    source_root = source_root.resolve()
    output_root = output_root.resolve()
    if output_root.exists():
        raise FileExistsError(
            f"Refusing to overwrite existing prepared dataset: {output_root}"
        )
    if source_root == output_root or source_root in output_root.parents:
        raise ValueError("Prepared output must not be inside or equal to the source dataset")

    source_images = sorted(
        path
        for path in (source_root / "images").rglob("*")
        if path.is_file() and path.suffix.lower() in IMAGE_SUFFIXES
    )
    if not source_images:
        raise FileNotFoundError(f"No supported images found under {source_root / 'images'}")
    source_csv = source_root / "annotations" / "labels.csv"
    if not source_csv.is_file():
        raise FileNotFoundError(f"Missing image-level source labels: {source_csv}")

    label_rows = read_csv(source_csv)
    if not label_rows or not {"image", "label"}.issubset(label_rows[0]):
        raise ValueError("Source labels CSV must contain image,label columns")
    labels_by_image, path_audit, path_candidates = source_label_audit(
        source_root, source_images, label_rows
    )

    records: list[dict[str, Any]] = []
    for source_image in source_images:
        relative = source_image.relative_to(source_root).as_posix()
        source_folder = source_image.parent.name
        if source_folder not in SOURCE_FOLDER_TO_CLASS_ID:
            raise ValueError(f"Unmapped source image folder: {source_folder}")
        digest = sha256_file(source_image)
        label, provenance = labels_by_image.get(
            str(source_image.resolve()), ("", "directory_class_only_unverified")
        )
        records.append(
            {
                "source_path": source_image,
                "source_relative_path": relative,
                "source_folder_class": source_folder,
                "class_id": SOURCE_FOLDER_TO_CLASS_ID[source_folder],
                "source_image_level_label": label,
                "source_label_provenance": provenance,
                "sha256": digest,
                "export_name": export_name(relative, digest),
            }
        )

    export_names = [record["export_name"] for record in records]
    if len(export_names) != len(set(export_names)):
        raise ValueError("Generated export image names are not unique")
    split_by_hash = assign_grouped_splits(records)

    output_root.mkdir(parents=True)
    for split in SPLIT_RATIOS:
        (output_root / "images" / split).mkdir(parents=True)
        (output_root / "labels" / split).mkdir(parents=True)
    (output_root / "annotations").mkdir(parents=True)
    (output_root / "reports").mkdir(parents=True)

    manifest_rows: list[dict[str, str]] = []
    review_rows: list[dict[str, str]] = []
    for record in records:
        split = split_by_hash[record["sha256"]]
        destination = output_root / "images" / split / record["export_name"]
        shutil.copy2(record["source_path"], destination)
        if sha256_file(destination) != record["sha256"]:
            raise IOError(f"Copied image did not verify: {record['source_relative_path']}")
        manifest_rows.append(
            {
                "split": split,
                "export_name": record["export_name"],
                "source_relative_path": record["source_relative_path"],
                "source_folder_class": record["source_folder_class"],
                "class_id_reference_only": str(record["class_id"]),
                "source_image_level_label": record["source_image_level_label"],
                "source_label_provenance": record["source_label_provenance"],
                "sha256": record["sha256"],
                "visual_review_status": "pending",
                "bbox_annotation_status": "pending",
            }
        )
        review_rows.append(
            {
                "split": split,
                "export_name": record["export_name"],
                "source_relative_path": record["source_relative_path"],
                "source_folder_class_reference_only": record["source_folder_class"],
                "source_image_level_label_reference_only": record["source_image_level_label"],
                "source_label_provenance": record["source_label_provenance"],
                "visual_review_status": "pending",
                "bbox_annotation_status": "pending",
                "reviewer": "",
                "qa_status": "pending",
                "qa_reviewer": "",
                "notes": "",
            }
        )

    shutil.copy2(source_csv, output_root / "annotations" / "original_image_level_labels.csv")
    write_csv(
        output_root / "reports" / "source_path_audit.csv",
        ["csv_row", "original_csv_path", "image_level_label", "status", "candidate_image_path"],
        path_audit,
    )
    write_csv(
        output_root / "reports" / "path_reconciliation_candidates.csv",
        ["csv_row", "original_csv_path", "image_level_label", "candidate_image_path", "status"],
        path_candidates,
    )
    write_csv(
        output_root / "reports" / "split_manifest.csv",
        [
            "split",
            "export_name",
            "source_relative_path",
            "source_folder_class",
            "class_id_reference_only",
            "source_image_level_label",
            "source_label_provenance",
            "sha256",
            "visual_review_status",
            "bbox_annotation_status",
        ],
        manifest_rows,
    )
    write_csv(
        output_root / "reports" / "visual_review_queue.csv",
        [
            "split",
            "export_name",
            "source_relative_path",
            "source_folder_class_reference_only",
            "source_image_level_label_reference_only",
            "source_label_provenance",
            "visual_review_status",
            "bbox_annotation_status",
            "reviewer",
            "qa_status",
            "qa_reviewer",
            "notes",
        ],
        review_rows,
    )

    class_map_rows = [
        {
            "class_id": class_id,
            "yolo_class_name": class_name,
            "source_folder": next(
                folder for folder, mapped_id in SOURCE_FOLDER_TO_CLASS_ID.items()
                if mapped_id == class_id
            ),
            "status": "preserved_from_existing_data_yaml_no_boxes_created",
        }
        for class_id, class_name in enumerate(CLASS_NAMES)
    ]
    write_csv(
        output_root / "annotations" / "classes.csv",
        ["class_id", "yolo_class_name", "source_folder", "status"],
        class_map_rows,
    )
    (output_root / "annotations" / "classes.txt").write_text(
        "\n".join(CLASS_NAMES) + "\n", encoding="utf-8"
    )
    (output_root / "labels" / "ANNOTATION_PENDING.md").write_text(
        "# Annotation pending\n\n"
        "No YOLO label files are present by design. Missing labels do not mean verified negatives. "
        "Do not train from this directory until each image has been visually reviewed, every visible "
        "hazard box has been verified, reviewed negatives have explicit empty `.txt` files, and the "
        "validation report reports `training_ready: true`.\n",
        encoding="utf-8",
    )
    (output_root / "README.md").write_text(
        "# Prepared road-hazard dataset (annotation pending)\n\n"
        "This is a non-destructive copy of source images split by exact SHA-256 content groups. "
        "The original dataset, source image-level CSV, and model weights were not modified. "
        "No bounding boxes were generated and there is intentionally no `data.yaml` yet, to avoid "
        "accidentally training with missing labels interpreted as backgrounds.\n\n"
        "See the repository's `docs/ROAD_HAZARD_ANNOTATION_GUIDE.md` and the `reports/` CSV/JSON "
        "files. The source CSV path-correction candidates are suggestions only and need confirmation. "
        "After CVAT export and review-queue updates, run `./.venv/bin/python "
        "tools/road_damage_dataset.py validate --dataset datasets/road_damage_yolo_prepared_2026-12-19` "
        "from the repository root. The validator does not create labels or train a model.\n",
        encoding="utf-8",
    )

    return validate_dataset(output_root)


def rebuild_splits(output_root: Path) -> dict[str, Any]:
    """Rebalance a prepared copy before annotation; never move annotated data."""
    output_root = output_root.resolve()
    manifest_path = output_root / "reports" / "split_manifest.csv"
    review_path = output_root / "reports" / "visual_review_queue.csv"
    if not manifest_path.is_file() or not review_path.is_file():
        raise FileNotFoundError("Prepared dataset is missing its split manifest or review queue")
    if any(
        label_path
        for split in SPLIT_RATIOS
        for label_path in (output_root / "labels" / split).glob("*.txt")
    ):
        raise RuntimeError("Refusing to rebuild splits after any YOLO label file has been created")

    manifest = read_csv(manifest_path)
    review_rows = read_csv(review_path)
    assignment = assign_grouped_splits(
        [
            {"sha256": row["sha256"], "class_id": int(row["class_id_reference_only"])}
            for row in manifest
        ]
    )
    if any((output_root / "images" / split / ".split-rebuild-staging").exists() for split in SPLIT_RATIOS):
        raise FileExistsError("A split rebuild staging directory already exists")

    staging = output_root / ".split-rebuild-staging"
    staging.mkdir()
    try:
        for row in manifest:
            source_image = output_root / "images" / row["split"] / row["export_name"]
            if not source_image.is_file() or sha256_file(source_image) != row["sha256"]:
                raise IOError(f"Prepared image failed pre-move hash check: {row['export_name']}")
            shutil.move(str(source_image), str(staging / row["export_name"]))

        for row in manifest:
            new_split = assignment[row["sha256"]]
            destination = output_root / "images" / new_split / row["export_name"]
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(staging / row["export_name"]), str(destination))
            row["split"] = new_split
            if sha256_file(destination) != row["sha256"]:
                raise IOError(f"Prepared image failed post-move hash check: {row['export_name']}")
        staging.rmdir()
    except Exception:
        # Keep remaining staged copies for recovery rather than deleting data.
        raise

    review_by_name = {row["export_name"]: row for row in review_rows}
    for row in manifest:
        review_by_name[row["export_name"]]["split"] = row["split"]
    write_csv(manifest_path, list(manifest[0]), manifest)
    write_csv(review_path, list(review_rows[0]), review_rows)
    return validate_dataset(output_root)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    subparsers = parser.add_subparsers(dest="command", required=True)
    prepare_parser = subparsers.add_parser("prepare", help="Create a new, non-destructive grouped split copy")
    prepare_parser.add_argument(
        "--source",
        type=Path,
        default=Path("datasets/road_damage/Indian-Road-Damage-Infrastructure-Dataset-main"),
    )
    prepare_parser.add_argument(
        "--output", type=Path, default=Path("datasets/road_damage_yolo_prepared_2026-12-19")
    )
    validate_parser = subparsers.add_parser("validate", help="Validate paths and YOLO labels after annotation")
    validate_parser.add_argument(
        "--dataset", type=Path, default=Path("datasets/road_damage_yolo_prepared_2026-12-19")
    )
    rebalance_parser = subparsers.add_parser(
        "rebuild-splits", help="Rebalance a prepared dataset before any labels exist"
    )
    rebalance_parser.add_argument(
        "--dataset", type=Path, default=Path("datasets/road_damage_yolo_prepared_2026-12-19")
    )
    args = parser.parse_args()

    if args.command == "prepare":
        report = prepare_dataset(args.source, args.output)
    elif args.command == "rebuild-splits":
        report = rebuild_splits(args.dataset)
    else:
        report = validate_dataset(args.dataset.resolve())
    print(json.dumps(report, indent=2))
    return 0 if not report["validation_errors"] else 1


if __name__ == "__main__":
    raise SystemExit(main())