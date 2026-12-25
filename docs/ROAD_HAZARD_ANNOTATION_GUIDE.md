# Road-hazard object-detection annotation guide

## Current status and safety rule

The source dataset has 1,049 image files. Its CSV contains image-level labels, not object boxes. The prepared copy therefore starts with **zero YOLO box files** and all 1,049 images in the visual-review queue. A source class or folder name is only a hint; it is not proof that the hazard is visible in that image. Do not train until every image has been reviewed, every visible box has been checked by a second reviewer, and the dataset validation report is clear.

The prepared dataset is created at `datasets/road_damage_yolo_prepared_2026-12-19/`. It does not replace the source dataset or the earlier YOLO export. It intentionally has no active `data.yaml`, so missing labels cannot be mistaken for verified background examples.

## Preserve the existing classes

Use the existing model class order and IDs exactly as listed in `datasets/road_damage_yolo/data.yaml`:

| ID | YOLO class name | Meaning for annotation |
|---:|---|---|
| 0 | `pothole` | A visible road-surface cavity/depression. |
| 1 | `construction_zone` | A visible road work/repair area, including its associated excavation or temporary setup. Do not label every standalone obstruction as construction. |
| 2 | `crack` | A visible linear road-surface fracture. |
| 3 | `waterlogged_road` | The visibly water-covered portion of the roadway, not the whole scene. |
| 4 | `broken_edges` | Visible erosion/collapse along a road edge or shoulder. |
| 5 | `open_manholes` | A visible uncovered or partially uncovered manhole opening. |

Do not silently rename, merge, or add classes. The directory/CSV spellings differ slightly from the human-readable descriptions; the numeric order above remains authoritative for YOLO export.

### Relation to the intended project classes

- **Potholes** correspond to existing `pothole` (ID 0).
- **Cracks** correspond to existing `crack` (ID 2).
- **Speed breakers** have no existing class. They are not potholes, broken edges, or construction zones. Add a dedicated class only after you approve that taxonomy change and obtain suitable examples.
- **Roadblocks** are not a general existing class. A barrier that is visibly part of road repair may be within `construction_zone` (ID 1); a standalone roadblock must not be silently mapped to that class. Agree on a separate class and annotation policy before labeling it.
- Open manholes, waterlogged roads, broken edges, and construction/repair zones remain separate existing classes even if they are outside the initial four project targets.

## CVAT workflow

1. Back up the source dataset and keep it read-only. Use the prepared copy as the annotation workspace. The source CSV is preserved at `datasets/road_damage_yolo_prepared_2026-12-19/annotations/original_image_level_labels.csv`.
2. Create a CVAT project named **Road hazard detection — six source classes**. Add labels in this exact order: `pothole`, `construction_zone`, `crack`, `waterlogged_road`, `broken_edges`, `open_manholes`. Do not add speed-breaker or roadblock labels until the class policy is approved.
3. Create three tasks using the prepared `images/train`, `images/val`, and `images/test` folders. Keep the split assignment unchanged. If using a hosted CVAT service, confirm that uploading the images is acceptable for your privacy requirements; otherwise use a self-hosted CVAT instance.
4. Treat the image-level CSV and source folder names only as review hints. They are **not** box labels and must not be imported or exported as detections. Review every image. Mark it `reviewed-positive` if at least one target hazard is visible, or `reviewed-negative` only after confirming no in-scope hazard is visible. Mark ambiguous, blurred, or non-road images for adjudication rather than calling them negative.
5. Draw one tight, axis-aligned rectangle around each distinct visible hazard instance. Do not infer hidden portions or draw a box merely because the image came from a class-named folder. Use the per-class rules below.
6. Export each task in CVAT's **Ultralytics YOLO** format. Confirm the exported label ID order matches the six-class table. Place each `.txt` file in the corresponding prepared `labels/<split>/` directory beside its matching image name. For every human-reviewed negative image, create a zero-byte `.txt` file with the matching image stem; an absent file means **not yet annotated**, not negative.
7. Update `reports/visual_review_queue.csv`: set `visual_review_status` to `reviewed-positive` or `reviewed-negative`; set `bbox_annotation_status` to `complete`; fill `reviewer`; set `qa_status` to `verified`; and fill `qa_reviewer` with a different person's identifier. The second reviewer must inspect every image and box, not merely sample the export. Record disagreements/adjudications in `notes`.
8. From the repository root, run `./.venv/bin/python tools/road_damage_dataset.py validate --dataset datasets/road_damage_yolo_prepared_2026-12-19`. Resolve every reported error. It checks paths, exact image hashes, label presence, class IDs, normalized coordinates, box bounds, split leakage, and review attestations. It cannot prove a box is visually correct; that requires the human QA pass. Training remains blocked until boxes exist and that pass is complete.

## Drawing consistent boxes

- Use the smallest rectangle that contains the full **visible** hazard, with a small margin only when needed to include its boundary. Exclude unrelated roadway, vehicles, sky, and scenery.
- Keep each instance separate. Do not combine several potholes or cracks into one scene-sized rectangle. Overlapping boxes are acceptable when two distinct hazards genuinely overlap in the image.
- For a crack, follow the visible fracture from end to end with a narrow rectangle. Do not include an entire lane or road section just because the crack is long.
- For a pothole, include the visible cavity and its rim; do not box shadows or unrelated surface discoloration as a pothole.
- For an open manhole, box the visible opening/cover hazard, not a closed intact cover or the surrounding street block.
- For waterlogging, box the visibly waterlogged roadway region. Do not extend the box across dry road or off-road water.
- For broken edges, include the visibly eroded/collapsed edge or shoulder. Do not box an intact curb or the whole road.
- For a construction/repair zone, box the visible repair/work area. Include associated barriers only when they are part of that work zone; do not create an extra `construction_zone` box for a standalone roadblock.
- If a hazard is partly occluded, box only the visible extent. If its class or boundary cannot be identified confidently, flag it for adjudication; never invent the hidden extent.
- If one image contains multiple in-scope classes, annotate each visible instance using its own class ID. Do not force the image into only its source image-level class.

## Source inventory and unresolved data issues

- 1,049 image files are available for visual review and box annotation.
- The source CSV has 1,200 rows. Of those, 805 paths match exactly; 244 missing CSV paths have a unique same-class-folder/same-stem candidate (preserved as suggestions only); 151 CSV paths have no candidate image. Review `reports/source_path_audit.csv` and `reports/path_reconciliation_candidates.csv` before relying on any source-level class hint.
- Exact SHA-256 duplicate content is retained but grouped into one split, so identical image bytes cannot leak across train, validation, and test. Duplicate files remain in the prepared copy; none are deleted. This does not certify visually similar near-duplicates; review those manually during dataset QA.
- The six source classes are not the same taxonomy as the intended four project terms. In particular, speed breakers and generic roadblocks are not covered by the current class list.

## YOLO format checks

Each positive image's text file must have one row per box:

`class_id x_center y_center width height`

Coordinates are normalized to the image dimensions and must be finite, positive in size, and remain within `[0, 1]`. Use class IDs 0–5 from the table. Reviewed negatives have an empty text file. Never use an image-level label as a YOLO row, and never run training while labels are absent or unverified.