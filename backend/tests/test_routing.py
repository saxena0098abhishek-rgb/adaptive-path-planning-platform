from __future__ import annotations

import polyline

from app.api.v1 import routing as routing_api
from app.services.routing_service import RoutingProviderError, RoutingProviderTimeout


def test_dashboard_summary_empty(client):
    res = client.get("/api/v1/dashboard/summary")
    assert res.status_code == 200
    data = res.json()
    assert data["total_hazards"] == 0
    assert data["is_demo_data"] is False


def test_plan_route_success(client, monkeypatch):
    async def fake_routes(origin, destination, alternatives):
        return [{
            "distance": 143454,
            "duration": 7130,
            "geometry": "aqdnA{erxM??CJEP",
        }]

    monkeypatch.setattr(routing_api, "fetch_osrm_routes", fake_routes)
    res = client.post("/api/v1/routing/plan", json={
        "origin": {"lat": 12.9716, "lon": 77.5946},
        "destination": {"lat": 12.2958, "lon": 76.6394},
        "alternatives": True,
    })
    assert res.status_code == 200
    data = res.json()
    assert data["provider"] == "osrm"
    assert data["alternatives"]
    assert len(data["alternatives"][0]["geometry"]) >= 2


def test_plan_route_no_route(client, monkeypatch):
    async def fake_routes(origin, destination, alternatives):
        return []

    monkeypatch.setattr(routing_api, "fetch_osrm_routes", fake_routes)
    res = client.post("/api/v1/routing/plan", json={
        "origin": {"lat": 12.9716, "lon": 77.5946},
        "destination": {"lat": 12.2958, "lon": 76.6394},
    })
    assert res.status_code == 404
    assert "No drivable route" in res.json()["error"]["message"]


def test_plan_route_provider_failure(client, monkeypatch):
    async def fake_routes(origin, destination, alternatives):
        raise RoutingProviderError("The road routing provider is unavailable.")

    monkeypatch.setattr(routing_api, "fetch_osrm_routes", fake_routes)
    res = client.post("/api/v1/routing/plan", json={
        "origin": {"lat": 12.9716, "lon": 77.5946},
        "destination": {"lat": 12.2958, "lon": 76.6394},
    })
    assert res.status_code == 502
    assert res.headers["content-type"].startswith("application/json")


def test_plan_route_timeout(client, monkeypatch):
    async def fake_routes(origin, destination, alternatives):
        raise RoutingProviderTimeout("The road routing provider timed out.")

    monkeypatch.setattr(routing_api, "fetch_osrm_routes", fake_routes)
    res = client.post("/api/v1/routing/plan", json={
        "origin": {"lat": 12.9716, "lon": 77.5946},
        "destination": {"lat": 12.2958, "lon": 76.6394},
    })
    assert res.status_code == 504
    assert "retry" in res.json()["error"]["message"].lower()


def test_plan_route_invalid_coordinates(client):
    res = client.post("/api/v1/routing/plan", json={
        "origin": {"lat": 100, "lon": 77.5946},
        "destination": {"lat": 12.2958, "lon": 76.6394},
    })
    assert res.status_code == 422
    assert res.headers["content-type"].startswith("application/json")


def test_camera_detection_report_is_excluded_from_route_risk_until_verified(client, monkeypatch):
    route_points = [[12.9716, 77.5946], [12.9717, 77.5947]]

    async def fake_routes(origin, destination, alternatives):
        return [{"distance": 1000, "duration": 120, "geometry": polyline.encode(route_points)}]

    monkeypatch.setattr(routing_api, "fetch_osrm_routes", fake_routes)
    report = client.post("/api/v1/hazards", data={
        "category": "debris",
        "severity": 2,
        "latitude": route_points[0][0],
        "longitude": route_points[0][1],
        "description": "Camera-assisted report for human review.",
        "source": "camera_detection",
    })
    assert report.status_code == 201
    hazard_id = report.json()["id"]

    planned = client.post("/api/v1/routing/plan", json={
        "origin": {"lat": route_points[0][0], "lon": route_points[0][1]},
        "destination": {"lat": route_points[1][0], "lon": route_points[1][1]},
    })
    assert planned.status_code == 200
    assert planned.json()["alternatives"][0]["risk_summary"]["hazard_count_near_route"] == 0

    verified = client.patch(f"/api/v1/hazards/{hazard_id}/status", json={"new_status": "verified"})
    assert verified.status_code == 200
    replanned = client.post("/api/v1/routing/plan", json={
        "origin": {"lat": route_points[0][0], "lon": route_points[0][1]},
        "destination": {"lat": route_points[1][0], "lon": route_points[1][1]},
    })
    assert replanned.status_code == 200
    assert replanned.json()["alternatives"][0]["risk_summary"]["hazard_count_near_route"] == 1
