"""Phase 5 REST API routes under /api.

All GET endpoints are read-only and include `source`, `years`, and `record_count`.
POST /api/evaluation saves one validated participant response locally.
"""

from __future__ import annotations

import csv
import io
import re
from typing import Any, Literal

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse

from backend.schemas.api import EvaluationResponse, EvaluationSubmission
from backend.services.data_store import (
    PRIMARY_LIMITATIONS,
    PRIMARY_SOURCE,
    PRIMARY_YEARS,
    CrashFilters,
    store,
)

router = APIRouter(tags=["analytics"])

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _validate_date(value: str | None, field_name: str) -> str | None:
    if value is None:
        return None
    if not DATE_RE.match(value):
        raise HTTPException(
            status_code=400,
            detail=f"Invalid {field_name} format '{value}'. Expected YYYY-MM-DD.",
        )
    return value


def _make_filters(
    state: str | None,
    road_type: str | None,
    crash_type: str | None,
    vehicle_1: str | None,
    fatality_band: str | None,
    year: int | None,
    start_date: str | None,
    end_date: str | None,
    include_2021: bool,
    exclude_duplicates: bool,
    exclude_proxy_locations: bool,
) -> CrashFilters:
    sd = _validate_date(start_date, "start_date")
    ed = _validate_date(end_date, "end_date")
    if sd and ed and sd > ed:
        raise HTTPException(status_code=400, detail="start_date cannot be after end_date.")
    if road_type is not None and road_type not in ("NH", "SH", "OR"):
        raise HTTPException(status_code=400, detail="road_type must be one of: NH, SH, OR.")
    if fatality_band is not None and fatality_band not in ("1", "2-3", "4+"):
        raise HTTPException(status_code=400, detail="fatality_band must be one of: 1, 2-3, 4+.")
    if year is not None and year not in (2021, 2022, 2023):
        raise HTTPException(status_code=400, detail="year for primary dataset must be 2021, 2022, or 2023.")

    return CrashFilters(
        state=state,
        road_type=road_type,
        crash_type=crash_type,
        vehicle_1=vehicle_1,
        fatality_band=fatality_band,
        year=year,
        start_date=sd,
        end_date=ed,
        include_2021=include_2021,
        exclude_duplicates=exclude_duplicates,
        exclude_proxy_locations=exclude_proxy_locations,
    )


@router.get("/meta")
def get_meta() -> dict[str, Any]:
    """Return available datasets, filter options, parameter availability, and limitations."""
    audit = store.get_json("phase1_audit.json", from_reports=True)
    primary = store.get_json("analysis_primary.json")
    options = store.get_filter_options()
    return {
        "source": "Combined metadata catalog (datasets remain strictly separate)",
        "years": "Various by dataset (1970-2023; never merged)",
        "record_count": primary["headline"]["all_rows"]["crashes"],
        "limitations": PRIMARY_LIMITATIONS,
        "datasets": [
            {
                "id": "primary",
                "name": "Times of India Reported Fatal Crashes",
                "file": "News Crashes.xlsx",
                "years": PRIMARY_YEARS,
                "records": primary["headline"]["all_rows"]["crashes"],
                "role": "Primary (fatal only; media-reported)",
            },
            {
                "id": "ra2019",
                "name": "Official State/UT Road Accidents & Rates",
                "file": "RA2019_A2.csv",
                "years": "2016-2019",
                "records": 35,
                "role": "Choropleth & rankings (old J&K incl. Ladakh combined; DNH+DD counts only)",
            },
            {
                "id": "national",
                "name": "National Road Accident Totals",
                "file": "Road_Accidents_India.xls",
                "years": "1970, 1980, 1990, 1994-2017",
                "records": 27,
                "role": "Long-term national trend with non-uniform gaps",
            },
            {
                "id": "time_of_day",
                "name": "State x Year x 3-Hour Band",
                "file": "only_road_accidents_data3.csv",
                "years": "2001-2014",
                "records": 490,
                "role": "Time-of-day bands (no separate Telangana; lower than national totals in some years)",
            },
            {
                "id": "monthly_stl",
                "name": "State x Year x Month",
                "file": "only_road_accidents_data_month2.csv",
                "years": "2001-2014",
                "records": 490,
                "role": "Seasonality & STL (no separate Telangana; standardized 2014 state names)",
            },
        ],
        "excluded_and_skipped": {
            "excluded": "accident_prediction_india.csv (inconsistent severity vs fatality counts)",
            "optional_demo_skipped": "indian_roads_dataset.csv (skipped by user decision)",
        },
        "flags": {
            "crashes_2021_flagged": 10,
            "possible_duplicate_groups": 11,
            "possible_duplicate_rows": 22,
            "proxy_location_rows_flagged": primary["proxy_locations_flagged"]["count"],
            "spatial_state_mismatches_flagged": 17,
        },
        "filter_options": options,
        "parameter_availability": audit["parameter_availability_spec"],
    }


@router.get("/summary")
def get_summary(
    state: str | None = None,
    road_type: str | None = None,
    crash_type: str | None = None,
    vehicle_1: str | None = None,
    fatality_band: str | None = None,
    year: int | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    include_2021: bool = True,
    exclude_duplicates: bool = False,
    exclude_proxy_locations: bool = False,
) -> dict[str, Any]:
    """Return headline figures for the filtered primary dataset."""
    filters = _make_filters(
        state, road_type, crash_type, vehicle_1, fatality_band, year,
        start_date, end_date, include_2021, exclude_duplicates, exclude_proxy_locations,
    )
    df = store.query_crashes(filters)
    count = int(len(df))

    if count == 0:
        headline: dict[str, Any] = {
            "crashes": 0,
            "total_killed": 0,
            "total_injured": 0,
            "mean_killed_per_crash": None,
            "median_killed_per_crash": None,
            "max_killed_single_crash": None,
            "flagged_2021_in_view": 0,
            "possible_duplicates_in_view": 0,
            "proxy_locations_in_view": 0,
            "state_mismatches_in_view": 0,
        }
    else:
        killed = df["killed"].astype(float)
        headline = {
            "crashes": count,
            "total_killed": int(killed.sum()),
            "total_injured": int(df["injured"].sum()),
            "mean_killed_per_crash": round(float(killed.mean()), 2),
            "median_killed_per_crash": round(float(killed.median()), 2),
            "max_killed_single_crash": int(killed.max()),
            "flagged_2021_in_view": int(df["is_2021_crash"].sum()),
            "possible_duplicates_in_view": int(df["is_possible_duplicate"].sum()),
            "proxy_locations_in_view": int(df["is_proxy_location"].sum()),
            "state_mismatches_in_view": int((~df["spatial_state_match"]).sum()),
        }

    return {
        "source": PRIMARY_SOURCE,
        "years": PRIMARY_YEARS,
        "record_count": count,
        "limitations": PRIMARY_LIMITATIONS,
        "filters_applied": filters.__dict__,
        "summary": headline,
    }


@router.get("/crashes")
def get_crashes_geojson(
    state: str | None = None,
    road_type: str | None = None,
    crash_type: str | None = None,
    vehicle_1: str | None = None,
    fatality_band: str | None = None,
    year: int | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    include_2021: bool = True,
    exclude_duplicates: bool = False,
    exclude_proxy_locations: bool = False,
    limit: int = Query(default=3000, ge=1, le=5000),
) -> dict[str, Any]:
    """Return filtered primary crash points as a GeoJSON FeatureCollection (EPSG:4326)."""
    filters = _make_filters(
        state, road_type, crash_type, vehicle_1, fatality_band, year,
        start_date, end_date, include_2021, exclude_duplicates, exclude_proxy_locations,
    )
    df = store.query_crashes(filters)
    total_matched = int(len(df))
    df = df.head(limit)

    features = [
        {
            "type": "Feature",
            "geometry": {
                "type": "Point",
                "coordinates": [float(r["longitude"]), float(r["latitude"])],
            },
            "properties": {
                "s_no": int(r["s_no"]),
                "crash_date": str(r["crash_date"]),
                "crash_month": str(r["crash_month"]),
                "crash_weekday": str(r["crash_weekday"]),
                "state": str(r["state"]),
                "spatial_state": str(r["spatial_state"]),
                "spatial_state_match": bool(r["spatial_state_match"]),
                "has_polygon_overlap": bool(r["has_polygon_overlap"]),
                "overlapping_states": (
                    str(r["overlapping_states"])
                    if r["overlapping_states"] is not None
                    and str(r["overlapping_states"]) not in ("nan", "<NA>", "None")
                    else None
                ),
                "location": str(r["location"]),
                "is_million_plus_city": bool(r["is_million_plus_city"]),
                "road_type": str(r["road_type"]),
                "crash_type": str(r["crash_type"]),
                "vehicle_1": str(r["vehicle_1"]),
                "vehicle_object_2": str(r["vehicle_object_2"]),
                "killed": int(r["killed"]),
                "injured": int(r["injured"]),
                "fatality_band": str(r["fatality_band"]),
                "is_2021_crash": bool(r["is_2021_crash"]),
                "is_possible_duplicate": bool(r["is_possible_duplicate"]),
                "is_proxy_location": bool(r["is_proxy_location"]),
                "proxy_location_keyword": (
                    str(r["proxy_location_keyword"])
                    if r["proxy_location_keyword"] is not None
                    and str(r["proxy_location_keyword"]) != "nan"
                    else None
                ),
            },
        }
        for _, r in df.iterrows()
    ]

    return {
        "type": "FeatureCollection",
        "source": PRIMARY_SOURCE,
        "years": PRIMARY_YEARS,
        "record_count": total_matched,
        "returned_count": len(features),
        "crs": "EPSG:4326",
        "limitations": PRIMARY_LIMITATIONS,
        "features": features,
    }


@router.get("/distributions")
def get_distributions(
    state: str | None = None,
    road_type: str | None = None,
    crash_type: str | None = None,
    vehicle_1: str | None = None,
    fatality_band: str | None = None,
    year: int | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    include_2021: bool = True,
    exclude_duplicates: bool = False,
    exclude_proxy_locations: bool = False,
) -> dict[str, Any]:
    """Return CO2 distributions (precomputed when unfiltered, DuckDB-filtered otherwise)."""
    filters = _make_filters(
        state, road_type, crash_type, vehicle_1, fatality_band, year,
        start_date, end_date, include_2021, exclude_duplicates, exclude_proxy_locations,
    )
    is_default = (
        state is None and road_type is None and crash_type is None
        and vehicle_1 is None and fatality_band is None and year is None
        and start_date is None and end_date is None
        and include_2021 and not exclude_duplicates and not exclude_proxy_locations
    )
    if is_default:
        primary = store.get_json("analysis_primary.json")
        return {
            "source": primary["source"],
            "years": primary["date_range"],
            "record_count": primary["headline"]["all_rows"]["crashes"],
            "limitations": primary["limitations"],
            "distributions": primary["distributions"],
        }
    return store.get_distributions_filtered(filters)


@router.get("/trends")
def get_trends(
    dataset: str | None = Query(default=None),
) -> dict[str, Any]:
    """Return strictly separate trend series (never merged across datasets)."""
    primary = store.get_json("analysis_primary.json")
    national = store.get_json("analysis_national_trends.json")
    tod = store.get_json("analysis_time_of_day.json")
    stl = store.get_json("analysis_monthly_stl.json")

    sections: dict[str, dict[str, Any]] = {
        "primary": {
            "source": primary["source"],
            "years": primary["date_range"],
            "record_count": primary["headline"]["all_rows"]["crashes"],
            "limitations": primary["limitations"],
            "monthly_series": primary["monthly_series"],
        },
        "national": {
            "source": national["source"],
            "years": national["years"],
            "record_count": national["record_count"],
            "limitations": [national["chart_rule"], national["missing_2017_note"]],
            "series": national["series"],
        },
        "time_of_day": {
            "source": tod["source"],
            "years": tod["years"],
            "record_count": tod["record_count"],
            "limitations": tod["limitations"],
            "day_vs_night": tod["day_vs_night"],
            "band_totals": tod["band_totals"],
            "yearly_series": tod["yearly_series"],
        },
        "monthly_stl": {
            "source": stl["source"],
            "years": stl["years"],
            "record_count": stl["record_count"],
            "limitations": stl["limitations"],
            "trend_strength": stl["trend_strength"],
            "seasonal_strength": stl["seasonal_strength"],
            "peak_month_by_mean": stl["peak_month_by_mean"],
            "trough_month_by_mean": stl["trough_month_by_mean"],
            "monthly_profile": stl["monthly_profile"],
            "stl_series": stl["stl_series"],
        },
    }

    if dataset is not None:
        if dataset not in sections:
            raise HTTPException(
                status_code=400,
                detail=f"Unknown dataset '{dataset}'. Valid options: {', '.join(sections.keys())}.",
            )
        return sections[dataset]

    return {
        "source": "Multiple separate datasets (never merged into one trend)",
        "years": "Dataset-specific (1970-2023)",
        "record_count": sum(s["record_count"] for s in sections.values()),
        "limitations": [
            "Each key below comes from a separate dataset and time span. Never combine rows across keys into one chart trend."
        ],
        "datasets": sections,
    }


@router.get("/associations")
def get_associations() -> dict[str, Any]:
    """Return CO3 statistical association tests (associations only, never causes)."""
    primary = store.get_json("analysis_primary.json")
    return {
        "source": primary["source"],
        "years": primary["date_range"],
        "record_count": primary["headline"]["all_rows"]["crashes"],
        "limitations": primary["limitations"],
        "associations": primary["associations"],
    }


@router.get("/boundaries")
def get_boundaries() -> dict[str, Any]:
    """Return post-2020 official-outline India state/UT GeoJSON (36 polygons, separate Ladakh)."""
    p3 = store.get_json("phase3_spatial_report.json", from_reports=True)
    geojson = store.get_json("india_states_boundaries.geojson")
    return {
        "source": p3["boundary_source"]["name"],
        "years": "Post-2020 (commit 2022-09-08)",
        "record_count": len(geojson.get("features", [])),
        "crs": "EPSG:4326",
        "limitations": [
            "Simplified at 500 m topology-preserving tolerance for web rendering.",
            "Separates Ladakh and Jammu and Kashmir; merges Dadra and Nagar Haveli and Daman and Diu.",
        ],
        "geojson": geojson,
    }


@router.get("/choropleth")
def get_choropleth(
    metric: Literal[
        "accidents",
        "share",
        "rate_per_lakh_pop",
        "rate_per_10k_veh",
        "rate_per_10k_km",
    ] = "rate_per_lakh_pop",
    year: int = Query(default=2019, ge=2016, le=2019),
    include_geometry: bool = True,
) -> dict[str, Any]:
    """Return official 2016-2019 state-rate choropleth data and GeoJSON (35 polygons)."""
    if metric == "rate_per_10k_km" and year == 2019:
        raise HTTPException(
            status_code=400,
            detail="rate_per_10k_km is available only for 2016, 2017, and 2018(P) in RA2019_A2.csv.",
        )

    meta = store.get_json("analysis_choropleth_ra2019.json")
    field = f"{metric}_{year}p" if (metric == "rate_per_10k_km" and year == 2018) else f"{metric}_{year}"

    payload: dict[str, Any] = {
        "source": meta["source"],
        "years": meta["years"],
        "record_count": meta["feature_count"],
        "selected_metric": metric,
        "selected_year": year,
        "value_field": field,
        "limitations": [
            "Jammu and Kashmir + Ladakh are shown as one combined 2016-2019 area.",
            "Dadra and Nagar Haveli + Daman and Diu are combined using accident counts and shares only; rates are null (never summed or averaged).",
            "Telangana per-lakh population rate is not available in RA2019_A2.csv.",
        ],
        "combined_units_notes": meta["combined_units_notes"],
        "top_10_by_2019_count": meta["top_10_by_2019_count"],
        "top_10_by_2019_rate_per_lakh_pop": meta["top_10_by_2019_rate_per_lakh_pop"],
        "rows": meta["rows"],
    }
    if include_geometry:
        payload["geojson"] = store.get_json("choropleth_ra2019_2016_2019.geojson")
    return payload


@router.get("/hotspots")
def get_hotspots(
    eps_km: float = Query(default=15.0, ge=1.0, le=100.0),
    min_samples: int = Query(default=10, ge=3, le=50),
    exclude_proxy_locations: bool = False,
    exclude_duplicates: bool = False,
    include_2021: bool = True,
) -> dict[str, Any]:
    """Return DBSCAN city-level clusters of reported fatal crashes in EPSG:7755."""
    return store.run_city_clusters(
        eps_km=eps_km,
        min_samples=min_samples,
        exclude_proxy_locations=exclude_proxy_locations,
        exclude_duplicates=exclude_duplicates,
        include_2021=include_2021,
    )


@router.get("/quality")
def get_quality() -> dict[str, Any]:
    """Return before/after cleaning quality report plus audit and spatial summaries."""
    p2 = store.get_json("phase2_quality_report.json", from_reports=True)
    p3 = store.get_json("phase3_spatial_report.json", from_reports=True)
    primary = store.get_json("analysis_primary.json")
    return {
        "source": "Phase 2 quality report + Phase 3 spatial integration report",
        "years": PRIMARY_YEARS,
        "record_count": p2["datasets"]["news_crashes"]["after"]["rows"],
        "limitations": PRIMARY_LIMITATIONS,
        "quality_report": p2,
        "spatial_summary": {
            "boundary_source": p3["boundary_source"],
            "crs": p3["crs"],
            "join_summary": p3["join_summary"],
            "mismatch_pairs": p3["mismatch_pairs"],
            "mismatches": p3["mismatches"],
        },
        "proxy_locations_flagged": primary["proxy_locations_flagged"],
    }


@router.get("/export")
def export_filtered_csv(
    state: str | None = None,
    road_type: str | None = None,
    crash_type: str | None = None,
    vehicle_1: str | None = None,
    fatality_band: str | None = None,
    year: int | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    include_2021: bool = True,
    exclude_duplicates: bool = False,
    exclude_proxy_locations: bool = False,
) -> StreamingResponse:
    """Export filtered primary crash rows as a downloadable CSV."""
    filters = _make_filters(
        state, road_type, crash_type, vehicle_1, fatality_band, year,
        start_date, end_date, include_2021, exclude_duplicates, exclude_proxy_locations,
    )
    df = store.query_crashes(filters)

    export_cols = [
        "s_no", "crash_date", "article_date", "crash_year", "crash_month",
        "crash_weekday", "day_type", "state", "orig_state", "spatial_state",
        "spatial_state_match", "has_polygon_overlap", "overlapping_states", "location", "million_plus_city",
        "is_million_plus_city", "latitude", "longitude", "road_type",
        "crash_type", "vehicle_1", "vehicle_object_2", "killed", "injured",
        "fatality_band", "age_raw", "gender", "is_2021_crash",
        "is_possible_duplicate", "duplicate_group_id", "duplicate_is_extra",
        "is_proxy_location", "proxy_location_keyword", "source_dataset",
    ]
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=export_cols)
    writer.writeheader()
    for _, row in df[export_cols].iterrows():
        writer.writerow({k: ("" if row[k] is None or str(row[k]) == "<NA>" else row[k]) for k in export_cols})

    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={
            "Content-Disposition": 'attachment; filename="road_safety_filtered.csv"',
            "X-Data-Source": PRIMARY_SOURCE,
            "X-Data-Years": PRIMARY_YEARS,
            "X-Record-Count": str(len(df)),
        },
    )


@router.get("/evaluation/pairs")
def get_evaluation_pairs() -> dict[str, Any]:
    """Return data-verified fair Evaluation Lab pairs from evaluation_pairs.json."""
    try:
        return store.get_json("evaluation_pairs.json")
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=503,
            detail="evaluation_pairs.json not found. Run: python -m pipeline.eval_pairs",
        ) from exc


@router.post("/evaluation", response_model=EvaluationResponse)
def post_evaluation(payload: EvaluationSubmission) -> EvaluationResponse:
    """Save one validated participant evaluation response locally (no mock data)."""
    try:
        saved_row, total = store.save_evaluation(payload.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return EvaluationResponse(
        status="saved",
        saved_to="data/processed/evaluations.csv",
        total_responses=total,
        record=saved_row,
    )


@router.get("/evaluation/export")
def export_evaluations_csv() -> StreamingResponse:
    """Download saved local evaluations.csv (header-only if no real sessions exist yet)."""
    from backend.services import data_store as ds_module

    eval_path = ds_module.EVALUATIONS_CSV
    if eval_path.is_file():
        content = eval_path.read_text(encoding="utf-8")
        row_count = max(0, len(content.splitlines()) - 1)
    else:
        headers = [
            "submitted_at_utc",
            "participant_id",
            "session_id",
            "task_id",
            "design_variant",
            "presentation_order",
            "response_value",
            "is_correct",
            "elapsed_ms",
            "confidence_rating",
            "notes",
        ]
        content = ",".join(headers) + "\n"
        row_count = 0

    return StreamingResponse(
        iter([content]),
        media_type="text/csv",
        headers={
            "Content-Disposition": 'attachment; filename="evaluations.csv"',
            "X-Record-Count": str(row_count),
        },
    )


@router.get("/morth2025")
def get_morth_2025(
    section: Literal["states", "safety", "time", "monthly", "trends", "cities"] | None = None,
) -> dict[str, Any]:
    """Return verified official MoRTH 'Road Accidents in India 2025' data (never merged with primary)."""
    try:
        payload = store.load_morth_2025()
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=503,
            detail="morth_2025.json not found. Run: python -m pipeline.morth_2025",
        ) from exc

    if section is None:
        return payload

    section_key_map = {
        "states": "states",
        "safety": "safety",
        "time": "time_of_day",
        "monthly": "monthly",
        "trends": "trends",
        "cities": "cities",
    }
    data_key = section_key_map[section]
    section_data = payload[data_key]
    return {
        "source": payload["source"],
        "years": payload["years"],
        "record_count": payload["record_count"][data_key if data_key != "safety" else "safety_factors"]
        if data_key in ("states", "safety", "time_of_day", "monthly")
        else len(section_data),
        "section": section,
        "metadata": payload["metadata"],
        "limitations": payload["limitations"],
        "data": section_data,
        **({"reporting_bias_benchmark": payload["reporting_bias_benchmark"]} if section == "cities" else {}),
    }
