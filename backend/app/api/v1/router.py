from fastapi import APIRouter

from app.api.v1.dashboard import router as dashboard_router
from app.api.v1.detections import router as detection_router
from app.api.v1.hazards import router as hazard_router
from app.api.v1.integrations import router as integrations_router
from app.api.v1.location import router as location_router
from app.api.v1.routing import router as routing_router
from app.api.v1.simulation import router as simulation_router
from app.api.v1.ws import router as ws_router

api_router = APIRouter()
api_router.include_router(hazard_router)
api_router.include_router(routing_router)
api_router.include_router(detection_router)
api_router.include_router(simulation_router)
api_router.include_router(dashboard_router)
api_router.include_router(integrations_router)
api_router.include_router(location_router)
api_router.include_router(ws_router)
