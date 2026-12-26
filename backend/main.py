"""FastAPI application entrypoint for the Road Safety Analytics System."""

import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.routers.analytics import router as analytics_router
from backend.routers.geocode import router as geocode_router
from backend.routers.health import router as health_router

DEFAULT_CORS_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]


def parse_allowed_origins(raw: str | None) -> list[str]:
    """Return default localhost origins plus any explicitly configured origins.

    Ignores blank entries and rejects wildcard "*" origins so access always
    remains explicitly allow-listed.
    """
    origins = list(DEFAULT_CORS_ORIGINS)
    if not raw:
        return origins
    for item in raw.split(","):
        cleaned = item.strip().rstrip("/")
        if cleaned and cleaned != "*" and cleaned not in origins:
            origins.append(cleaned)
    return origins


def create_app(cors_origins: str | None = None) -> FastAPI:
    """Create the FastAPI app with configurable CORS allow-list."""
    application = FastAPI(
        title="India Road Safety Analytics API",
        description=(
            "Read-only historical road safety analytics API for the DHV capstone project "
            "(plus POST /api/evaluation for local participant testing logs)."
        ),
        version="0.5.0",
    )

    allowed_origins = parse_allowed_origins(
        os.getenv("CORS_ALLOW_ORIGINS") if cors_origins is None else cors_origins
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST"],
        allow_headers=["*"],
    )

    application.include_router(health_router, prefix="/api")
    application.include_router(analytics_router, prefix="/api")
    application.include_router(geocode_router, prefix="/api")
    return application


app = create_app()
