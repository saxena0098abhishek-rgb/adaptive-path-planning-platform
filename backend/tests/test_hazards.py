from __future__ import annotations


def test_create_and_list_hazard(client):
    create_res = client.post(
        "/api/v1/hazards",
        data={
            "category": "pothole",
            "severity": 4,
            "latitude": 28.6139,
            "longitude": 77.209,
            "description": "Deep pothole near signal",
        },
    )
    assert create_res.status_code == 201

    list_res = client.get("/api/v1/hazards")
    assert list_res.status_code == 200
    payload = list_res.json()
    assert len(payload) == 1
    assert payload[0]["category"] == "pothole"


def test_duplicate_detection(client):
    first = client.post(
        "/api/v1/hazards",
        data={"category": "pothole", "severity": 3, "latitude": 12.0, "longitude": 77.0},
    )
    assert first.status_code == 201

    second = client.post(
        "/api/v1/hazards",
        data={"category": "pothole", "severity": 2, "latitude": 12.00008, "longitude": 77.00008, "reject_duplicates": "false"},
    )
    assert second.status_code == 201
    assert second.json()["duplicate_of_id"] == first.json()["id"]


def test_duplicate_report_can_be_rejected(client):
    first = client.post(
        "/api/v1/hazards",
        data={"category": "pothole", "severity": 3, "latitude": 12.0, "longitude": 77.0},
    )
    assert first.status_code == 201

    duplicate = client.post(
        "/api/v1/hazards",
        data={
            "category": "pothole",
            "severity": 2,
            "latitude": 12.00008,
            "longitude": 77.00008,
        },
    )
    assert duplicate.status_code == 409
