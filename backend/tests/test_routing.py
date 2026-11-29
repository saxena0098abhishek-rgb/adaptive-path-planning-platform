from __future__ import annotations


def test_dashboard_summary_empty(client):
    res = client.get("/api/v1/dashboard/summary")
    assert res.status_code == 200
    data = res.json()
    assert data["total_hazards"] == 0
    assert data["is_demo_data"] is False
