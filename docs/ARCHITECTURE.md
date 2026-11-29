# Architecture

## Data flow
Browser → Next.js UI → FastAPI REST/WebSocket → SQLAlchemy → PostgreSQL/SQLite.

## Hazard routing
Routes are fetched from a configurable OSRM-compatible provider. The backend decodes route geometry and reranks/annotates alternatives using report severity, age, verification status, category weight, and distance from route. This is reranking rather than provider-native hazard-cost routing.

## Route-risk formula
Risk contribution per nearby hazard:
`100 × proximity × severity/5 × categoryWeight × statusMultiplier × freshness`.
Normalized route score is bounded to 0–100.

## Warning formula
Warning distance = base distance + configurable speed factor × 3.6 × speed(m/s).

## Simulation
Perception, fusion, tracking, prediction, decision, planning and collision modules are independent Python modules. Metrics are accumulated from generated timeline frames and persisted per simulation session.

## AI
The inference adapter only reports detections when `MODEL_PATH` identifies an existing file. Generic edge/contour processing is not presented as pothole recognition. Replace or extend `InferenceService` with a licensed YOLO or road-damage model.
