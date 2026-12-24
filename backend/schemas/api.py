"""Pydantic schemas for the Phase 5 read-only analytics API and local evaluation logging."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class ApiEnvelope(BaseModel):
    """Common metadata included on every analytics API response."""

    source: str
    years: str
    record_count: int
    limitations: list[str] = Field(default_factory=list)


class EvaluationSubmission(BaseModel):
    """Validated payload for POST /api/evaluation (real participant testing only)."""

    participant_id: str = Field(..., min_length=1, max_length=64)
    session_id: str = Field(..., min_length=1, max_length=64)
    task_id: str = Field(..., min_length=1, max_length=64)
    design_variant: Literal["A", "B"]
    presentation_order: int = Field(..., ge=1, le=50)
    response_value: str = Field(..., min_length=1, max_length=256)
    is_correct: bool | None = None
    elapsed_ms: int = Field(..., ge=0, le=3_600_000)
    confidence_rating: int | None = Field(default=None, ge=1, le=5)
    notes: str | None = Field(default=None, max_length=500)


class EvaluationResponse(BaseModel):
    """Confirmation returned after saving an evaluation response locally."""

    status: str
    saved_to: str
    total_responses: int
    record: dict[str, Any]
