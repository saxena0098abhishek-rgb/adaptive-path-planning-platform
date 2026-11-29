from __future__ import annotations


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
