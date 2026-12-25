import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("react-leaflet", () => ({
  MapContainer: ({ children }: { children: React.ReactNode }) => <div data-testid="existing-map">{children}</div>,
  TileLayer: () => null,
  Marker: ({ position, children }: { position: [number, number]; children: React.ReactNode }) => <div data-testid="map-marker" data-position={JSON.stringify(position)}>{children}</div>,
  Circle: ({ pathOptions }: { pathOptions: { color: string } }) => <div data-testid="hazard-ring" data-color={pathOptions.color} />,
  Polyline: ({ positions }: { positions: [number, number][] }) => <div data-testid="route-line" data-positions={JSON.stringify(positions)} />,
  Popup: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  useMap: () => ({ fitBounds: vi.fn(), panTo: vi.fn(), setView: vi.fn(), getZoom: () => 5 }),
  useMapEvents: () => undefined,
}));

vi.mock("leaflet", () => ({
  default: {
    Icon: class { constructor(public options: unknown) {} },
    DivIcon: class { constructor(public options: unknown) {} },
    latLngBounds: (points: [number, number][]) => points,
  },
}));

import { MapView } from "@/components/maps/MapView";
import type { Hazard, RouteAlternative } from "@/types";

const originalRoute: RouteAlternative = {
  distance_m: 1000,
  duration_s: 120,
  geometry: [[12.9716, 77.5946], [12.9716, 77.6046]],
  risk_score: 20,
  risk_summary: { hazard_count_near_route: 1, nearby_hazards: [], uncertainty_note: "", confidence: "medium" },
};

const hazard: Hazard = {
  id: 21,
  category: "pothole",
  severity: 4,
  latitude: 12.9716,
  longitude: 77.599,
  status: "verified",
  created_at: "2026-12-20T00:00:00Z",
};

describe("existing map hazard-aware reroute", () => {
  it("keeps the original and alternative route visible and marks the affected hazard", () => {
    const alternative = [[12.973, 77.5946], [12.973, 77.6046]] as [number, number][];
    render(
      <MapView
        center={[12.9716, 77.5946]}
        hazards={[hazard]}
        routeHazardIds={[hazard.id]}
        selectedRoute={originalRoute}
        rerouteRoute={alternative}
      />,
    );

    expect(screen.getByTestId("existing-map")).toBeInTheDocument();
    const routes = screen.getAllByTestId("route-line").map((line) => line.getAttribute("data-positions"));
    expect(routes).toContain(JSON.stringify(originalRoute.geometry));
    expect(routes).toContain(JSON.stringify(alternative));
    expect(screen.getByTestId("hazard-ring")).toHaveAttribute("data-color", "#ef4444");
    expect(screen.getByText("Reported hazard ahead on your route")).toBeInTheDocument();
  });
});
