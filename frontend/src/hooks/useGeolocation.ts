"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type GeoState = {
  supported: boolean;
  permission: PermissionState | "unknown";
  loading: boolean;
  error: string | null;
  coords: GeolocationCoordinates | null;
};

export function useGeolocation() {
  const [state, setState] = useState<GeoState>({
    supported: typeof navigator !== "undefined" && "geolocation" in navigator,
    permission: "unknown",
    loading: false,
    error: null,
    coords: null,
  });

  useEffect(() => {
    let mounted = true;
    if (typeof navigator === "undefined") return;

    if (navigator.permissions) {
      navigator.permissions
        .query({ name: "geolocation" })
        .then((result) => {
          if (!mounted) return;
          setState((s) => ({ ...s, permission: result.state }));
          result.onchange = () => {
            setState((s) => ({ ...s, permission: result.state }));
          };
        })
        .catch(() => undefined);
    }

    return () => { mounted = false; };
  }, []);

  const request = useCallback((onSuccess?: (coords: GeolocationCoordinates) => void) => {
    if (!(typeof navigator !== "undefined" && "geolocation" in navigator)) {
      setState((s) => ({ ...s, loading: false, permission: "unknown", error: "Geolocation is not supported on this device or browser." }));
      return;
    }

    setState((s) => ({ ...s, loading: true, error: null }));
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setState((s) => ({ ...s, loading: false, permission: "granted", coords: position.coords, error: null }));
        onSuccess?.(position.coords);
      },
      (error) => {
        let message = "The current location could not be obtained.";
        if (error.code === error.PERMISSION_DENIED) message = "Location permission was denied. Allow location access in browser or device settings and retry.";
        else if (error.code === error.TIMEOUT) message = "The GPS request timed out. Move outdoors or enable location services, then retry.";
        else if (error.code === error.POSITION_UNAVAILABLE) message = "Your device could not determine its location. Check GPS/location services and signal.";
        setState((s) => ({ ...s, loading: false, permission: error.code === error.PERMISSION_DENIED ? "denied" : s.permission, error: message }));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 2000 },
    );
  }, []);

  const summary = useMemo(() => {
    if (state.coords?.accuracy) return `Accuracy: ±${Math.round(state.coords.accuracy)} m`;
    return "Accuracy unavailable";
  }, [state.coords?.accuracy]);

  return { ...state, request, summary };
}
