"""FastAPI application entrypoint for the Road Safety Analytics System."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.routers.analytics import router as analytics_router
from backend.routers.health import router as health_router

app = FastAPI(
    title="India Road Safety Analytics API",
    description=(
        "Read-only historical road safety analytics API for the DHV capstone project "
        "(plus POST /api/evaluation for local participant testing logs)."
    ),
    version="0.5.0",
)

# Allow the local Vite dev server to call the API during development.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

app.include_router(health_router, prefix="/api")
app.include_router(analytics_router, prefix="/api")
