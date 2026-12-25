import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LabPanel } from "@/components/simulation/LabPanel";
import { getIntegrationStatus, runSimulation } from "@/lib/api";

vi.mock("@/lib/api", () => ({
  runSimulation: vi.fn(),
  getIntegrationStatus: vi.fn(),
}));

const simulationResponse = {
  session_id: 7,
  metrics: {
    simulation_mode: "synthetic scenario; no real sensor input or vehicle control",
    goal_completion: true,
    collision_count: 0,
    reroute_events: 1,
    planning_success_rate: 1,
    replanning_latency_ms: 2.4,
    average_speed: 4.1,
  },
  timeline: [
    {
      t: 0,
      ego: { x: 0, y: 0, speed: 4 },
      tracks: [],
      selected_path: [[0, 0], [1, 0], [2, 0]],
      planner: { found_path: true, is_detouring: false, replan_event: false },
      decision_state: "CRUISE",
    },
    {
      t: 0.2,
      ego: { x: 0.8, y: -0.2, speed: 4.1 },
      tracks: [{ id: 1, category: "pothole", x: 1.5, y: 0 }],
      selected_path: [[0.8, -0.2], [1.8, -0.5], [2.8, 0]],
      planner: { found_path: true, is_detouring: true, replan_event: true },
      decision_state: "REROUTE",
    },
  ],
};

describe("Simulation laboratory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getIntegrationStatus).mockResolvedValue({
      carla: { status: "unavailable", connected: false, control_enabled: false, real_vehicle_control: false },
      matlab: { status: "unavailable", connected: false, real_model_execution: false },
    });
  });

  it("renders the A* route playback and run measurements", async () => {
    vi.mocked(runSimulation).mockResolvedValue(simulationResponse);
    render(<LabPanel />);

    fireEvent.click(screen.getByRole("button", { name: /generate simulation run/i }));

    expect(await screen.findByRole("img", { name: /simulation playback/i })).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();
    expect(screen.getByText("100%")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start playback" })).toBeInTheDocument();
    expect(screen.getByText(/synthetic obstacles/i)).toBeInTheDocument();
  });

  it("supports pause, resume, and reset playback controls", async () => {
    vi.mocked(runSimulation).mockResolvedValue(simulationResponse);
    render(<LabPanel />);

    fireEvent.click(screen.getByRole("button", { name: /generate simulation run/i }));
    await screen.findByRole("button", { name: "Start playback" });

    fireEvent.click(screen.getByRole("button", { name: "Start playback" }));
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(screen.getByRole("button", { name: "Resume" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(screen.getByRole("button", { name: "Start playback" })).toBeInTheDocument();
  });

  it("shows API errors instead of fabricating a run", async () => {
    vi.mocked(runSimulation).mockRejectedValue(new Error("Simulation service unavailable"));
    render(<LabPanel />);

    fireEvent.click(screen.getByRole("button", { name: /generate simulation run/i }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Simulation service unavailable"));
    expect(screen.queryByRole("img", { name: /simulation playback/i })).not.toBeInTheDocument();
  });
});
