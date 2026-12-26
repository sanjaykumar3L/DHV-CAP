"""Geocoding proxy router under /api/geocode."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException, Query

from backend.services.geocoding import GeocodeServiceError, geocode_service

router = APIRouter(tags=["geocoding"])


@router.get("/geocode")
def geocode_place(
    q: str = Query(..., description="Place, district, city, highway, or landmark in India."),
) -> dict[str, Any]:
    """Proxy an explicit user-initiated India geocoding search through the shared limiter/cache."""
    try:
        return geocode_service.search_india(q)
    except GeocodeServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
