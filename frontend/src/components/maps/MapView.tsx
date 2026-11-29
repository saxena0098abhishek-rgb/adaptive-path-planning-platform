"use client";

import "leaflet/dist/leaflet.css";

import { useMemo } from "react";
import { Circle, MapContainer, Marker, Polyline, Popup, TileLayer } from "react-leaflet";
import L from "leaflet";

import type { Hazard, RouteAlternative } from "@/types";

const icon = new L.Icon({
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
  iconSize: [25, 41],
  iconAnchor: [12, 41],
});

type Props = {
  center: [number, number];
  hazards: Hazard[];
  selectedRoute?: RouteAlternative | null;
};

export function MapView({ center, hazards, selectedRoute }: Props) {
  const hazardRings = useMemo(() => hazards.slice(0, 120), [hazards]);

  return (
    <MapContainer center={center} zoom={13} className="h-full w-full rounded-2xl" scrollWheelZoom>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />

      {hazards.map((hazard) => (
        <Marker key={hazard.id} position={[hazard.latitude, hazard.longitude]} icon={icon}>
          <Popup>
            <div className="space-y-1 text-sm text-slate-800">
              <p className="font-semibold">{hazard.category.replaceAll("_", " ")}</p>
              <p>Severity: {hazard.severity}/5</p>
              <p>Status: {hazard.status}</p>
            </div>
          </Popup>
        </Marker>
      ))}

      {hazardRings.map((hazard) => (
        <Circle
          key={`circle-${hazard.id}`}
          center={[hazard.latitude, hazard.longitude]}
          radius={Math.max(8, hazard.severity * 6)}
          pathOptions={{ color: "#f59e0b", weight: 1, fillOpacity: 0.2 }}
        />
      ))}

      {selectedRoute ? (
        <Polyline
          positions={selectedRoute.geometry.map((point) => [point[0], point[1]])}
          pathOptions={{ color: "#0ea5a4", weight: 5 }}
        />
      ) : null}
    </MapContainer>
  );
}
