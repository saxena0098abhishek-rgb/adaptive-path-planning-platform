import type { DetectionItem } from "@/types";

export type DistanceTrack = {
  id: number;
  label: string;
  bbox: [number, number, number, number];
  distanceEstimateM: number;
  distanceRangeM: [number, number];
  lastSeenAt: number;
};

export type TrackedDetection = DetectionItem & { track_id?: number | null };

function intersectionOverUnion(first: number[], second: number[]) {
  const intersectionWidth = Math.max(0, Math.min(first[2], second[2]) - Math.max(first[0], second[0]));
  const intersectionHeight = Math.max(0, Math.min(first[3], second[3]) - Math.max(first[1], second[1]));
  const intersection = intersectionWidth * intersectionHeight;
  const firstArea = Math.max(0, first[2] - first[0]) * Math.max(0, first[3] - first[1]);
  const secondArea = Math.max(0, second[2] - second[0]) * Math.max(0, second[3] - second[1]);
  const union = firstArea + secondArea - intersection;
  return union > 0 ? intersection / union : 0;
}

function centersAreNear(first: number[], second: number[]) {
  const firstX = (first[0] + first[2]) / 2;
  const firstY = (first[1] + first[3]) / 2;
  const secondX = (second[0] + second[2]) / 2;
  const secondY = (second[1] + second[3]) / 2;
  const firstDiagonal = Math.hypot(first[2] - first[0], first[3] - first[1]);
  const secondDiagonal = Math.hypot(second[2] - second[0], second[3] - second[1]);
  return Math.hypot(firstX - secondX, firstY - secondY) <= Math.max(firstDiagonal, secondDiagonal) * 0.6;
}

export function updateDetectionTracks(
  detections: DetectionItem[],
  previousTracks: DistanceTrack[],
  nowMs: number,
  nextTrackId: number,
) {
  const activeTracks = previousTracks.filter((track) => nowMs - track.lastSeenAt <= 5_000);
  const matchedTrackIds = new Set<number>();
  const nextTracks: DistanceTrack[] = [];
  const trackedDetections: TrackedDetection[] = detections.map((detection) => ({ ...detection, track_id: null }));
  const smoothingFactor = 0.45;

  detections.forEach((detection, index) => {
    const measuredDistance = detection.distance_estimate_m;
    const measuredRange = detection.distance_range_m;
    if (
      !detection.hazard_review
      || typeof measuredDistance !== "number"
      || !Number.isFinite(measuredDistance)
      || !measuredRange
      || measuredRange.length !== 2
    ) return;

    const candidate = activeTracks
      .filter((track) => track.label === detection.label && !matchedTrackIds.has(track.id))
      .map((track) => ({
        track,
        overlap: intersectionOverUnion(track.bbox, detection.bbox),
        nearCenter: centersAreNear(track.bbox, detection.bbox),
      }))
      .filter(({ overlap, nearCenter }) => overlap >= 0.05 || nearCenter)
      .sort((first, second) => second.overlap - first.overlap)[0]?.track;

    const trackId = candidate?.id ?? nextTrackId++;
    const smoothedDistance = candidate
      ? candidate.distanceEstimateM * (1 - smoothingFactor) + measuredDistance * smoothingFactor
      : measuredDistance;
    const smoothedRange: [number, number] = candidate
      ? [
          candidate.distanceRangeM[0] * (1 - smoothingFactor) + measuredRange[0] * smoothingFactor,
          candidate.distanceRangeM[1] * (1 - smoothingFactor) + measuredRange[1] * smoothingFactor,
        ]
      : [measuredRange[0], measuredRange[1]];
    const updatedTrack: DistanceTrack = {
      id: trackId,
      label: detection.label,
      bbox: detection.bbox,
      distanceEstimateM: smoothedDistance,
      distanceRangeM: smoothedRange,
      lastSeenAt: nowMs,
    };
    matchedTrackIds.add(trackId);
    nextTracks.push(updatedTrack);
    trackedDetections[index] = {
      ...detection,
      distance_estimate_m: smoothedDistance,
      distance_range_m: smoothedRange,
      track_id: trackId,
    };
  });

  nextTracks.push(...activeTracks.filter((track) => !matchedTrackIds.has(track.id)));
  return { detections: trackedDetections, tracks: nextTracks, nextTrackId };
}
