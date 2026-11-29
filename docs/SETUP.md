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
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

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
- AI model weights are optional. Set `MODEL_PATH` to a compatible weight file.
- CARLA and MATLAB status endpoints report real availability; they do not fabricate connections.
