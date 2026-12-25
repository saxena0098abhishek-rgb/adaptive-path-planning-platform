from __future__ import annotations

import os
from typing import List

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "Adaptive Path Planning API"
    database_url: str | None = None
    cors_origins_raw: str = Field(default="http://localhost:3000", alias="CORS_ORIGINS")
    cors_origin_regex: str | None = Field(default=r"^https://([a-z0-9-]+\.)?vercel\.app$", alias="CORS_ORIGIN_REGEX")
    secret_key: str = "dev-secret"

    routing_provider: str = "osrm"
    osrm_base_url: str = "https://router.project-osrm.org"
    nominatim_base_url: str = "https://nominatim.openstreetmap.org"

    carla_host: str = "localhost"
    carla_port: int = 2000
    carla_timeout_s: float = 0.5
    matlab_bin: str | None = None
    matlab_health_url: str | None = None

    model_path: str | None = "models/best.pt"
    upload_dir: str = "/tmp/uploads" if os.getenv("VERCEL") else "uploads"
    max_upload_size_mb: int = 8
    camera_horizontal_fov_deg: float = Field(default=70.0, gt=1.0, lt=179.0, alias="CAMERA_HORIZONTAL_FOV_DEG")

    warning_base_distance_m: float = 45.0
    warning_speed_factor: float = 2.2
    warning_cooldown_s: int = 30

    supabase_url: str | None = None
    supabase_anon_key: str | None = None
    supabase_jwt_secret: str | None = None
    mutation_api_key: str | None = None
    require_mutation_auth: bool = False

    model_class_names: str = "pothole,construction_zone,crack,waterlogged_road,broken_edges,open_manholes"

    def model_post_init(self, __context: object) -> None:
        if self.database_url:
            if os.getenv("VERCEL") and self.database_url.startswith("sqlite"):
                raise RuntimeError("Vercel deployments require DATABASE_URL to point to durable PostgreSQL, not SQLite.")
            return
        if os.getenv("VERCEL"):
            raise RuntimeError("DATABASE_URL is required for Vercel deployments.")
        self.database_url = "sqlite+pysqlite:///./app.db"

    @property
    def cors_origins(self) -> List[str]:
        return [origin.strip() for origin in self.cors_origins_raw.split(",") if origin.strip()]


settings = Settings()
