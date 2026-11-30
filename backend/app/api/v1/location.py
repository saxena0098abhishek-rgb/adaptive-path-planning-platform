from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query
import httpx

from app.core.config import settings

router = APIRouter(prefix="/location", tags=["location"])


@router.get("/search")
async def search_locations(
    q: str = Query(..., min_length=2, max_length=200),
    limit: int = Query(8, ge=1, le=15),
) -> dict:
    query = q.strip()
    if not query:
        raise HTTPException(status_code=400, detail="Search query is required.")

    # Restrict Nominatim results to India and request explicit structured place data.
    params = {
        "q": f"{query}, India",
        "format": "jsonv2",
        "addressdetails": 1,
        "limit": limit,
        "countrycodes": "in",
        "accept-language": "en",
        "dedupe": 1,
    }
    headers = {"User-Agent": "AdaptivePathPlanningPlatform/1.0 (navigation search)"}

    try:
        async with httpx.AsyncClient(timeout=12.0, headers=headers) as client:
            response = await client.get(f"{settings.nominatim_base_url.rstrip('/')}/search", params=params)
            response.raise_for_status()
            payload = response.json()
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="The geocoding provider is currently unavailable.") from exc

    results = []
    for item in payload:
        lat = float(item["lat"])
        lon = float(item["lon"])
        if not (6.0 <= lat <= 38.0 and 68.0 <= lon <= 98.0):
            continue
        address = item.get("address") or {}
        results.append(
            {
                "name": item.get("name") or item.get("display_name", ""),
                "display_name": item.get("display_name", ""),
                "lat": lat,
                "lon": lon,
                "type": item.get("type"),
                "category": item.get("category"),
                "city": address.get("city") or address.get("town") or address.get("village"),
                "state": address.get("state"),
                "country": address.get("country"),
            }
        )

    return {"provider": "nominatim", "results": results}
