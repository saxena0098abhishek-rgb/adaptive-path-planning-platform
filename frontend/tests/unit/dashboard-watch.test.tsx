import React from "react";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import DashboardPage from "@/app/dashboard/page";
import { getDashboardSummary, getHazards, getIntegrationStatus } from "@/lib/api";

vi.mock("@/lib/api", () => ({
  getDashboardSummary: vi.fn(),
  getHazards: vi.fn(),
  getIntegrationStatus: vi.fn(),
}));
vi.mock("@/lib/supabase", () => ({ probeSupabaseConnection: vi.fn().mockResolvedValue({ status: "connected", detail: "ready" }) }));
vi.mock("@/hooks/useGeolocation", () => ({
  useGeolocation: () => ({
    permission: "granted",
    coords: { latitude: 12.9716, longitude: 77.5946, accuracy: 10 },
    summary: "Accuracy: ±10 m",
    error: null,
    request: vi.fn(),
  }),
}));

describe("operations dashboard hazard watch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getDashboardSummary).mockResolvedValue({ total_hazards: 2, recent_hazards_24h: 2, is_demo_data: false });
    vi.mocked(getIntegrationStatus).mockResolvedValue({ backend: { status: "connected" } });
    vi.mocked(getHazards).mockResolvedValue([
      { id: 1, category: "pothole", severity: 4, latitude: 12.9716, longitude: 77.595, status: "verified", source: "user", created_at: "2026-12-20T00:00:00Z" },
      { id: 2, category: "debris", severity: 2, latitude: 12.9716, longitude: 77.596, status: "pending_verification", source: "camera_detection", created_at: "2026-12-20T00:00:00Z" },
    ]);
  });

  it("shows backend-confirmed and camera-review hazards relative to current GPS", async () => {
    render(<DashboardPage />);

    expect(await screen.findByText("pothole")).toBeInTheDocument();
    expect(screen.getByText(/camera review/i)).toBeInTheDocument();
    expect(screen.getByText("Verified hazards").parentElement).toHaveTextContent("1");
    expect(screen.getByText("Camera-assisted reviews").parentElement).toHaveTextContent("1");
    expect(screen.getByText(/showing reports within 5 km/i)).toBeInTheDocument();
  });
});
