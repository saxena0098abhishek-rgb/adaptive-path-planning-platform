import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import AIDetectionPage from "@/app/ai-detection/page";
import { createHazardReport, detectCameraFrame, uploadDetection } from "@/lib/api";

vi.mock("@/lib/api", () => ({ uploadDetection: vi.fn(), detectCameraFrame: vi.fn(), createHazardReport: vi.fn() }));

describe("Road image inspection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(HTMLMediaElement.prototype, "play", { configurable: true, value: vi.fn().mockResolvedValue(undefined) });
  });

  it("reports unavailable inference and does not imply an empty image is safe", async () => {
    vi.mocked(uploadDetection).mockResolvedValue({
      id: 1,
      model_name: "learned-inference-unavailable",
      model_configured: false,
      detections: [],
      processing_ms: 0.02,
      image_url: null,
      created_at: "2026-12-17T00:00:00Z",
      message: "Learned road-damage inference is not configured. No detections were emitted.",
    });
    render(<AIDetectionPage />);

    const file = new File(["image"], "road.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText(/road image/i), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: "Inspect image" }));

    expect(await screen.findByText("YOLO model unavailable")).toBeInTheDocument();
    expect(screen.getByText(/does not mean that the road is clear/i)).toBeInTheDocument();
    expect(screen.getByText("0.02 ms")).toBeInTheDocument();
    expect(uploadDetection).toHaveBeenCalledWith(file);
  });

  it("starts and stops the browser camera stream", async () => {
    const stopTrack = vi.fn();
    const track = Object.assign(new EventTarget(), { stop: stopTrack });
    const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [track] });
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
    render(<AIDetectionPage />);

    fireEvent.click(screen.getByRole("button", { name: "Start Camera" }));
    await waitFor(() => expect(getUserMedia).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Stop Camera" }));
    await waitFor(() => expect(stopTrack).toHaveBeenCalled());
    expect(createHazardReport).not.toHaveBeenCalled();
    expect(detectCameraFrame).not.toHaveBeenCalled();
  });

  it("sends captured camera frames and renders backend detection labels", async () => {
    const stopTrack = vi.fn();
    const track = Object.assign(new EventTarget(), { stop: stopTrack });
    const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [track] });
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
    Object.defineProperty(HTMLVideoElement.prototype, "srcObject", { configurable: true, set: vi.fn() });
    Object.defineProperties(HTMLVideoElement.prototype, {
      readyState: { configurable: true, get: () => HTMLMediaElement.HAVE_CURRENT_DATA },
      videoWidth: { configurable: true, get: () => 640 },
      videoHeight: { configurable: true, get: () => 480 },
    });
    Object.defineProperties(HTMLCanvasElement.prototype, {
      clientWidth: { configurable: true, get: () => 640 },
      clientHeight: { configurable: true, get: () => 480 },
    });
    const canvasContext = {
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      fillRect: vi.fn(),
      fillText: vi.fn(),
      measureText: vi.fn(() => ({ width: 70 })),
      strokeRect: vi.fn(),
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(canvasContext as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => {
      callback(new Blob(["camera-frame"], { type: "image/jpeg" }));
    });
    vi.mocked(detectCameraFrame).mockResolvedValue({
      model_name: "yolov8n.pt",
      model_configured: true,
      detections: [{ label: "person", confidence: 0.73, bbox: [10, 12, 45, 60], object_group: "pedestrian", hazard_review: true, review_note: "Human review required.", distance_estimate_m: 3.88, distance_range_m: [2.7, 5.3], distance_method: "bbox_height_class_prior_nominal_fov" }],
      processing_ms: 12.5,
      width: 640,
      height: 480,
      message: "Detection completed by the configured learned model.",
    });
    render(<AIDetectionPage />);

    fireEvent.click(screen.getByRole("button", { name: "Start Camera" }));

    await waitFor(() => expect(detectCameraFrame).toHaveBeenCalledWith(expect.any(Blob)));
    expect(await screen.findByText("person · 73.0% confidence · ~2.7–5.3 m")).toBeInTheDocument();
    expect(canvasContext.strokeRect).toHaveBeenCalledWith(10, 12, 35, 48);
    fireEvent.click(screen.getByRole("button", { name: "Stop Camera" }));
  });

  it("explains when camera permission is denied", async () => {
    const denied = new DOMException("Permission denied", "NotAllowedError");
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn().mockRejectedValue(denied) } });
    render(<AIDetectionPage />);

    fireEvent.click(screen.getByRole("button", { name: "Start Camera" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/permission was denied/i);
  });

  it("explains when no camera device is available", async () => {
    const unavailable = new DOMException("No camera", "NotFoundError");
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn().mockRejectedValue(unavailable) } });
    render(<AIDetectionPage />);

    fireEvent.click(screen.getByRole("button", { name: "Start Camera" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/no camera was found/i);
  });

  it("reports when an active camera stream disconnects", async () => {
    const track = Object.assign(new EventTarget(), { stop: vi.fn() });
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [track] }) } });
    render(<AIDetectionPage />);

    fireEvent.click(screen.getByRole("button", { name: "Start Camera" }));
    expect(await screen.findByText("Camera on")).toBeInTheDocument();
    act(() => track.dispatchEvent(new Event("ended")));

    expect(await screen.findByRole("alert")).toHaveTextContent(/camera stream disconnected/i);
    expect(track.stop).toHaveBeenCalled();
  });
});
