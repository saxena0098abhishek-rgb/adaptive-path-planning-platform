from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

ScenarioName = Literal[
    "village_road",
    "urban_intersection",
    "highway_merging",
    "busy_market_road",
    "cattle_crossing",
    "pedestrian_crossing",
    "static_obstacle",
    "sudden_obstacle",
    "mixed_traffic",
]


class SimulationStartRequest(BaseModel):
    scenario_name: ScenarioName
    duration_s: int = Field(default=20, ge=5, le=300)
    step_ms: int = Field(default=200, ge=50, le=1000)
    ego_start_speed_mps: float = Field(default=6.0, ge=0, le=30)


class SimulationSessionResponse(BaseModel):
    session_id: int
    scenario_name: ScenarioName
    status: str


class SimulationResultResponse(BaseModel):
    session_id: int
    metrics: dict
    timeline: list
