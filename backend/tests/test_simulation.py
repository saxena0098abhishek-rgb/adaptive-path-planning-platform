from __future__ import annotations

from app.integrations.carla_adapter import can_control_simulated_vehicle, check_carla_connection
from app.integrations.matlab_adapter import check_matlab_available


def test_simulation_run_and_fetch(client):
    start = client.post(
        "/api/v1/simulation/start",
        json={"scenario_name": "village_road", "duration_s": 8, "step_ms": 200, "ego_start_speed_mps": 5.0},
    )
    assert start.status_code == 200
    session_id = start.json()["session_id"]

    result = client.get(f"/api/v1/simulation/{session_id}")
    assert result.status_code == 200
    payload = result.json()
    assert "metrics" in payload
    assert "collision_count" in payload["metrics"]
    assert payload["metrics"]["planning_algorithm"].startswith("A*")
    assert payload["metrics"]["simulation_mode"].startswith("synthetic scenario")
    assert payload["timeline"][0]["planner"]["algorithm"] == "A*"
    assert "selected_path" in payload["timeline"][0]


def test_carla_adapter_is_probe_only_and_honors_control_opt_in(monkeypatch):
    monkeypatch.setenv("CARLA_CONTROL_ENABLED", "true")
    status = check_carla_connection(host="127.0.0.1", port=1, timeout_s=0.01)
    assert status["connected"] is False
    assert status["status"] == "unavailable"
    assert can_control_simulated_vehicle() is True


def test_matlab_adapter_reports_unavailable_without_binary(monkeypatch):
    monkeypatch.delenv("MATLAB_BIN", raising=False)
    monkeypatch.delenv("MATLAB_HEALTH_URL", raising=False)
    status = check_matlab_available()
    assert status["status"] == "unavailable"
    assert status["binary"] is None
