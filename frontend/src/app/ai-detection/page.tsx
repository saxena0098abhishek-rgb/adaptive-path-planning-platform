"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { createHazardReport, detectCameraFrame, uploadDetection } from "@/lib/api";
import { updateDetectionTracks, type DistanceTrack } from "@/lib/detection-tracking";
import type { DetectionFrameResponse, DetectionItem, DetectionResponse } from "@/types";

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function getReviewCategory(detection: DetectionItem) {
  if (detection.label === "pothole") return "pothole";
  if (detection.label === "construction_zone") return "road_construction";
  if (detection.label === "crack") return "road_crack";
  if (detection.label === "waterlogged_road") return "waterlogging";
  if (detection.label === "broken_edges") return "broken_road";
  if (detection.label === "open_manholes") return "open_manhole";
  if (detection.object_group === "animal") return "cattle_or_animals";
  if (detection.object_group === "pedestrian") return "pedestrian_crossing";
  return "debris";
}

function formatDistanceRange(detection: DetectionItem) {
  const range = detection.distance_range_m;
  if (!range || range.length !== 2 || !range.every(Number.isFinite)) return "distance unavailable";
  return `~${range[0].toFixed(1)}–${range[1].toFixed(1)} m`;
}

export default function AIDetectionPage() {
  const [file, setFile] = useState<File | null>(null);
  const [imageResult, setImageResult] = useState<DetectionResponse | null>(null);
  const [cameraResult, setCameraResult] = useState<DetectionFrameResponse | null>(null);
  const [error, setError] = useState("");
  const [loadingImage, setLoadingImage] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState("");
  const [fps, setFps] = useState(0);
  const [reportMessage, setReportMessage] = useState("");
  const [reportingKey, setReportingKey] = useState("");
  const [objectCounts, setObjectCounts] = useState<Record<string, number>>({});
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const imagePreviewRef = useRef<HTMLImageElement>(null);
  const imageOverlayRef = useRef<HTMLCanvasElement>(null);
  const latestFrameRef = useRef<Blob | null>(null);
  const processingFrameRef = useRef(false);
  const distanceTracksRef = useRef<DistanceTrack[]>([]);
  const nextTrackIdRef = useRef(1);

  const liveDetections = cameraResult?.detections ?? [];
  const reviewCount = liveDetections.filter((item) => item.hazard_review).length;
  const cameraStatus = stream ? "Camera on" : startingCamera ? "Requesting permission" : "Camera off";
  const inferenceFailed = cameraResult?.message.startsWith("Inference failed safely") ?? false;
  const detectionStatus = inferenceFailed ? "Inference error" : cameraResult?.model_configured ? "YOLO inference active" : cameraResult ? "Model unavailable" : stream ? "Waiting for frame" : "Stopped";

  const detectImage = async () => {
    if (!file) return;
    setLoadingImage(true);
    setError("");
    try {
      setImageResult(await uploadDetection(file));
    } catch (requestError) {
      setError(getErrorMessage(requestError, "Image detection failed."));
    } finally {
      setLoadingImage(false);
    }
  };

  const startCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera access is not available in this browser. Use HTTPS or localhost and allow camera permission.");
      return;
    }
    setStartingCamera(true);
    setCameraError("");
    setReportMessage("");
    try {
      const cameraStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 640 }, height: { ideal: 480 } },
      });
      setCameraResult(null);
      setObjectCounts({});
      setFps(0);
      latestFrameRef.current = null;
      distanceTracksRef.current = [];
      nextTrackIdRef.current = 1;
      setStream(cameraStream);
    } catch (cameraRequestError) {
      const name = typeof cameraRequestError === "object" && cameraRequestError !== null && "name" in cameraRequestError
        ? String(cameraRequestError.name)
        : "";
      setCameraError(name === "NotAllowedError"
        ? "Camera permission was denied. Allow camera access in the browser settings, then try again."
        : name === "NotFoundError"
          ? "No camera was found on this device."
          : name === "NotReadableError"
            ? "The camera is unavailable or already in use by another application."
          : `Unable to start the camera: ${getErrorMessage(cameraRequestError, "unknown camera error")}`);
    } finally {
      setStartingCamera(false);
    }
  };

  const stopCamera = () => {
    stream?.getTracks().forEach((track) => track.stop());
    setStream(null);
    setCameraResult(null);
    setFps(0);
    setObjectCounts({});
    latestFrameRef.current = null;
    distanceTracksRef.current = [];
    nextTrackIdRef.current = 1;
    setCameraError("");
  };

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      if (stream) {
        try {
          const playback = videoRef.current.play();
          if (playback) void playback.catch(() => undefined);
        } catch {
          // The stream can still become playable once browser metadata arrives.
        }
      }
    }
  }, [stream]);

  useEffect(() => () => stream?.getTracks().forEach((track) => track.stop()), [stream]);

  useEffect(() => {
    if (!stream) return;
    const tracks = stream.getTracks();
    const handleDisconnect = () => {
      tracks.forEach((track) => track.stop());
      setStream(null);
      setCameraResult(null);
      setFps(0);
      setObjectCounts({});
      latestFrameRef.current = null;
      distanceTracksRef.current = [];
      nextTrackIdRef.current = 1;
      setCameraError("The camera stream disconnected. Check the device connection and start the camera again.");
    };
    tracks.forEach((track) => track.addEventListener("ended", handleDisconnect));
    return () => tracks.forEach((track) => track.removeEventListener("ended", handleDisconnect));
  }, [stream]);

  useEffect(() => {
    if (!stream) return;
    let active = true;
    let timer = 0;
    let lastCompletedAt = 0;
    const video = videoRef.current;
    const captureCanvas = document.createElement("canvas");
    let captureContext: CanvasRenderingContext2D | null = null;

    const processFrame = async () => {
      if (!active || processingFrameRef.current) return;
      if (video && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0) {
        captureContext ??= captureCanvas.getContext("2d");
      }
      if (video && captureContext && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0) {
        processingFrameRef.current = true;
        const scale = Math.min(1, 640 / video.videoWidth);
        captureCanvas.width = Math.max(32, Math.round(video.videoWidth * scale));
        captureCanvas.height = Math.max(32, Math.round(video.videoHeight * scale));
        captureContext.drawImage(video, 0, 0, captureCanvas.width, captureCanvas.height);
        const frame = await new Promise<Blob | null>((resolve) => captureCanvas.toBlob(resolve, "image/jpeg", 0.78));
        if (frame && active) {
          latestFrameRef.current = frame;
          try {
            const result = await detectCameraFrame(frame);
            if (!active) return;
            const completedAt = performance.now();
            if (lastCompletedAt) setFps(1000 / (completedAt - lastCompletedAt));
            lastCompletedAt = completedAt;
            const tracked = updateDetectionTracks(
              result.detections,
              distanceTracksRef.current,
              completedAt,
              nextTrackIdRef.current,
            );
            distanceTracksRef.current = tracked.tracks;
            nextTrackIdRef.current = tracked.nextTrackId;
            setCameraResult({ ...result, detections: tracked.detections });
            setObjectCounts(result.detections.reduce<Record<string, number>>((counts, item) => {
              counts[item.label] = (counts[item.label] ?? 0) + 1;
              return counts;
            }, {}));
            setCameraError("");
          } catch (requestError) {
            if (active) {
              setCameraResult(null);
              setObjectCounts({});
              setCameraError(`Live inference connection failed: ${getErrorMessage(requestError, "frame processing failed")}`);
            }
          }
        }
        processingFrameRef.current = false;
      }
      if (active) timer = window.setTimeout(() => void processFrame(), 300);
    };

    void processFrame();
    return () => {
      active = false;
      processingFrameRef.current = false;
      window.clearTimeout(timer);
    };
  }, [stream]);

  useEffect(() => {
    if (!cameraResult) return;
    const canvas = overlayRef.current;
    const video = videoRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context || !video || !video.videoWidth || !video.videoHeight) return;

    const drawDetections = () => {
      const dpr = window.devicePixelRatio || 1;
      const displayWidth = canvas.clientWidth;
      const displayHeight = canvas.clientHeight;
      canvas.width = Math.max(1, Math.round(displayWidth * dpr));
      canvas.height = Math.max(1, Math.round(displayHeight * dpr));
      context.clearRect(0, 0, canvas.width, canvas.height);
      const fitScale = Math.min(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
      const offsetX = (canvas.width - video.videoWidth * fitScale) / 2;
      const offsetY = (canvas.height - video.videoHeight * fitScale) / 2;
      const xScale = fitScale * video.videoWidth / cameraResult.width;
      const yScale = fitScale * video.videoHeight / cameraResult.height;

      cameraResult.detections.forEach((detection) => {
        const [x1, y1, x2, y2] = detection.bbox;
        const x = offsetX + x1 * xScale;
        const y = offsetY + y1 * yScale;
        const width = (x2 - x1) * xScale;
        const height = (y2 - y1) * yScale;
        const color = detection.hazard_review ? "#fbbf24" : "#2dd4bf";
        const label = `${detection.label} ${(detection.confidence * 100).toFixed(0)}% · ${formatDistanceRange(detection)}`;
        context.strokeStyle = color;
        context.lineWidth = Math.max(2, 2 * dpr);
        context.strokeRect(x, y, width, height);
        context.font = `${12 * dpr}px sans-serif`;
        const labelWidth = context.measureText(label).width + 12 * dpr;
        const labelX = Math.max(0, Math.min(x, canvas.width - labelWidth));
        const labelY = Math.max(0, y - 24 * dpr);
        context.fillStyle = color;
        context.fillRect(labelX, labelY, labelWidth, 22 * dpr);
        context.fillStyle = "#07111d";
        context.fillText(label, labelX + 6 * dpr, labelY + 15 * dpr);
      });
    };

    drawDetections();
    window.addEventListener("resize", drawDetections);
    video.addEventListener("loadedmetadata", drawDetections);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(drawDetections);
    observer?.observe(canvas);
    return () => {
      window.removeEventListener("resize", drawDetections);
      video.removeEventListener("loadedmetadata", drawDetections);
      observer?.disconnect();
    };
  }, [cameraResult]);

  useEffect(() => {
    if (!imagePreviewRef.current || !imageOverlayRef.current || !imageResult) return;
    const canvas = imageOverlayRef.current;
    const image = imagePreviewRef.current;
    const context = canvas.getContext("2d");
    if (!context) return;

    const drawDetections = () => {
      const dpr = window.devicePixelRatio || 1;
      const displayWidth = canvas.clientWidth;
      const displayHeight = canvas.clientHeight;
      canvas.width = Math.max(1, Math.round(displayWidth * dpr));
      canvas.height = Math.max(1, Math.round(displayHeight * dpr));
      context.clearRect(0, 0, canvas.width, canvas.height);
      if (!image.naturalWidth || !image.naturalHeight) return;

      const fitScale = Math.min(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
      const offsetX = (canvas.width - image.naturalWidth * fitScale) / 2;
      const offsetY = (canvas.height - image.naturalHeight * fitScale) / 2;
      const sourceWidth = imageResult.width || image.naturalWidth;
      const sourceHeight = imageResult.height || image.naturalHeight;
      const xScale = fitScale * image.naturalWidth / sourceWidth;
      const yScale = fitScale * image.naturalHeight / sourceHeight;

      imageResult.detections.forEach((detection) => {
        const [x1, y1, x2, y2] = detection.bbox;
        const x = offsetX + x1 * xScale;
        const y = offsetY + y1 * yScale;
        const width = (x2 - x1) * xScale;
        const height = (y2 - y1) * yScale;
        const color = detection.hazard_review ? "#fbbf24" : "#2dd4cf";
        const label = `${detection.label} ${(detection.confidence * 100).toFixed(0)}% · ${formatDistanceRange(detection)}`;
        context.strokeStyle = color;
        context.lineWidth = Math.max(2, 2 * dpr);
        context.strokeRect(x, y, width, height);
        context.font = `${12 * dpr}px sans-serif`;
        const labelWidth = context.measureText(label).width + 12 * dpr;
        const labelX = Math.max(0, Math.min(x, canvas.width - labelWidth));
        const labelY = Math.max(0, y - 24 * dpr);
        context.fillStyle = color;
        context.fillRect(labelX, labelY, labelWidth, 22 * dpr);
        context.fillStyle = "#07111d";
        context.fillText(label, labelX + 6 * dpr, labelY + 15 * dpr);
      });
    };

    drawDetections();
    window.addEventListener("resize", drawDetections);
    image.addEventListener("load", drawDetections);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(drawDetections);
    observer?.observe(canvas);
    return () => {
      window.removeEventListener("resize", drawDetections);
      image.removeEventListener("load", drawDetections);
      observer?.disconnect();
    };
  }, [imageResult, previewUrl]);

  const submitReviewedObject = async (detection: DetectionItem, index: number) => {
    const key = `${detection.label}-${index}`;
    setReportingKey(key);
    setReportMessage("");
    try {
      if (!navigator.geolocation) throw new Error("This browser does not provide a current location.");
      const position = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 });
      });
      const formData = new FormData();
      formData.append("category", getReviewCategory(detection));
      formData.append("severity", "2");
      formData.append("latitude", String(position.coords.latitude));
      formData.append("longitude", String(position.coords.longitude));
      formData.append("source", "camera_detection");
      formData.append("description", `Camera-assisted report for human review: ${detection.label}, model confidence ${(detection.confidence * 100).toFixed(1)}%. This is not a confirmed hazard. Please verify the location and context.`);
      if (latestFrameRef.current) formData.append("photo", latestFrameRef.current, "reviewed-camera-frame.jpg");
      const hazard = await createHazardReport(formData);
      setReportMessage(`Submitted map report #${hazard.id} for verification. It does not control a vehicle or automatically change the active route.`);
    } catch (requestError) {
      setReportMessage(getErrorMessage(requestError, "Could not submit the reviewed object."));
    } finally {
      setReportingKey("");
    }
  };

  const summaryCounts = useMemo(() => Object.entries(objectCounts).sort(([a], [b]) => a.localeCompare(b)), [objectCounts]);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    if (typeof URL.createObjectURL !== "function") return;
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => {
      if (typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(url);
    };
  }, [file]);

  return (
    <section className="space-y-4">
      <h1 className="font-display text-2xl">Road Image Inspection</h1>
      <p className="max-w-3xl text-sm text-slate-300">
        Run the configured YOLO model on a live camera feed or inspect a still image. Model detections are visual cues, not proof that an object is dangerous or that an unmarked road is clear.
      </p>

      <div className="panel space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg">Live camera detection</h2>
            <p className="text-xs text-slate-400">Frames are sent one at a time to the backend model; distance is a rough class-size/FOV estimate, not a safety measurement.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={Boolean(stream) || startingCamera} onClick={startCamera} className="touch-btn rounded-xl bg-accent-500 px-4 py-2 font-semibold text-slate-950 disabled:opacity-40">
              {startingCamera ? "Requesting camera…" : "Start Camera"}
            </button>
            <button type="button" disabled={!stream} onClick={stopCamera} className="touch-btn rounded-xl border border-white/15 bg-surface-700 px-4 py-2 font-semibold disabled:opacity-40">
              Stop Camera
            </button>
          </div>
        </div>

        <div className="relative aspect-video overflow-hidden rounded-xl border border-white/10 bg-black">
          <video ref={videoRef} muted playsInline aria-label="Live camera feed" className="absolute inset-0 h-full w-full object-contain" />
          <canvas ref={overlayRef} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />
          {!stream ? <div className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-slate-400">Start the camera to view live detections.</div> : null}
        </div>

        {cameraError ? <p role="alert" className="text-sm text-red-300">{cameraError}</p> : null}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-white/10 bg-surface-700 p-3"><p className="text-xs text-slate-400">Camera status</p><p className="mt-1 font-semibold">{cameraStatus}</p></div>
          <div className="rounded-xl border border-white/10 bg-surface-700 p-3"><p className="text-xs text-slate-400">Detection status</p><p className="mt-1 font-semibold">{detectionStatus}</p></div>
          <div className="rounded-xl border border-white/10 bg-surface-700 p-3"><p className="text-xs text-slate-400">Objects in latest frame</p><p className="mt-1 font-semibold">{liveDetections.length}</p></div>
          <div className="rounded-xl border border-white/10 bg-surface-700 p-3"><p className="text-xs text-slate-400">Processing / inference</p><p className="mt-1 font-semibold">{fps.toFixed(1)} FPS · {cameraResult ? `${cameraResult.processing_ms.toFixed(1)} ms` : "—"}</p></div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-white/10 bg-surface-700 p-3">
            <p className="text-xs text-slate-400">Individual object counts · latest frame</p>
            {summaryCounts.length ? <ul className="mt-2 flex flex-wrap gap-2">{summaryCounts.map(([label, count]) => <li key={label} className="rounded-full border border-white/10 px-3 py-1 text-xs">{label}: {count}</li>)}</ul> : <p className="mt-2 text-sm text-slate-400">No objects reported in the latest processed frame.</p>}
          </div>
          <div className={`rounded-xl border p-3 ${reviewCount ? "border-amber-300/30 bg-amber-300/10" : "border-white/10 bg-surface-700"}`}>
            <p className="text-xs text-slate-400">Human-review alerts</p>
            <p className="mt-1 font-semibold">{reviewCount} possible review candidate{reviewCount === 1 ? "" : "s"}</p>
            <p className="mt-1 text-xs text-slate-300">Visual class and confidence do not establish danger. Confirm context and location before reporting.</p>
          </div>
        </div>

        {cameraResult ? <p className="text-xs text-slate-400">{cameraResult.message} · model: {cameraResult.model_name}</p> : null}
        {liveDetections.some((item) => item.hazard_review) ? (
          <ul className="space-y-2" aria-label="Objects requiring human review">
            {liveDetections.map((detection, index) => detection.hazard_review ? (
              <li key={`${detection.label}-${index}`} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300/20 bg-amber-300/5 p-3 text-sm">
                <div><p className="font-semibold text-amber-100">{detection.label} · {(detection.confidence * 100).toFixed(1)}% confidence · {formatDistanceRange(detection)}</p><p className="text-xs text-slate-300">{detection.review_note ?? "Review the object and scene; this is not a confirmed hazard."} {detection.distance_method ? "Distance is approximate and temporally smoothed when the object remains tracked." : "No reliable distance estimate is available for this class or frame."}</p></div>
                <button type="button" disabled={Boolean(reportingKey)} onClick={() => void submitReviewedObject(detection, index)} className="touch-btn rounded-xl border border-amber-200/30 px-3 py-2 text-xs font-semibold text-amber-100 disabled:opacity-40">
                  {reportingKey === `${detection.label}-${index}` ? "Submitting…" : "Report for map review"}
                </button>
              </li>
            ) : null)}</ul>
        ) : null}
        {reportMessage ? <p role="status" className="text-sm text-slate-200">{reportMessage}</p> : null}
      </div>

      <div className="panel space-y-3 p-4">
        <h2 className="font-display text-lg">Inspect a still image</h2>
        <input aria-label="Upload or capture road image" type="file" accept="image/*" capture="environment" className="touch-btn w-full rounded-xl border border-white/10 bg-surface-700 p-3" onChange={(event) => setFile(event.target.files?.[0] || null)} />
        <button disabled={!file || loadingImage} onClick={detectImage} className="touch-btn rounded-xl bg-accent-500 px-4 py-3 font-semibold text-slate-950 disabled:opacity-40">
          {loadingImage ? "Inspecting image…" : "Inspect image"}
        </button>
      </div>

      {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : null}

      {imageResult ? (
        <div className="panel space-y-3 p-4" role="status">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg">Inspection result</h2>
            <span className="rounded-full border border-amber-300/30 bg-amber-300/10 px-3 py-1 text-xs text-amber-200">{imageResult.model_configured ? "YOLO runtime ready" : "YOLO model unavailable"}</span>
          </div>
          <p className="text-sm text-slate-300">{imageResult.message}</p>
          {previewUrl ? (
            <div className="relative aspect-video overflow-hidden rounded-xl border border-white/10 bg-black">
              <img ref={imagePreviewRef} src={previewUrl} alt="Uploaded road inspection" className="absolute inset-0 h-full w-full object-contain" />
              <canvas ref={imageOverlayRef} aria-label="Uploaded image hazard bounding boxes" className="pointer-events-none absolute inset-0 h-full w-full" />
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-white/10 bg-surface-700 p-3"><p className="text-xs text-slate-400">Reported detections</p><p className="mt-1 text-lg font-semibold">{imageResult.detections.length}</p></div>
            <div className="rounded-xl border border-white/10 bg-surface-700 p-3"><p className="text-xs text-slate-400">Processing time</p><p className="mt-1 text-lg font-semibold">{imageResult.processing_ms.toFixed(2)} ms</p></div>
            <div className="rounded-xl border border-white/10 bg-surface-700 p-3"><p className="text-xs text-slate-400">Model identifier</p><p className="mt-1 break-all text-sm font-medium">{imageResult.model_name}</p></div>
          </div>
          {imageResult.detections.length ? <ul className="space-y-2">{imageResult.detections.map((detection, index) => <li key={`${detection.label}-${index}`} className="rounded-xl border border-white/10 bg-surface-700 p-3 text-sm"><span className="font-semibold">{detection.label}</span><span className="ml-2 text-slate-300">{(detection.confidence * 100).toFixed(1)}% confidence</span><span className="ml-2 text-xs text-slate-300">Estimated distance: {formatDistanceRange(detection)}</span><span className="ml-2 text-xs text-slate-400">Box: {detection.bbox.join(", ")}</span></li>)}</ul> : <p className="rounded-xl border border-amber-300/20 bg-amber-300/5 p-3 text-sm text-amber-100">No detections were reported. This does not mean that the road is clear.</p>}
        </div>
      ) : null}
    </section>
  );
}