# Architecture

## Data flow
Browser → Next.js UI → FastAPI REST/WebSocket → SQLAlchemy → PostgreSQL/SQLite.

## Hazard routing
Routes are fetched from a configurable OSRM-compatible provider. The backend decodes route geometry and reranks/annotates alternatives using report severity, age, verification status, category weight, and distance from route. This is reranking rather than provider-native hazard-cost routing.

The simulation laboratory uses a separate A* planner on a simplified local grid. That grid is a synthetic corridor with modeled obstacle positions and soft road-damage costs; it is not connected to the geographic OSRM route graph and is not suitable for real vehicle control.

## Route-risk formula
Risk contribution per nearby hazard:
`100 × proximity × severity/5 × categoryWeight × statusMultiplier × freshness`.
Normalized route score is bounded to 0–100.

## Warning formula
Warning distance = base distance + configurable speed factor × 3.6 × speed(m/s).

## Simulation
Perception, fusion, tracking, prediction, decision, planning and collision modules are independent Python modules. Current scenarios use deterministic synthetic objects; local A* plans around modeled obstacles, and collision checks use circular footprints with constant-relative-velocity estimates. Metrics and planning timings are accumulated from generated timeline frames and persisted per simulation session. These are algorithmic simulation outputs, not sensor measurements or safety validation.

## AI
The detection service loads the configured Ultralytics YOLO weights once when the FastAPI process imports the service. Still images use `POST /api/v1/detections/image`; the live-camera page captures small JPEG frames and sends them sequentially to the stateless `POST /api/v1/detections/frame` endpoint. Returned boxes use frame-pixel `xyxy` coordinates and model confidence. Missing or unloadable weights produce an explicit unavailable status and no fabricated boxes. The configured `yolov8n.pt` COCO model can identify common road users and animals, but it is not trained to detect Indian-road damage such as potholes. A class-based review cue is not a danger determination. A camera result is only added to mapped hazard reports after a person explicitly submits it with location; camera-origin reports remain excluded from route-risk scoring until verified and never directly control a vehicle.
