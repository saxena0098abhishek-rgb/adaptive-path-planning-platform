from __future__ import annotations

import os
from typing import List

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "Adaptive Path Planning API"
    database_url: str = "sqlite+pysqlite:////tmp/adaptive_path.db" if os.getenv("VERCEL") else "sqlite+pysqlite:///./app.db"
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

    model_path: str | None = None
    upload_dir: str = "/tmp/uploads" if os.getenv("VERCEL") else "uploads"
    max_upload_size_mb: int = 8

    warning_base_distance_m: float = 45.0
    warning_speed_factor: float = 2.2
    warning_cooldown_s: int = 30

    def model_post_init(self, __context: object) -> None:
        # Vercel serverless functions require a startup-safe fallback. PostgreSQL
        # remains the supported durable database when DATABASE_URL is configured;
        # /tmp SQLite keeps the route service available when no database is set.
        if os.getenv("VERCEL") and not self.database_url:
            self.database_url = "sqlite+pysqlite:////tmp/adaptive_path.db"

    @property
    def cors_origins(self) -> List[str]:
        return [origin.strip() for origin in self.cors_origins_raw.split(",") if origin.strip()]


settings = Settings()
