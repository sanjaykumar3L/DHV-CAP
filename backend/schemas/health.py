"""Pydantic schemas for backend API responses."""

from pydantic import BaseModel


class HealthResponse(BaseModel):
    """Response returned by GET /api/health."""

    status: str
    phase: str
    raw_data_dir: str
    raw_files_found: list[str]
    raw_files_count: int
    message: str
