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
    if (watchId.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
    clearStaleTimer();
    setStatus("stopped");
  }, [clearStaleTimer]);

  const start = useCallback(() => {
    if (!(typeof navigator !== "undefined" && navigator.geolocation)) {
      setStatus("unavailable");
      setError("This browser or device does not provide the Geolocation API.");
      return;
    }

    stop();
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
          setError("No new GPS reading has arrived for 30 seconds.");
        }, 30000);
      },
      (positionError) => {
        clearStaleTimer();
        if (positionError.code === positionError.PERMISSION_DENIED) {
          setStatus("permission_denied");
          setError("Location permission was denied. Allow location access in browser/device settings and retry.");
        } else if (positionError.code === positionError.TIMEOUT) {
          setStatus("timeout");
          setError("The device could not obtain a GPS reading before timeout.");
        } else {
          setStatus("unavailable");
          setError("The current location is unavailable. Check device location services and signal.");
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  }, [clearStaleTimer, stop]);

  useEffect(() => () => {
    if (watchId.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchId.current);
    clearStaleTimer();
  }, [clearStaleTimer]);

  const stale = useMemo(() => {
    if (!reading) return true;
    return Date.now() - reading.timestamp > 30000;
  }, [reading, status]);

  return { supported, status, reading, error, stale, start, stop };
}
