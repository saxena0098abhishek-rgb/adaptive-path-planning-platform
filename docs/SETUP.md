# Local Setup

## Requirements
- Node.js 20+
- Python 3.12+
- Docker with Compose (recommended for PostgreSQL/PostGIS)
- Optional: OSRM instance or internet access to public OSRM endpoint

## Backend
```bash
cd backend
python3 -m venv .venv
. .venv/bin/activate
pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch torchvision
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Set `MODEL_PATH=../models/best.pt` in `backend/.env` (or use `MODEL_PATH=/app/models/best.pt` in Docker). Restart FastAPI after setting/changing `MODEL_PATH`. `models/best.pt` is the trained Ultralytics YOLOv8 road-hazard checkpoint; it has six classes: `pothole`, `construction_zone`, `crack`, `waterlogged_road`, `broken_edges`, and `open_manholes`. The backend reports model unavailability and no detections if loading fails; it does not substitute mock boxes.

Live camera and still-image detection are available at `/ai-detection`. Camera access requires browser permission and HTTPS or `localhost`. The frontend sends frames/images to the backend and draws returned bounding boxes with labels and confidence scores. Use **Report for map review** after reviewing a live detection and allowing location access; this creates a pending-verification map report. Camera-origin reports do not affect route-risk scoring until marked verified; detections do not directly control a vehicle.

API docs: http://localhost:8000/docs
Health: http://localhost:8000/health

The backend defaults to SQLite for local tests. For PostgreSQL/PostGIS:
```bash
DATABASE_URL=postgresql+psycopg://roadsafety:roadsafety@localhost:5432/roadsafety
```

Run migrations:
```bash
alembic upgrade head
```

Run tests:
```bash
pytest -q
```

## Frontend
```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000.

## Docker Compose
```bash
docker compose up --build
```

## Android Phone
1. Start backend and frontend on the laptop.
2. Ensure the phone and laptop share Wi-Fi.
3. Find laptop IP, for example `192.168.1.20`.
4. Set frontend API/WS variables to `http://<IP>:8000/api/v1` and `ws://<IP>:8000/api/v1/ws/navigation`.
5. Open `http://<IP>:3000` in Chrome. HTTPS or localhost is required for some location/camera/PWA features; use a trusted local HTTPS reverse proxy for full PWA installation.

## External integrations
- OSRM public endpoint is configurable but is not guaranteed for production.
- YOLO inference requires a compatible local weights file configured with `MODEL_PATH`. Without it, the API reports model unavailability and emits no detections; it never substitutes mock boxes.
- CARLA and MATLAB status endpoints report real availability; they do not fabricate connections.

## External service configuration

- `OSRM_BASE_URL` defaults to `https://router.project-osrm.org`; route geometry and travel estimates come from this provider.
- `NOMINATIM_BASE_URL` defaults to `https://nominatim.openstreetmap.org`; the India map search endpoint is restricted to India.
- `CARLA_HOST`, `CARLA_PORT`, `CARLA_TIMEOUT_S` and `CARLA_CONTROL_ENABLED` configure real CARLA checks. CARLA status is `unavailable` unless the configured endpoint accepts a connection.
- `MATLAB_BIN` optionally names a MATLAB executable. `MATLAB_HEALTH_URL` can point to an external MATLAB service health endpoint.
- Vehicle movement in the navigation and laboratory interfaces is DEMO/SIMULATION MODE. It does not control a real vehicle or claim real Indian-road validation.

## Vercel Services deployment

The repository uses one Vercel project with a public Next.js frontend service and a public `/api/*` rewrite to the private FastAPI backend service. The backend remains a service under the project and is not assigned a separate public origin.

Required backend environment variables:

- `DATABASE_URL`: a durable PostgreSQL URL, for example `postgresql+psycopg://user:password@host:5432/database`
- `SECRET_KEY`: a strong production secret
- `CORS_ORIGINS`: optional comma-separated origins for direct cross-origin access
- `CORS_ORIGIN_REGEX`: optional regex for preview or custom origins
- `OSRM_BASE_URL`: optional; defaults to the public OSRM endpoint
- `MODEL_PATH`: optional; set only if model weights are bundled at that path

Vercel injects the backend and frontend services' deployments automatically. The frontend should use same-origin `/api/v1` URLs; do not set `NEXT_PUBLIC_API_URL` to `localhost` in production.

```bash
npm install -g vercel
vercel link
vercel dev
vercel --prod
```

SQLite is supported for local development and tests only. A Vercel backend deployment fails startup when `DATABASE_URL` still points to SQLite, and uploaded detection files are stored in `/tmp/uploads` during Vercel runs.

## Supabase live tracking

Apply all SQL migrations in `supabase/migrations/` to the linked Supabase project, in filename order:

```bash
supabase link --project-ref <project-ref>
supabase db push
```

Enable **Anonymous sign-in** in Supabase Authentication settings. The frontend uses the authenticated anonymous identity as `trips.owner_id`; RLS requires `owner_id = auth.uid()` for inserts.

After changing auth or RLS settings, sign out and start the trip again so the browser obtains a fresh JWT.
