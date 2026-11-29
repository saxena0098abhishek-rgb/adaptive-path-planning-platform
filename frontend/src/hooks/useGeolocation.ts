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
    if (typeof navigator === "undefined" || !navigator.permissions) return;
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
    return () => {
      mounted = false;
    };
  }, []);

  const request = useCallback(() => {
    if (!(typeof navigator !== "undefined" && "geolocation" in navigator)) {
      setState((s) => ({ ...s, error: "Geolocation is not supported on this device." }));
      return;
    }

    setState((s) => ({ ...s, loading: true, error: null }));
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setState((s) => ({ ...s, loading: false, coords: position.coords }));
      },
      (err) => {
        setState((s) => ({ ...s, loading: false, error: err.message }));
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 2000 },
    );
  }, []);

  const summary = useMemo(() => {
    if (state.coords?.accuracy) return `Accuracy: ±${Math.round(state.coords.accuracy)} m`;
    return "Accuracy unavailable";
  }, [state.coords?.accuracy]);

  return { ...state, request, summary };
}
