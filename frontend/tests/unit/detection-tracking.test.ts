import { describe, expect, it } from "vitest";

import { updateDetectionTracks } from "@/lib/detection-tracking";
import type { DetectionItem } from "@/types";

const personDetection: DetectionItem = {
  label: "person",
  confidence: 0.8,
  bbox: [10, 10, 110, 210],
  object_group: "pedestrian",
  hazard_review: true,
  distance_estimate_m: 4,
  distance_range_m: [2.5, 5.5],
  distance_method: "bbox_height_class_prior_nominal_fov",
};

describe("camera distance tracking", () => {
  it("keeps a nearby detection on one track and smooths successive estimates", () => {
    const first = updateDetectionTracks([personDetection], [], 1_000, 1);
    const second = updateDetectionTracks(
      [{ ...personDetection, bbox: [12, 12, 112, 212], distance_estimate_m: 5, distance_range_m: [3.5, 6.5] }],
      first.tracks,
      2_000,
      first.nextTrackId,
    );

    expect(first.detections[0].track_id).toBe(1);
    expect(second.detections[0].track_id).toBe(1);
    expect(second.detections[0].distance_estimate_m).toBeCloseTo(4.45);
    expect(second.detections[0].distance_range_m?.[0]).toBeCloseTo(2.95);
  });

  it("expires tracks after a gap and does not fabricate a reading without a current detection", () => {
    const first = updateDetectionTracks([personDetection], [], 1_000, 1);
    const missingFrame = updateDetectionTracks([], first.tracks, 3_000, first.nextTrackId);
    const expired = updateDetectionTracks([], missingFrame.tracks, 7_000, missingFrame.nextTrackId);

    expect(missingFrame.detections).toEqual([]);
    expect(missingFrame.tracks).toHaveLength(1);
    expect(expired.tracks).toEqual([]);
  });
});
