"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export type RealGpsReading = {
  latitude: number;
  longitude: number;
  accuracy: number;
  altitude: number | null;
  altitudeAccuracy: number | null;
  heading: number | null;
  speed: number | null;
  timestamp: number;
};

export type GpsStatus = "idle" | "requesting" | "tracking" | "permission_denied" | "unavailable" | "timeout" | "stale" | "error" | "stopped";

export function useRealGPS() {
  const [supported, setSupported] = useState(false);
  const [status, setStatus] = useState<GpsStatus>("idle");
  const [reading, setReading] = useState<RealGpsReading | null>(null);
  const [error, setError] = useState<string | null>(null);
  const watchId = useRef<number | null>(null);
  const staleTimer = useRef<number | null>(null);

  useEffect(() => {
    setSupported(typeof navigator !== "undefined" && Boolean(navigator.geolocation));
  }, []);

  const clearStaleTimer = useCallback(() => {
    if (staleTimer.current !== null) {
      window.clearTimeout(staleTimer.current);
      staleTimer.current = null;
    }
  }, []);

  const stop = useCallback(() => {
    if (watchId.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchId.current);
    }
    watchId.current = null;
    clearStaleTimer();
    setStatus("stopped");
  }, [clearStaleTimer]);

  const handleError = useCallback((positionError: GeolocationPositionError) => {
    clearStaleTimer();
    if (positionError.code === positionError.PERMISSION_DENIED) {
      setStatus("permission_denied");
      setError("Location permission was denied. Allow location access in browser/device settings and retry.");
    } else if (positionError.code === positionError.TIMEOUT) {
      setStatus("timeout");
      setError("The GPS request timed out. Move outdoors or enable device location, then retry.");
    } else {
      setStatus("unavailable");
      setError("The current location is unavailable. Check device location services and signal.");
    }
  }, [clearStaleTimer]);

  const getCurrent = useCallback((onSuccess?: (next: RealGpsReading) => void) => {
    if (!(typeof navigator !== "undefined" && navigator.geolocation)) {
      setStatus("unavailable");
      setError("This browser or device does not provide the Geolocation API.");
      return;
    }
    setStatus("requesting");
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const next: RealGpsReading = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          altitude: position.coords.altitude,
          altitudeAccuracy: position.coords.altitudeAccuracy,
          heading: position.coords.heading,
          speed: position.coords.speed,
          timestamp: position.timestamp,
        };
        setReading(next);
        setStatus("tracking");
        setError(null);
        onSuccess?.(next);
      },
      handleError,
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 1000 },
    );
  }, [handleError]);

  const start = useCallback(() => {
    if (!(typeof navigator !== "undefined" && navigator.geolocation)) {
      setStatus("unavailable");
      setError("This browser or device does not provide the Geolocation API.");
      return;
    }

    if (watchId.current !== null) return;

    setStatus("requesting");
    setError(null);

    watchId.current = navigator.geolocation.watchPosition(
      (position) => {
        const next: RealGpsReading = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          altitude: position.coords.altitude,
          altitudeAccuracy: position.coords.altitudeAccuracy,
          heading: position.coords.heading,
          speed: position.coords.speed,
          timestamp: position.timestamp,
        };
        setReading(next);
        setStatus("tracking");
        setError(null);

        clearStaleTimer();
        staleTimer.current = window.setTimeout(() => {
          setStatus("stale");
          setError("No fresh GPS reading has arrived. Waiting for a live position.");
        }, 60000);
      },
      handleError,
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 1000 },
    );
  }, [clearStaleTimer, handleError]);

  useEffect(() => () => {
    if (watchId.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchId.current);
    }
    watchId.current = null;
    clearStaleTimer();
  }, [clearStaleTimer]);

  const stale = useMemo(() => {
    if (!reading) return true;
    return status === "stale" || Date.now() - reading.timestamp > 60000;
  }, [reading, status]);

  return { supported, status, reading, error, stale, getCurrent, start, stop };
}
