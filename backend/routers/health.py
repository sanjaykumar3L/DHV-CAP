"""Health check router for verifying backend status."""

from pathlib import Path

from fastapi import APIRouter

from backend.schemas.health import HealthResponse

router = APIRouter(tags=["health"])

PROJECT_ROOT = Path(__file__).resolve().parents[2]
RAW_DATA_DIR = PROJECT_ROOT / "data" / "raw"


def list_raw_files() -> list[str]:
    """Return sorted filenames present in data/raw/ (excluding .gitkeep)."""
    if not RAW_DATA_DIR.exists():
        return []
    return sorted(
        p.name
        for p in RAW_DATA_DIR.iterdir()
        if p.is_file() and p.name != ".gitkeep"
    )


@router.get("/health", response_model=HealthResponse)
def get_health() -> HealthResponse:
    """Return backend health status and whether raw data files are present."""
    files = list_raw_files()
    if files:
        message = f"Backend is running. {len(files)} file(s) found in data/raw/."
    else:
        message = (
            "Backend is running. No data files found in data/raw/ yet — "
            "copy the Section 7 files into data/raw/ and re-run pipeline/audit.py."
        )
    return HealthResponse(
        status="ok",
        phase="Complete Application (Phases 0-9 + Map & Audit Refinements)",
        raw_data_dir="data/raw",
        raw_files_found=files,
        raw_files_count=len(files),
        message=message,
    )
