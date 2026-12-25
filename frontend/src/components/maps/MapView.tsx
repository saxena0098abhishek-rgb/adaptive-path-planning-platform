"use client";

import "leaflet/dist/leaflet.css";

import { useEffect, useMemo } from "react";
import { Circle, MapContainer, Marker, Polyline, Popup, TileLayer, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";

import type { Hazard, RouteAlternative } from "@/types";

const markerIcon = new L.Icon({
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
  iconSize: [25, 41],
  iconAnchor: [12, 41],
});

const vehicleIcon = new L.DivIcon({
  className: "vehicle-marker",
  html: '<div style="width:18px;height:18px;border-radius:50%;background:#22d3ee;border:3px solid white;box-shadow:0 2px 12px #0e7490;transform:rotate(0deg)"></div>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

export type MapObstacle = { id: string; lat: number; lon: number; label: string };

function FitRoute({ points, alternatePoints, origin, destination }: { points: [number, number][]; alternatePoints: [number, number][]; origin?: [number, number] | null; destination?: [number, number] | null }) {
  const map = useMap();
  useEffect(() => {
    const all = [...points, ...alternatePoints];
    if (origin) all.push(origin);
    if (destination) all.push(destination);
    if (all.length > 1) map.fitBounds(L.latLngBounds(all), { padding: [36, 36], maxZoom: 12 });
  }, [map, points, alternatePoints, origin, destination]);
  return null;
}

function MapClick({ onClick }: { onClick?: (lat: number, lon: number) => void }) {
  useMapEvents({ click(event) { onClick?.(event.latlng.lat, event.latlng.lng); } });
  return null;
}

function FollowPosition({ position, mode }: { position?: [number, number] | null; mode: "real" | "demo" }) {
  const map = useMap();
  useEffect(() => {
    if (mode === "real" && position) map.panTo(position, { animate: true, duration: 0.25 });
  }, [map, mode, position]);
  return null;
}

function UpdateCenter({ center }: { center: [number, number] }) {
  const map = useMap();
  useEffect(() => { map.setView(center, map.getZoom(), { animate: true }); }, [map, center]);
  return null;
}

type Props = {
  center: [number, number];
  hazards: Hazard[];
  routeHazardIds?: number[];
  selectedRoute?: RouteAlternative | null;
  origin?: [number, number] | null;
  destination?: [number, number] | null;
  vehiclePosition?: [number, number] | null;
  travelledRoute?: [number, number][];
  rerouteRoute?: [number, number][];
  obstacles?: MapObstacle[];
  vehicleMode?: "real" | "demo";
  vehicleStale?: boolean;
  vehicleAccuracy?: number | null;
  onMapClick?: (lat: number, lon: number) => void;
};

export function MapView({ center, hazards, routeHazardIds = [], selectedRoute, origin, destination, vehiclePosition, travelledRoute = [], rerouteRoute = [], obstacles = [], vehicleMode = "demo", vehicleStale = false, vehicleAccuracy = null, onMapClick }: Props) {
  const hazardRings = useMemo(() => hazards.slice(0, 120), [hazards]);
  const routeHazardSet = useMemo(() => new Set(routeHazardIds), [routeHazardIds]);
  const routePoints = selectedRoute ? selectedRoute.geometry : [];

  return (
    <MapContainer center={center} zoom={5} minZoom={4} maxZoom={18} className="h-full w-full rounded-2xl" scrollWheelZoom>
      <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <MapClick onClick={onMapClick} />
      <FitRoute points={routePoints} alternatePoints={rerouteRoute} origin={origin} destination={destination} />
      <FollowPosition position={vehiclePosition} mode={vehicleMode} />
      <UpdateCenter center={center} />

      {hazards.map((hazard) => (
        <Marker key={hazard.id} position={[hazard.latitude, hazard.longitude]} icon={markerIcon}>
          <Popup><b>{hazard.category.replaceAll("_", " ")}</b><br />Severity {hazard.severity}/5 · {hazard.status}{routeHazardSet.has(hazard.id) ? <><br /><strong>Reported hazard ahead on your route</strong></> : null}</Popup>
        </Marker>
      ))}

      {hazardRings.map((hazard) => (
        <Circle key={`circle-${hazard.id}`} center={[hazard.latitude, hazard.longitude]} radius={Math.max(8, hazard.severity * 18)} pathOptions={{ color: routeHazardSet.has(hazard.id) ? "#ef4444" : "#f59e0b", weight: routeHazardSet.has(hazard.id) ? 3 : 1, fillOpacity: routeHazardSet.has(hazard.id) ? 0.3 : 0.16 }} />
      ))}

      {obstacles.map((obstacle) => (
        <Circle key={obstacle.id} center={[obstacle.lat, obstacle.lon]} radius={350} pathOptions={{ color: "#ef4444", weight: 2, fillOpacity: 0.38 }}>
          <Popup>{obstacle.label}</Popup>
        </Circle>
      ))}

      {routePoints.length > 0 ? <Polyline positions={routePoints} pathOptions={{ color: "#64748b", weight: 7, opacity: 0.85 }} /> : null}
      {rerouteRoute.length > 0 ? <Polyline positions={rerouteRoute} pathOptions={{ color: "#f97316", weight: 7, dashArray: "12 10", opacity: 1 }} /> : null}
      {travelledRoute.length > 1 ? <Polyline positions={travelledRoute} pathOptions={{ color: "#22d3ee", weight: 8, opacity: 1 }} /> : null}

      {origin ? <Marker position={origin} icon={markerIcon}><Popup>Origin</Popup></Marker> : null}
      {destination ? <Marker position={destination} icon={markerIcon}><Popup>Destination</Popup></Marker> : null}
      {vehiclePosition ? <Marker position={vehiclePosition} icon={vehicleIcon}><Popup>{vehicleMode === "real" ? `REAL GPS vehicle${vehicleStale ? " · stale position" : " · live position"}${vehicleAccuracy ? ` · ±${Math.round(vehicleAccuracy)} m` : ""}` : "DEMO vehicle · simulated position"}</Popup></Marker> : null}
      {vehiclePosition && vehicleMode === "real" && vehicleAccuracy != null && Number.isFinite(vehicleAccuracy) && vehicleAccuracy >= 0 && vehicleAccuracy <= 5000 ? (
        <Circle center={vehiclePosition} radius={vehicleAccuracy} pathOptions={{ color: "#22d3ee", weight: 1, fillOpacity: 0.08 }} />
      ) : null}
    </MapContainer>
  );
}
