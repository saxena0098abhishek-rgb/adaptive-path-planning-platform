"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { MapViewDynamic } from "@/components/maps/MapViewDynamic";
import type { MapObstacle } from "@/components/maps/MapView";
import { useGeolocation } from "@/hooks/useGeolocation";
import { getHazards, planRoute, searchLocations } from "@/lib/api";
import type { LocationSearchResult } from "@/lib/api";
import { formatDistance, formatDuration } from "@/lib/utils";
import { supabaseClient, supabaseConfigured } from "@/lib/supabase";
import { useRealGPS } from "@/hooks/useRealGPS";
import type { Hazard, RouteAlternative } from "@/types";
import { analyzeRouteHazards, chooseSaferAlternative, countConfirmedHazardsOnRoute, isValidHazard } from "@/lib/route-hazards";

const HISTORY_KEY = "adaptive-path-route-history-v1";
const GPS_QUEUE_KEY = "adaptive-path-gps-retry-v1";

function haversine(a: [number, number], b: [number, number]) {
  const rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad;
  const dLon = (b[1] - a[1]) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

function distanceToRoute(point: [number, number], route: [number, number][]) {
  if (!route.length) return Infinity;
  return Math.min(...route.map((candidate) => haversine(point, candidate)));
}

export default function MapPage() {
  const [hazards, setHazards] = useState<Hazard[]>([]);
  const [invalidHazardCount, setInvalidHazardCount] = useState(0);
  const [originQuery, setOriginQuery] = useState("");
  const [destinationQuery, setDestinationQuery] = useState("");
  const [origin, setOrigin] = useState<LocationSearchResult | null>(null);
  const [destination, setDestination] = useState<LocationSearchResult | null>(null);
  const [originResults, setOriginResults] = useState<LocationSearchResult[]>([]);
  const [destinationResults, setDestinationResults] = useState<LocationSearchResult[]>([]);
  const [routes, setRoutes] = useState<RouteAlternative[]>([]);
  const [selected, setSelected] = useState<RouteAlternative | null>(null);
  const [error, setError] = useState("");
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [loadingSearch, setLoadingSearch] = useState(false);
  const [obstacles, setObstacles] = useState<MapObstacle[]>([]);
  const [obstacleMode, setObstacleMode] = useState(false);
  const [rerouteRoute, setRerouteRoute] = useState<[number, number][]>([]);
  const [rerouteEvents, setRerouteEvents] = useState<string[]>([]);
  const [routeChangeNotice, setRouteChangeNotice] = useState("");
  const [isHazardReplanning, setIsHazardReplanning] = useState(false);
  const [vehiclePosition, setVehiclePosition] = useState<[number, number] | null>(null);
  const [travelledRoute, setTravelledRoute] = useState<[number, number][]>([]);
  const [progress, setProgress] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [simulationSpeed, setSimulationSpeed] = useState(1);
  const [deviation, setDeviation] = useState<{ distance: number; status: "On Path" | "Off Path" }>({ distance: 0, status: "On Path" });
  const [history, setHistory] = useState<Record<string, unknown>[]>([]);
  const [trackingMode, setTrackingMode] = useState<"real" | "demo">("demo");
  const [activeTripId, setActiveTripId] = useState<string | null>(null);
  const [viewerTripId, setViewerTripId] = useState("");
  const [viewerUserId, setViewerUserId] = useState("");
  const [sharingStatus, setSharingStatus] = useState("Location sharing is stopped.");
  const [viewingTripId, setViewingTripId] = useState<string | null>(null);
  const [remoteLastUpdate, setRemoteLastUpdate] = useState<string | null>(null);
  const gps = useRealGPS();
  const geo = useGeolocation();
  const position = useMemo(() => geo.coords ? { lat: geo.coords.latitude, lon: geo.coords.longitude } : null, [geo.coords]);
  const intervalRef = useRef<number | null>(null);
  const consecutiveOffRouteRef = useRef(0);
  const hasReroutedRef = useRef(false);
  const hazardReplanKeyRef = useRef("");
  const hazardReplanInProgressRef = useRef(false);
  const startTripInProgressRef = useRef(false);
  const pendingGpsRef = useRef<Record<string, unknown>[]>([]);

  const persistGpsQueue = useCallback((rows: Record<string, unknown>[]) => {
    pendingGpsRef.current = rows;
    try {
      localStorage.setItem(GPS_QUEUE_KEY, JSON.stringify(rows));
    } catch {
      // Keep the in-memory queue even if storage is unavailable.
    }
  }, []);

  const queueGpsRow = useCallback((row: Record<string, unknown>) => {
    persistGpsQueue([...pendingGpsRef.current, row].slice(-100));
  }, [persistGpsQueue]);

  // Restore persisted state once on mount; queue persistence helpers are stable callbacks.
  useEffect(() => {
    let active = true;
    const refreshHazards = () => {
      void getHazards({ limit: 500 }).then((items) => {
        if (!active) return;
        if (!Array.isArray(items)) {
          setHazards([]);
          setInvalidHazardCount(1);
          return;
        }
        const validItems = items.filter(isValidHazard);
        setInvalidHazardCount(items.length - validItems.length);
        setHazards(validItems.filter((hazard) => !hazard.duplicate_of_id && ["pending_verification", "verified"].includes(hazard.status)));
      }).catch((e) => {
        if (active) setError(e instanceof Error ? e.message : "Could not refresh road hazards.");
      });
    };
    refreshHazards();
    const interval = window.setInterval(refreshHazards, 30000);
    window.addEventListener("focus", refreshHazards);
    window.addEventListener("online", refreshHazards);
    try {
      const stored = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]") as Record<string, unknown>[];
      setHistory(stored);
    } catch {
      setHistory([]);
    }
    try {
      const queued = JSON.parse(localStorage.getItem(GPS_QUEUE_KEY) || "[]") as Record<string, unknown>[];
      if (Array.isArray(queued)) persistGpsQueue(queued.slice(-100));
    } catch {
      persistGpsQueue([]);
    }
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshHazards);
      window.removeEventListener("online", refreshHazards);
    };
  }, [persistGpsQueue]);

  const routeHazardAnalysis = useMemo(() => {
    if (trackingMode !== "real" || !gps.reading || gps.stale || !selected) return null;
    return analyzeRouteHazards(
      [gps.reading.latitude, gps.reading.longitude],
      gps.reading.accuracy,
      selected.geometry,
      hazards,
    );
  }, [trackingMode, gps.reading, gps.stale, selected, hazards]);

  const replanForRouteHazards = useCallback(async (affected: Hazard[]) => {
    if (hazardReplanInProgressRef.current) return;
    if (!gps.reading || gps.stale || !destination) {
      setRouteChangeNotice("A route hazard was identified, but a fresh GPS position or destination is unavailable. Replanning was not attempted.");
      return;
    }

    hazardReplanInProgressRef.current = true;
    setIsHazardReplanning(true);
    const currentPoint: [number, number] = [gps.reading.latitude, gps.reading.longitude];
    try {
      const response = await planRoute({ lat: currentPoint[0], lon: currentPoint[1] }, { lat: destination.lat, lon: destination.lon });
      const saferRoute = chooseSaferAlternative(response.alternatives, hazards);
      if (!saferRoute) {
        setRouteChangeNotice("A route hazard affects the current path, but the routing service returned no usable alternative. Continue cautiously on the displayed route.");
        return;
      }

      const verifiedCount = countConfirmedHazardsOnRoute(saferRoute, hazards);
      setRerouteRoute(saferRoute.geometry);
      setRerouteEvents((events) => [...events, `Hazard-aware route recalculated from live GPS at ${currentPoint[0].toFixed(6)}, ${currentPoint[1].toFixed(6)} · ${affected.length} route hazard${affected.length === 1 ? "" : "s"} detected · ${response.provider}`]);
      setRouteChangeNotice(verifiedCount === 0
        ? `Warning: a safer alternative is shown in orange, from your current GPS position. It avoids currently confirmed hazards; unreported or newly changed road conditions may remain.`
        : `Warning: no returned alternative avoids all confirmed hazards. The orange route has the fewest confirmed hazards (${verifiedCount}) among available routes; continue cautiously.`);
      if (supabaseClient && activeTripId) {
        void supabaseClient.from("trip_events").insert({
          trip_id: activeTripId,
          event_type: "hazard_reroute",
          metadata: { latitude: currentPoint[0], longitude: currentPoint[1], hazard_ids: affected.map((hazard) => hazard.id), provider: response.provider, verified_hazards_on_route: verifiedCount },
        });
      }
    } catch (e) {
      setRouteChangeNotice(e instanceof Error
        ? `A route hazard affects the current path, but an alternative route is unavailable: ${e.message}`
        : "A route hazard affects the current path, but an alternative route is unavailable.");
    } finally {
      hazardReplanInProgressRef.current = false;
      setIsHazardReplanning(false);
    }
  }, [gps.reading, gps.stale, destination, hazards, activeTripId]);

  useEffect(() => {
    const affected = routeHazardAnalysis?.affectedHazards ?? [];
    if (!affected.length || !selected || !destination) {
      if (!affected.length) hazardReplanKeyRef.current = "";
      return;
    }

    const route = selected.geometry;
    const key = `${affected.map((hazard) => hazard.id).sort((a, b) => a - b).join(",")}:${destination.lat}:${destination.lon}:${route.length}:${route[0]?.join(",")}:${route[route.length - 1]?.join(",")}`;
    if (hazardReplanKeyRef.current === key) return;
    hazardReplanKeyRef.current = key;
    void replanForRouteHazards(affected);
  }, [routeHazardAnalysis, selected, destination, replanForRouteHazards]);

  useEffect(() => {
    const client = supabaseClient;
    if (!client || typeof navigator === "undefined" || !navigator.onLine || pendingGpsRef.current.length === 0) return;

    let cancelled = false;
    const flushQueue = async () => {
      const queue = [...pendingGpsRef.current];
      if (!queue.length) return;
      const { error } = await client.from("vehicle_locations").insert(queue);
      if (!cancelled && !error) {
        persistGpsQueue([]);
        setSharingStatus((status) => status.startsWith("Location sharing") ? "Queued GPS positions were synchronized." : status);
      }
    };

    void flushQueue();
    const interval = window.setInterval(() => {
      if (navigator.onLine) void flushQueue();
    }, 15000);
    window.addEventListener("online", flushQueue);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener("online", flushQueue);
    };
  }, [activeTripId, persistGpsQueue]);

  useEffect(() => {
    if (!position || origin) return;
    setOrigin({ name: "Current location", display_name: "Current GPS location", lat: position.lat, lon: position.lon });
  }, [position, origin]);

  const search = async (query: string, kind: "origin" | "destination") => {
    if (query.trim().length < 2) {
      if (kind === "origin") setOriginResults([]); else setDestinationResults([]);
      return;
    }
    setLoadingSearch(true);
    try {
      const results = await searchLocations(query);
      if (kind === "origin") setOriginResults(results); else setDestinationResults(results);
      setError(results.length ? "" : "No matching location was found in India. Try a city, town, road or landmark.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Location search failed.");
    } finally {
      setLoadingSearch(false);
    }
  };

  const calculateRoute = async () => {
    if (!origin || !destination) {
      setError("Select a valid starting location and destination from the search suggestions.");
      return;
    }
    setLoadingRoute(true);
    setError("");
    setRerouteRoute([]);
    setRerouteEvents([]);
    setRouteChangeNotice("");
    hazardReplanKeyRef.current = "";
    try {
      const response = await planRoute({ lat: origin.lat, lon: origin.lon }, { lat: destination.lat, lon: destination.lon });
      const safestRoute = chooseSaferAlternative(response.alternatives, hazards);
      if (!safestRoute) throw new Error("No usable drivable route was returned for these locations.");
      setRoutes(response.alternatives);
      setSelected(safestRoute);
      setProgress(0);
      setVehiclePosition([origin.lat, origin.lon]);
      setTravelledRoute([[origin.lat, origin.lon]]);

      const record = {
        id: crypto.randomUUID?.() || String(Date.now()),
        created_at: new Date().toISOString(),
        origin: origin.display_name,
        destination: destination.display_name,
        origin_coordinates: [origin.lat, origin.lon],
        destination_coordinates: [destination.lat, destination.lon],
        distance_m: safestRoute.distance_m,
        duration_s: safestRoute.duration_s,
        provider: response.provider,
        mode: "REAL ROAD ROUTE",
      };
      const next = [record, ...history].slice(0, 20);
      setHistory(next);
      localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    } catch (e) {
      setRoutes([]);
      setSelected(null);
      setError(e instanceof Error ? e.message : "Route calculation failed.");
    } finally {
      setLoadingRoute(false);
    }
  };

  const clearRoute = () => {
    setPlaying(false);
    setRoutes([]);
    setSelected(null);
    setOrigin(null);
    setDestination(null);
    setOriginQuery("");
    setDestinationQuery("");
    setVehiclePosition(null);
    setTravelledRoute([]);
    setRerouteRoute([]);
    setRerouteEvents([]);
    setRouteChangeNotice("");
    hazardReplanKeyRef.current = "";
    setProgress(0);
    setError("");
  };

  useEffect(() => {
    if (trackingMode !== "demo" || !playing || !selected || selected.geometry.length < 2) return;

    intervalRef.current = window.setInterval(() => {
      setProgress((previous) => {
        const next = Math.min(100, previous + 0.35 * simulationSpeed);
        const route = rerouteRoute.length > 1 ? rerouteRoute : selected.geometry;
        const index = Math.min(route.length - 1, Math.max(0, Math.round((next / 100) * (route.length - 1))));
        const point: [number, number] = [route[index][0], route[index][1]];
        setVehiclePosition(point);
        setTravelledRoute((existing) => existing.length && haversine(existing[existing.length - 1], point) < 3 ? existing : [...existing, point]);

        const plannedRoute = selected.geometry;
        const deviationDistance = distanceToRoute(point, plannedRoute);
        const blocked = obstacles.some((obstacle) => haversine(point, [obstacle.lat, obstacle.lon]) < 700);
        setDeviation({ distance: deviationDistance, status: deviationDistance > 250 || blocked ? "Off Path" : "On Path" });

        if ((deviationDistance > 250 || blocked) && rerouteRoute.length === 0) {
          const remaining = plannedRoute.slice(index);
          setRerouteRoute(remaining);
          setRerouteEvents((events) => [...events, `Rerouting at ${point[0].toFixed(5)}, ${point[1].toFixed(5)} · deviation ${Math.round(deviationDistance)} m`]);
        }
        if (next >= 100) setPlaying(false);
        return next;
      });
    }, 200);

    return () => {
      if (intervalRef.current) window.clearInterval(intervalRef.current);
    };
  }, [trackingMode, playing, selected, simulationSpeed, obstacles, rerouteRoute]);

  const resetSimulation = () => {
    setPlaying(false);
    setProgress(0);
    setVehiclePosition(origin ? [origin.lat, origin.lon] : null);
    setTravelledRoute(origin ? [[origin.lat, origin.lon]] : []);
    setRerouteRoute([]);
    setRerouteEvents([]);
    setDeviation({ distance: 0, status: "On Path" });
  };

  const replay = () => {
    resetSimulation();
    window.setTimeout(() => setPlaying(true), 50);
  };

  const exportReport = () => {
    const report = { exported_at: new Date().toISOString(), origin, destination, route: selected, obstacles, reroute_events: rerouteEvents, progress, travel_history: travelledRoute };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "adaptive-path-navigation-report.json";
    link.click();
    URL.revokeObjectURL(url);
  };

  const startRealTrip = async () => {
    if (activeTripId || startTripInProgressRef.current) return;
    startTripInProgressRef.current = true;
    if (!supabaseClient || !supabaseConfigured) {
      startTripInProgressRef.current = false;
      setError("Supabase is not configured. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.");
      return;
    }
    if (!destination) {
      startTripInProgressRef.current = false;
      setError("Select a destination before starting real GPS tracking.");
      return;
    }

    const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
    let ownerId = sessionData.session?.user.id;

    if (!ownerId) {
      if (sessionError) {
        setError(`Could not read the current Supabase session: ${sessionError.message}`);
        startTripInProgressRef.current = false;
        return;
      }

      const { data: anonymousAuthData, error: authError } = await supabaseClient.auth.signInAnonymously();
      if (authError) {
        setError(`Secure trip authentication failed: ${authError.message}. Enable anonymous sign-in in Supabase Authentication settings if this is a public demo device.`);
        startTripInProgressRef.current = false;
        return;
      }

      const signedInUserId = anonymousAuthData.session?.user.id;
      ownerId = signedInUserId;

      if (!ownerId) {
        setError("Supabase anonymous sign-in did not return an authenticated session.");
        startTripInProgressRef.current = false;
        return;
      }
    } else if (sessionError) {
      setError(`Could not verify the current Supabase session: ${sessionError.message}`);
      startTripInProgressRef.current = false;
      return;
    }

    const refreshed = await supabaseClient.auth.refreshSession();
    if (refreshed.error || !refreshed.data.session) {
      setError(`Could not refresh the Supabase session before starting the trip: ${refreshed.error?.message || "no active session returned"}`);
      startTripInProgressRef.current = false;
      return;
    }

    ownerId = refreshed.data.session.user.id;

    const { data: verifiedUserData, error: verifiedUserError } = await supabaseClient.auth.getUser();
    if (verifiedUserError || verifiedUserData.user?.id !== ownerId) {
      setError(`Supabase authentication identity mismatch: ${verifiedUserError?.message || `session=${ownerId}, verified=${verifiedUserData.user?.id || "none"}`}`);
      startTripInProgressRef.current = false;
      return;
    }

    const {
      data: { session: activeSession },
      error: activeSessionError
    } = await supabaseClient.auth.getSession();

    const sessionUserId = activeSession?.user?.id ?? null;
    const verifiedUserId = verifiedUserData?.user?.id ?? null;

    if (
      activeSessionError ||
      !sessionUserId ||
      sessionUserId !== verifiedUserId
    ) {
      setError("Supabase user identity mismatch. Please log in again.");
      startTripInProgressRef.current = false;
      return;
    }

    ownerId = sessionUserId;

    const tripPayload = {
      start_name: origin?.display_name || "Real GPS origin",
      destination_name: destination.display_name,
      start_lat: origin?.lat ?? null,
      start_lon: origin?.lon ?? null,
      destination_lat: destination.lat,
      destination_lon: destination.lon,
      planned_route: selected ? { alternatives: routes, selected } : null,
      status: "active",
      started_at: new Date().toISOString(),
    };

    let tripResult = await supabaseClient
      .from("trips")
      .insert(tripPayload)
      .select("id, owner_id")
      .single();

    if (tripResult.error && (tripResult.error.message.includes("owner_id") || tripResult.error.code === "23502")) {
      tripResult = await supabaseClient
        .from("trips")
        .insert({ owner_id: ownerId, ...tripPayload })
        .select("id, owner_id")
        .single();
    }

    const { data, error: tripError } = tripResult;

    if (tripError) {
      if (tripError.message.includes("row-level security policy") || tripError.code === "42501") {
        setError(`Could not start the secure trip: Supabase rejected trip ownership (RLS). Apply supabase/migrations/202612050011_trip_insert_identity_working.sql in the Supabase SQL editor, then refresh this page. Database error: ${tripError.message}`);
      } else {
        setError(`Could not start the secure trip: ${tripError.message}`);
      }
      startTripInProgressRef.current = false;
      return;
    }

    if (data?.owner_id && data.owner_id !== ownerId) {
      setError(`Could not start the secure trip: Supabase created an owner ID that differs from the authenticated user (${ownerId} != ${data.owner_id}).`);
      startTripInProgressRef.current = false;
      return;
    }

    setActiveTripId(data.id);
    startTripInProgressRef.current = false;
    setSharingStatus(`Location sharing is active. Trip ID: ${data.id}`);
    setError("");
    gps.start();
  };

  const stopRealTrip = async () => {
    gps.stop();
    startTripInProgressRef.current = false;
    // pendingGpsRef.current = [];
    if (supabaseClient && activeTripId) {
      const { error: tripError } = await supabaseClient
        .from("trips")
        .update({ status: "stopped", ended_at: new Date().toISOString() })
        .eq("id", activeTripId);
      if (tripError) setError(`Could not stop the trip: ${tripError.message}`);

      const { error: eventError } = await supabaseClient
        .from("trip_events")
        .insert({ trip_id: activeTripId, event_type: "stop_sharing", metadata: { stopped_at: new Date().toISOString() } });
      if (eventError && !tripError) setError(`The trip stopped but the stop event could not be recorded: ${eventError.message}`);
    }
    setActiveTripId(null);
    setSharingStatus("Location sharing is stopped.");
  };

  const authorizeViewer = async () => {
    if (!supabaseClient || !activeTripId) {
      setError("Start an active trip before authorizing a viewer.");
      return;
    }
    const viewerId = viewerUserId.trim();
    if (!/^\{?[0-9a-fA-F-]{36}\}?$/.test(viewerId)) {
      setError("Enter a valid Supabase user UUID for the authorized viewer.");
      return;
    }
    const { error: viewerError } = await supabaseClient.from("trip_viewers").insert({ trip_id: activeTripId, viewer_user_id: viewerId, can_view_locations: true });
    if (viewerError) setError(viewerError.message); else setSharingStatus("Authorized viewer access added. Sharing remains private.");
  };

  useEffect(() => {
    if (trackingMode !== "real" || !gps.reading) return;

    const reading = gps.reading;
    setVehiclePosition([reading.latitude, reading.longitude]);
    setTravelledRoute((existing) => {
      const nextPoint: [number, number] = [reading.latitude, reading.longitude];
      if (existing.length && haversine(existing[existing.length - 1], nextPoint) < 3) return existing;
      return [...existing, nextPoint];
    });

    if (gps.stale || !supabaseClient || !activeTripId) return;

    const client = supabaseClient;
    const row: Record<string, unknown> = {
      trip_id: activeTripId,
      latitude: reading.latitude,
      longitude: reading.longitude,
      accuracy_m: Number.isFinite(reading.accuracy) ? reading.accuracy : null,
      speed_mps: reading.speed,
      heading_deg: reading.heading,
      gps_timestamp: new Date(reading.timestamp).toISOString(),
    };

    void client.auth.getUser().then(({ data }) => {
      const deviceUserId = data.user?.id;
      if (!deviceUserId) return;
      const insertRow = { ...row, device_user_id: deviceUserId };

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        queueGpsRow(insertRow);
        setError("You are offline. Fresh GPS positions are queued locally and will be retried when connectivity returns.");
        return;
      }

      void client.from("vehicle_locations").insert(insertRow).then(({ error }) => {
        if (error) {
          queueGpsRow(insertRow);
          setError(`GPS update could not be shared: ${error.message}. The position is queued for retry.`);
        }
      });
    });

  }, [gps.reading, gps.stale, trackingMode, activeTripId, queueGpsRow]);

  useEffect(() => {
    if (trackingMode !== "real" || !gps.reading || !selected || !destination || (routeHazardAnalysis?.affectedHazards.length ?? 0) > 0) return;

    const point: [number, number] = [gps.reading.latitude, gps.reading.longitude];
    const plannedRoute = rerouteRoute.length > 1 ? rerouteRoute : selected.geometry;
    const rawDistance = distanceToRoute(point, plannedRoute);
    const accuracyAwareThreshold = Math.max(250, gps.reading.accuracy * 1.5);

    if (rawDistance <= accuracyAwareThreshold) {
      consecutiveOffRouteRef.current = 0;
      hasReroutedRef.current = false;
      setDeviation({ distance: rawDistance, status: "On Path" });
      return;
    }

    consecutiveOffRouteRef.current += 1;
    setDeviation({ distance: rawDistance, status: "Off Path" });

    if (consecutiveOffRouteRef.current < 3 || hasReroutedRef.current) return;

    hasReroutedRef.current = true;
    void planRoute({ lat: point[0], lon: point[1] }, { lat: destination.lat, lon: destination.lon })
      .then((response) => {
        if (!response.alternatives.length) throw new Error("No real reroute was found.");
        const reroute = chooseSaferAlternative(response.alternatives, hazards);
        if (!reroute) throw new Error("No usable real reroute was returned.");
        setRerouteRoute(reroute.geometry);
        setRerouteEvents((events) => [...events, `Real GPS reroute requested at ${point[0].toFixed(6)}, ${point[1].toFixed(6)} · deviation ${Math.round(rawDistance)} m`]);
        setRoutes((existing) => [reroute, ...existing]);
        setSelected(reroute);

        if (supabaseClient && activeTripId) {
          void supabaseClient.from("trip_events").insert({
            trip_id: activeTripId,
            event_type: "reroute",
            metadata: { latitude: point[0], longitude: point[1], deviation_m: rawDistance, provider: response.provider, distance_m: reroute.distance_m, duration_s: reroute.duration_s },
          });
        }
        consecutiveOffRouteRef.current = 0;
        hasReroutedRef.current = false;
      })
      .catch((e) => {
        hasReroutedRef.current = false;
        setError(e instanceof Error ? e.message : "Real rerouting failed.");
      });
  }, [trackingMode, gps.reading, selected, destination, rerouteRoute, activeTripId, hazards, routeHazardAnalysis]);

  useEffect(() => {
    if (!supabaseClient || !viewingTripId) return;

    const client = supabaseClient;
    let channel: ReturnType<typeof client.channel> | null = null;
    let cancelled = false;

    void client
      .from("trips")
      .select("id")
      .eq("id", viewingTripId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setError(`Could not verify authorized trip access: ${error.message}`);
          return;
        }
        if (!data) {
          setError("Trip not found or you are not authorized to view it.");
          setSharingStatus("Location sharing stopped: unauthorized trip.");
          return;
        }

        channel = client
          .channel(`trip-${viewingTripId}`)
          .on("postgres_changes", { event: "INSERT", schema: "public", table: "vehicle_locations", filter: `trip_id=eq.${viewingTripId}` }, (payload) => {
            const row = payload.new as { latitude: number; longitude: number; received_at?: string; gps_timestamp?: string; accuracy_m?: number; speed_mps?: number; heading_deg?: number };
            setVehiclePosition([row.latitude, row.longitude]);
            setTravelledRoute((existing) => {
              const point: [number, number] = [row.latitude, row.longitude];
              if (existing.length && haversine(existing[existing.length - 1], point) < 3) return existing;
              return [...existing, point];
            });
            setRemoteLastUpdate(row.received_at || row.gps_timestamp || new Date().toISOString());
            setSharingStatus("Authorized Realtime location stream connected.");
          })
          .subscribe((status) => {
            if (status === "SUBSCRIBED") setSharingStatus("Authorized Realtime location stream connected.");
            if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") setError("The authorized Realtime location stream failed or timed out.");
          });
      });

    return () => {
      cancelled = true;
      if (channel) void client.removeChannel(channel);
    };
  }, [viewingTripId]);

  const center: [number, number] = origin ? [origin.lat, origin.lon] : [22.8, 79.0];

  return (
    <section className="space-y-4">
      <div className="panel space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h1 className="font-display text-xl">India Navigation Workspace</h1><p className="text-xs text-slate-400">Real OSM/Nominatim routing · vehicle movement is DEMO/SIMULATION</p></div>
          <button onClick={clearRoute} className="touch-btn rounded-xl border border-white/15 px-3 py-2 text-sm">Clear route</button>
        </div>

        <div className="grid gap-3 lg:grid-cols-2">
          <div className="relative">
            <label className="mb-1 block text-xs text-slate-400">Starting location</label>
            <div className="flex gap-2"><input value={originQuery} onChange={(e) => { setOriginQuery(e.target.value); void search(e.target.value, "origin"); }} placeholder="Bengaluru, Mysuru, railway station…" className="touch-btn min-w-0 flex-1 rounded-xl border border-white/10 bg-surface-700 p-3" /><button onClick={() => geo.request((coords) => { const next = { name: "Current location", display_name: "Current GPS location", lat: coords.latitude, lon: coords.longitude }; setOrigin(next); setOriginQuery(next.display_name); if (trackingMode === "real") setVehiclePosition([coords.latitude, coords.longitude]); })} disabled={geo.loading} className="touch-btn rounded-xl border border-accent-400/30 px-3 text-xs disabled:opacity-50">{geo.loading ? "Locating…" : "Use GPS"}</button></div>
            {originResults.length ? <div className="absolute z-[1000] mt-1 max-h-56 w-full overflow-auto rounded-xl border border-white/10 bg-slate-950 p-1 shadow-xl">{originResults.map((item) => <button key={`${item.lat}-${item.lon}`} onClick={() => { setOrigin(item); setOriginQuery(item.display_name); setOriginResults([]); }} className="block w-full rounded-lg p-2 text-left text-xs hover:bg-slate-800"><b>{item.name}</b><br /><span className="text-slate-400">{item.display_name}</span></button>)}</div> : null}
          </div>

          <div className="relative">
            <label className="mb-1 block text-xs text-slate-400">Destination</label>
            <input value={destinationQuery} onChange={(e) => { setDestinationQuery(e.target.value); void search(e.target.value, "destination"); }} placeholder="Delhi, Manali, airport, hospital…" className="touch-btn w-full rounded-xl border border-white/10 bg-surface-700 p-3" />
            {destinationResults.length ? <div className="absolute z-[1000] mt-1 max-h-56 w-full overflow-auto rounded-xl border border-white/10 bg-slate-950 p-1 shadow-xl">{destinationResults.map((item) => <button key={`${item.lat}-${item.lon}`} onClick={() => { setDestination(item); setDestinationQuery(item.display_name); setDestinationResults([]); }} className="block w-full rounded-lg p-2 text-left text-xs hover:bg-slate-800"><b>{item.name}</b><br /><span className="text-slate-400">{item.display_name}</span></button>)}</div> : null}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button onClick={() => { setTrackingMode("demo"); gps.stop(); setPlaying(false); }} className={`touch-btn rounded-xl border px-3 py-2 text-sm ${trackingMode === "demo" ? "border-cyan-400 bg-cyan-500/10" : "border-white/15"}`}>DEMO MODE</button>
          <button onClick={() => { setTrackingMode("real"); setPlaying(false); gps.start(); }} className={`touch-btn rounded-xl border px-3 py-2 text-sm ${trackingMode === "real" ? "border-emerald-400 bg-emerald-500/10" : "border-white/15"}`}>REAL GPS MODE</button>
          <button onClick={clearRoute} className="touch-btn rounded-xl border border-white/15 px-3 py-2 text-sm">Clear route</button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button onClick={calculateRoute} disabled={!origin || !destination || loadingRoute} className="touch-btn rounded-xl bg-accent-500 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50">{loadingRoute ? "Planning road route…" : "Plan real route"}</button>
          <button onClick={() => setObstacleMode((value) => !value)} className={`touch-btn rounded-xl border px-3 py-2 text-sm ${obstacleMode ? "border-red-400 bg-red-500/15" : "border-white/15"}`}>{obstacleMode ? "Obstacle placement on" : "Add map obstacle"}</button>
          {obstacles.length ? <button onClick={() => setObstacles([])} className="touch-btn rounded-xl border border-white/15 px-3 py-2 text-sm">Clear obstacles</button> : null}
          <button onClick={exportReport} disabled={!selected} className="touch-btn rounded-xl border border-white/15 px-3 py-2 text-sm disabled:opacity-40">Export JSON</button>
        </div>
        {loadingSearch ? <p className="text-xs text-cyan-300">Searching India…</p> : null}
        {error ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-400/20 bg-red-500/10 p-2 text-sm text-red-200"><p>{error}</p>{origin && destination ? <button onClick={calculateRoute} disabled={loadingRoute} className="touch-btn rounded-lg border border-red-300/30 px-3 py-2 text-xs font-semibold">{loadingRoute ? "Retrying…" : "Retry route"}</button> : null}</div> : null}
      </div>

      <div className="grid gap-4 xl:grid-cols-[2fr_360px]">
        <div className="panel h-[58vh] min-h-[430px] p-2 md:h-[68vh]"><MapViewDynamic center={center} hazards={hazards} routeHazardIds={routeHazardAnalysis?.affectedHazards.map((hazard) => hazard.id) ?? []} selectedRoute={selected} origin={origin ? [origin.lat, origin.lon] : null} destination={destination ? [destination.lat, destination.lon] : null} vehiclePosition={vehiclePosition} travelledRoute={travelledRoute} rerouteRoute={rerouteRoute} obstacles={obstacles} vehicleMode={trackingMode} vehicleStale={trackingMode === "real" && gps.stale} vehicleAccuracy={trackingMode === "real" ? gps.reading?.accuracy ?? null : null} onMapClick={(lat, lon) => { if (obstacleMode) setObstacles((items) => [...items, { id: crypto.randomUUID?.() || String(Date.now()), lat, lon, label: "DEMO obstacle" }]); }} /></div>

        <aside className="space-y-3">
          {trackingMode === "real" ? (
            <div className="panel p-4">
              <h2 className="font-display text-lg">REAL GPS Monitoring</h2>
              <p className="mt-1 text-xs text-slate-400">{gps.supported ? `Geolocation available · permission ${geo.permission}` : "Geolocation API unavailable"}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button onClick={() => gps.start()} disabled={!gps.supported || gps.status === "requesting" || gps.status === "tracking"} className="touch-btn rounded-lg border border-emerald-300/30 px-3 py-2 text-sm disabled:opacity-40">{gps.status === "requesting" ? "Requesting GPS…" : gps.status === "tracking" ? "GPS active" : "Enable / Retry GPS"}</button>
                <button onClick={startRealTrip} disabled={!selected || Boolean(activeTripId)} className="touch-btn rounded-lg bg-emerald-500 px-3 py-2 text-sm font-semibold text-slate-950 disabled:opacity-40">Start Trip + GPS</button>
                <button onClick={stopRealTrip} disabled={!activeTripId && gps.status === "stopped"} className="touch-btn rounded-lg border border-red-300/30 px-3 py-2 text-sm">Stop Sharing</button>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-slate-900 p-2"><span className="text-slate-400">GPS status</span><b className="block">{gps.status}</b></div>
                <div className="rounded-lg bg-slate-900 p-2"><span className="text-slate-400">Accuracy</span><b className="block">{gps.reading ? `±${Math.round(gps.reading.accuracy)} m` : "Unavailable"}</b></div>
                <div className="rounded-lg bg-slate-900 p-2"><span className="text-slate-400">Latitude</span><b className="block">{gps.reading ? gps.reading.latitude.toFixed(6) : "—"}</b></div>
                <div className="rounded-lg bg-slate-900 p-2"><span className="text-slate-400">Longitude</span><b className="block">{gps.reading ? gps.reading.longitude.toFixed(6) : "—"}</b></div>
                <div className="rounded-lg bg-slate-900 p-2"><span className="text-slate-400">Speed</span><b className="block">{gps.reading?.speed == null ? "Not supplied" : `${(gps.reading.speed * 3.6).toFixed(1)} km/h`}</b></div>
                <div className="rounded-lg bg-slate-900 p-2"><span className="text-slate-400">Heading</span><b className="block">{gps.reading?.heading == null ? "Not supplied" : `${Math.round(gps.reading.heading)}°`}</b></div>
              </div>
              <p className="mt-3 text-xs text-slate-400">Last update: {gps.reading ? new Date(gps.reading.timestamp).toLocaleString() : "No GPS reading received"}</p>
              {gps.error ? <p className="mt-2 rounded-lg border border-amber-400/20 bg-amber-500/10 p-2 text-xs text-amber-200">{gps.error}</p> : geo.error ? <p className="mt-2 rounded-lg border border-amber-400/20 bg-amber-500/10 p-2 text-xs text-amber-200">{geo.error}</p> : null}
              {gps.stale ? <p className="mt-2 text-xs text-red-300">GPS data stale or no live reading.</p> : null}
              <p className="mt-3 text-xs text-cyan-300">Trip ID: {activeTripId || "Not started"}</p>
              <p className="mt-1 text-xs text-slate-400">{sharingStatus}</p>
              <div className="mt-3 flex gap-2"><input value={viewerUserId} onChange={(e) => setViewerUserId(e.target.value)} placeholder="Authorized viewer Supabase UUID" className="touch-btn min-w-0 flex-1 rounded-lg border border-white/10 bg-surface-700 px-2 py-2 text-xs" /><button onClick={authorizeViewer} className="touch-btn rounded-lg border border-cyan-400/30 px-2 py-2 text-xs">Authorize</button></div>
              <div className="mt-3 flex gap-2"><input value={viewerTripId} onChange={(e) => setViewerTripId(e.target.value)} placeholder="Trip UUID to monitor" className="touch-btn min-w-0 flex-1 rounded-lg border border-white/10 bg-surface-700 px-2 py-2 text-xs" /><button onClick={() => setViewingTripId(viewerTripId.trim() || null)} className="touch-btn rounded-lg border border-emerald-400/30 px-2 py-2 text-xs">Monitor</button></div>
              {remoteLastUpdate ? <p className="mt-2 text-xs text-emerald-300">Remote update: {new Date(remoteLastUpdate).toLocaleString()}</p> : null}
            </div>
          ) : null}

          {selected && trackingMode !== "real" ? <p className="rounded-lg border border-amber-400/20 bg-amber-500/10 p-3 text-xs text-amber-200">Live GPS is required for automatic route-hazard detection. Demo movement is not used as vehicle GPS.</p> : null}
          {selected && trackingMode === "real" && (!gps.reading || gps.stale) ? <p className="rounded-lg border border-amber-400/20 bg-amber-500/10 p-3 text-xs text-amber-200">No fresh GPS fix: route hazard checks and automatic replanning are paused.</p> : null}
          {invalidHazardCount ? <p className="rounded-lg border border-amber-400/20 bg-amber-500/10 p-3 text-xs text-amber-200">{invalidHazardCount} malformed hazard record(s) were excluded from the map and route analysis.</p> : null}
          {isHazardReplanning ? <p role="status" className="rounded-lg border border-cyan-400/20 bg-cyan-500/10 p-3 text-xs text-cyan-200">A reported hazard is ahead on this route. Requesting safer alternatives from your live GPS position…</p> : null}
          {routeChangeNotice ? <p role="alert" className="rounded-lg border border-red-400/30 bg-red-500/10 p-3 text-sm text-red-100">{routeChangeNotice}</p> : null}

          <div className="panel p-4">
            <h2 className="font-display text-lg">Simulation vehicle <span className="text-xs text-cyan-300">DEMO</span></h2>
            <div className="mt-3 flex flex-wrap gap-2"><button onClick={() => selected && setPlaying(true)} disabled={!selected || playing} className="touch-btn rounded-lg bg-accent-500 px-3 py-2 text-sm font-semibold text-slate-950 disabled:opacity-40">Start / Resume</button><button onClick={() => setPlaying(false)} className="touch-btn rounded-lg border border-white/15 px-3 py-2 text-sm">Pause</button><button onClick={resetSimulation} className="touch-btn rounded-lg border border-white/15 px-3 py-2 text-sm">Reset</button><button onClick={replay} disabled={!selected} className="touch-btn rounded-lg border border-white/15 px-3 py-2 text-sm disabled:opacity-40">Replay</button></div>
            <label className="mt-3 block text-xs text-slate-400">Simulation speed: {simulationSpeed}×</label><input type="range" min="1" max="8" value={simulationSpeed} onChange={(e) => setSimulationSpeed(Number(e.target.value))} className="w-full" />
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-800"><div className="h-full bg-cyan-400" style={{ width: `${progress}%` }} /></div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs"><div className="rounded-lg bg-slate-900 p-2"><span className="text-slate-400">Progress</span><b className="block">{progress.toFixed(1)}%</b></div><div className="rounded-lg bg-slate-900 p-2"><span className="text-slate-400">Route status</span><b className={deviation.status === "On Path" ? "block text-emerald-300" : "block text-red-300"}>{deviation.status}</b></div><div className="rounded-lg bg-slate-900 p-2"><span className="text-slate-400">Deviation</span><b className="block">{Math.round(deviation.distance)} m</b></div><div className="rounded-lg bg-slate-900 p-2"><span className="text-slate-400">Speed</span><b className="block">DEMO</b></div></div>
          </div>

          <div className="panel p-4"><h2 className="font-display text-lg">Route alternatives</h2>{routes.length === 0 ? <p className="mt-2 text-sm text-slate-400">No route selected.</p> : null}<div className="mt-2 max-h-44 space-y-2 overflow-auto">{routes.map((route, index) => <button key={index} onClick={() => { setSelected(route); setRerouteRoute([]); setRouteChangeNotice(""); hazardReplanKeyRef.current = ""; }} className={`w-full rounded-xl border p-3 text-left text-sm ${selected === route ? "border-cyan-400 bg-cyan-500/10" : "border-white/10"}`}><b>Option {index + 1}</b><br /><span className="text-xs text-slate-300">{formatDistance(route.distance_m)} · {formatDuration(route.duration_s)}</span><br /><span className="text-xs text-amber-300">Risk {route.risk_score.toFixed(1)} · {route.risk_summary.hazard_count_near_route} nearby hazards</span></button>)}</div></div>

          <div className="panel p-4"><h2 className="font-display text-lg">Reroute events</h2>{rerouteEvents.length ? rerouteEvents.map((event, index) => <p key={index} className="mt-2 rounded-lg border border-orange-400/20 bg-orange-500/10 p-2 text-xs text-orange-200">{event}</p>) : <p className="mt-2 text-sm text-slate-400">No rerouting event.</p>}</div>

          <div className="panel p-4"><h2 className="font-display text-lg">Recent sessions</h2>{history.length ? history.slice(0, 5).map((item) => <p key={String(item.id)} className="mt-2 border-t border-white/10 pt-2 text-xs text-slate-300"><b>{String(item.origin)} → {String(item.destination)}</b><br />{formatDistance(Number(item.distance_m))} · stored locally</p>) : <p className="mt-2 text-sm text-slate-400">No stored route sessions.</p>}</div>
        </aside>
      </div>
    </section>
  );
}
