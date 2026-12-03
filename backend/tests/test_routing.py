from __future__ import annotations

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
