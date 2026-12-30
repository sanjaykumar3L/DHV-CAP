"""Read-only data access layer backed by DuckDB and precomputed Phase 1-4 artifacts.

No cleaning, spatial joins, or external API calls are run per request.
"""

from __future__ import annotations

import csv
import json
import threading
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import duckdb
import geopandas as gpd
import numpy as np
import pandas as pd
from sklearn.cluster import DBSCAN

from pipeline.analyse import (
    HOTSPOT_MISMATCH_EXCLUDE_KM,
    METRIC_CRS,
    MONTH_ORDER,
    WEEKDAY_ORDER,
    match_proxy_location_keyword,
)

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PROCESSED_DIR = PROJECT_ROOT / "data" / "processed"
REPORTS_DIR = PROJECT_ROOT / "reports"
EVALUATIONS_CSV = PROCESSED_DIR / "evaluations.csv"

PRIMARY_SOURCE = "News Crashes.xlsx (Times of India media reports, fatal crashes only)"
PRIMARY_YEARS = "2021-12-30 to 2023-12-30"
PRIMARY_LIMITATIONS = [
    "Every crash is fatal; fatality_band (1, 2-3, 4+) measures magnitude, not severity class.",
    "Shaped by Times of India media coverage; not a census of all Indian road crashes.",
    "2021 contains only 10 crashes (Dec 30-31); Dec 2023 ends on Dec 30.",
    "Time of day, junction type, lighting, and weather are not available in this dataset.",
    "Coordinate precision is not verified (10-14 decimal pin-drop geocoding, not GPS surveys); 29 rows mention hospital, medical college, AIIMS, or police station (flagged, not deleted).",
    "21 coordinates lie strictly outside their stated state polygon (17 assigned to a different state polygon, kept unchanged; 4 coastal/bridge nearest-polygon fallbacks). 1 overlap (s_no=213, Yanam-Yedurlanka Bridge) is flagged.",
]


@dataclass
class CrashFilters:
    """Validated query filters applied only to the primary dataset."""

    state: str | None = None
    road_type: str | None = None
    crash_type: str | None = None
    vehicle_1: str | None = None
    fatality_band: str | None = None
    year: int | None = None
    start_date: str | None = None
    end_date: str | None = None
    include_2021: bool = True
    exclude_duplicates: bool = False
    exclude_proxy_locations: bool = False


def _load_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


class DataStore:
    """In-memory handle over DuckDB + cached precomputed JSON/GeoJSON outputs."""

    def __init__(self, processed_dir: Path = PROCESSED_DIR, reports_dir: Path = REPORTS_DIR) -> None:
        self.processed_dir = processed_dir
        self.reports_dir = reports_dir
        self._json_cache: dict[str, dict[str, Any]] = {}
        self._con: duckdb.DuckDBPyConnection | None = None
        self._init_lock = threading.Lock()
        self._eval_lock = threading.Lock()
        self._primary_gdf_metric: gpd.GeoDataFrame | None = None

    def get_json(self, filename: str, from_reports: bool = False) -> dict[str, Any]:
        key = f"{'r' if from_reports else 'p'}:{filename}"
        if key not in self._json_cache:
            base = self.reports_dir if from_reports else self.processed_dir
            self._json_cache[key] = _load_json(base / filename)
        return self._json_cache[key]

    def load_morth_2025(self) -> dict[str, Any]:
        """Load precomputed official MoRTH 2025 JSON (strictly separate from primary data)."""
        return self.get_json("morth_2025.json")

    def _ensure_duckdb(self) -> duckdb.DuckDBPyConnection:
        """Load cleaned primary GeoParquet once into an in-memory DuckDB table (thread-safe)."""
        if self._con is not None:
            return self._con

        with self._init_lock:
            if self._con is not None:
                return self._con

            gdf = gpd.read_parquet(self.processed_dir / "news_crashes_spatial.parquet")
            df = pd.DataFrame(gdf.drop(columns=["geometry"]))
            df["proxy_location_keyword"] = df["location"].apply(match_proxy_location_keyword)
            df["is_proxy_location"] = df["proxy_location_keyword"].notna()

            # Precompute metric coordinates (EPSG:7755) for fast DBSCAN requests.
            metric = gdf.to_crs(METRIC_CRS)
            df["x_m"] = metric.geometry.x.astype("float64").values
            df["y_m"] = metric.geometry.y.astype("float64").values

            # Flag >25 km non-Ladakh mismatches for city-level clustering exclusion rule.
            is_mismatch = ~df["spatial_state_match"]
            is_jk_to_ladakh = (
                is_mismatch
                & (df["state"] == "Jammu and Kashmir")
                & (df["spatial_state"] == "Ladakh")
            )
            df["is_jk_to_ladakh_explained"] = is_jk_to_ladakh
            df["excluded_from_clusters"] = (
                is_mismatch
                & (~is_jk_to_ladakh)
                & (df["distance_to_stated_state_m"] > HOTSPOT_MISMATCH_EXCLUDE_KM * 1000.0)
            )

            con = duckdb.connect(":memory:")
            con.register("crashes_df", df)
            con.execute("CREATE TABLE crashes AS SELECT * FROM crashes_df")
            con.unregister("crashes_df")
            self._con = con
            return con

    def _query_df(self, sql: str, params: list[Any] | None = None) -> pd.DataFrame:
        """Execute a read query on a per-call DuckDB cursor (safe for parallel HTTP calls)."""
        con = self._ensure_duckdb()
        cur = con.cursor()
        try:
            return cur.execute(sql, params or []).df()
        finally:
            cur.close()

    def _build_where(self, filters: CrashFilters) -> tuple[str, list[Any]]:
        clauses: list[str] = []
        params: list[Any] = []

        if filters.state:
            clauses.append("state = ?")
            params.append(filters.state)
        if filters.road_type:
            clauses.append("road_type = ?")
            params.append(filters.road_type)
        if filters.crash_type:
            clauses.append("crash_type = ?")
            params.append(filters.crash_type)
        if filters.vehicle_1:
            clauses.append("vehicle_1 = ?")
            params.append(filters.vehicle_1)
        if filters.fatality_band:
            clauses.append("fatality_band = ?")
            params.append(filters.fatality_band)
        if filters.year is not None:
            clauses.append("crash_year = ?")
            params.append(filters.year)
        if filters.start_date:
            clauses.append("crash_date >= ?")
            params.append(filters.start_date)
        if filters.end_date:
            clauses.append("crash_date <= ?")
            params.append(filters.end_date)
        if not filters.include_2021:
            clauses.append("NOT is_2021_crash")
        if filters.exclude_duplicates:
            clauses.append("NOT duplicate_is_extra")
        if filters.exclude_proxy_locations:
            clauses.append("NOT is_proxy_location")

        if not clauses:
            return "", []
        return " WHERE " + " AND ".join(clauses), params

    def query_crashes(self, filters: CrashFilters) -> pd.DataFrame:
        where_sql, params = self._build_where(filters)
        return self._query_df(f"SELECT * FROM crashes{where_sql} ORDER BY s_no", params)

    def get_filter_options(self) -> dict[str, Any]:
        con = self._ensure_duckdb()
        cur = con.cursor()
        try:
            def _distinct(col: str) -> list[str]:
                rows = cur.execute(
                    f"SELECT DISTINCT {col} FROM crashes WHERE {col} IS NOT NULL ORDER BY {col}"
                ).fetchall()
                return [str(r[0]) for r in rows]

            years = [
                int(r[0])
                for r in cur.execute(
                    "SELECT DISTINCT crash_year FROM crashes ORDER BY crash_year"
                ).fetchall()
            ]
            min_date, max_date = cur.execute(
                "SELECT MIN(crash_date), MAX(crash_date) FROM crashes"
            ).fetchone()
            return {
                "states": _distinct("state"),
                "road_types": _distinct("road_type"),
                "crash_types": _distinct("crash_type"),
                "vehicle_1": _distinct("vehicle_1"),
                "fatality_bands": ["1", "2-3", "4+"],
                "years": years,
                "min_date": str(min_date),
                "max_date": str(max_date),
            }
        finally:
            cur.close()

    def get_distributions_filtered(self, filters: CrashFilters) -> dict[str, Any]:
        """Compute CO2 distributions for a filtered primary subset via DuckDB."""
        df = self.query_crashes(filters)
        total = int(len(df))

        def _vc(col: str, order: list[str] | None = None) -> list[dict[str, Any]]:
            if total == 0:
                return []
            counts = df[col].astype("string").fillna("(not available)").value_counts()
            if order:
                items = [(k, int(counts.get(k, 0))) for k in order if k in counts.index]
            else:
                items = [(str(k), int(v)) for k, v in counts.items()]
            return [
                {
                    "label": label,
                    "count": count,
                    "share_pct": round((count / total) * 100.0, 2),
                }
                for label, count in items
            ]

        if total == 0:
            return {
                "source": PRIMARY_SOURCE,
                "years": PRIMARY_YEARS,
                "record_count": 0,
                "limitations": PRIMARY_LIMITATIONS,
                "distributions": {},
            }

        k_clipped = df["killed"].astype(int).apply(lambda k: str(k) if k <= 9 else "10+")
        city_labels = df["is_million_plus_city"].map(
            {True: "Million-plus cities", False: "All other places"}
        )

        return {
            "source": PRIMARY_SOURCE,
            "years": PRIMARY_YEARS,
            "record_count": total,
            "limitations": PRIMARY_LIMITATIONS,
            "distributions": {
                "fatality_band": _vc("fatality_band", ["1", "2-3", "4+"]),
                "killed_histogram": [
                    {
                        "label": lbl,
                        "count": int((k_clipped == lbl).sum()),
                        "share_pct": round((int((k_clipped == lbl).sum()) / total) * 100.0, 2),
                    }
                    for lbl in [str(i) for i in range(1, 10)] + ["10+"]
                    if int((k_clipped == lbl).sum()) > 0
                ],
                "road_type": _vc("road_type", ["OR", "NH", "SH"]),
                "crash_type": _vc("crash_type"),
                "vehicle_1": _vc("vehicle_1"),
                "vehicle_object_2_top12": _vc("vehicle_object_2")[:12],
                "gender": _vc("gender"),
                "million_plus_city_flag": [
                    {
                        "label": lbl,
                        "count": int((city_labels == lbl).sum()),
                        "share_pct": round((int((city_labels == lbl).sum()) / total) * 100.0, 2),
                    }
                    for lbl in ["Million-plus cities", "All other places"]
                    if int((city_labels == lbl).sum()) > 0
                ],
                "state_top15": _vc("state")[:15],
                "crash_weekday": _vc("crash_weekday", WEEKDAY_ORDER),
                "day_type": _vc("day_type", ["Weekday", "Weekend"]),
                "crash_month_all_years": _vc("crash_month", MONTH_ORDER),
            },
        }

    def run_city_clusters(
        self,
        eps_km: float,
        min_samples: int,
        exclude_proxy_locations: bool = False,
        exclude_duplicates: bool = False,
        include_2021: bool = True,
    ) -> dict[str, Any]:
        """Compute DBSCAN city-level clusters of reported fatal crashes in EPSG:7755."""
        clauses = ["NOT excluded_from_clusters"]
        if exclude_proxy_locations:
            clauses.append("NOT is_proxy_location")
        if exclude_duplicates:
            clauses.append("NOT duplicate_is_extra")
        if not include_2021:
            clauses.append("NOT is_2021_crash")

        where_sql = " WHERE " + " AND ".join(clauses)
        df = self._query_df(f"SELECT * FROM crashes{where_sql} ORDER BY s_no")

        excluded_rows = self._query_df(
            "SELECT s_no, crash_date, state AS stated_state, spatial_state, location, "
            "ROUND(distance_to_stated_state_m / 1000.0, 2) AS distance_to_stated_state_km "
            "FROM crashes WHERE excluded_from_clusters ORDER BY distance_to_stated_state_m DESC"
        )

        explained_count = int(
            self._query_df(
                "SELECT COUNT(*) AS n FROM crashes WHERE is_jk_to_ladakh_explained"
            )["n"].iloc[0]
        )
        proxy_count_all = int(
            self._query_df(
                "SELECT COUNT(*) AS n FROM crashes WHERE is_proxy_location"
            )["n"].iloc[0]
        )

        if len(df) == 0:
            clusters: list[dict[str, Any]] = []
            clustered_count = 0
            noise_count = 0
        else:
            coords_m = np.column_stack([df["x_m"].values, df["y_m"].values])
            labels = DBSCAN(
                eps=eps_km * 1000.0,
                min_samples=min_samples,
                metric="euclidean",
            ).fit_predict(coords_m)
            df["cluster_id"] = labels.astype(int)
            clustered_count = int((df["cluster_id"] >= 0).sum())
            noise_count = int((df["cluster_id"] == -1).sum())

            clusters = []
            for cid, grp in df.loc[df["cluster_id"] >= 0].groupby("cluster_id"):
                clusters.append(
                    {
                        "cluster_id": int(cid),
                        "crashes": int(len(grp)),
                        "killed": int(grp["killed"].sum()),
                        "injured": int(grp["injured"].sum()),
                        "proxy_locations_in_cluster": int(grp["is_proxy_location"].sum()),
                        "centroid_lat": round(float(grp["latitude"].mean()), 4),
                        "centroid_lon": round(float(grp["longitude"].mean()), 4),
                        "dominant_spatial_state": str(grp["spatial_state"].mode().iloc[0]),
                        "most_common_location": str(grp["location"].mode().iloc[0]),
                    }
                )
            clusters.sort(key=lambda r: r["crashes"], reverse=True)

        precomputed = self.get_json("analysis_hotspots.json")
        grid_key = "without_proxy_locations" if exclude_proxy_locations else "with_proxy_locations"

        return {
            "title": "City-level clusters of reported fatal crashes (DBSCAN)",
            "source": f"{PRIMARY_SOURCE} — metric CRS {METRIC_CRS}",
            "years": PRIMARY_YEARS,
            "record_count": int(len(df)),
            "limitations": [
                precomputed["caveat"],
                f"{int(len(excluded_rows))} non-Ladakh spatial mismatches > 25 km excluded for manual check.",
                f"{explained_count} Jammu and Kashmir -> Ladakh rows retained as explained post-2019 boundary change.",
            ],
            "params": {
                "eps_km": eps_km,
                "min_samples": min_samples,
                "exclude_proxy_locations": exclude_proxy_locations,
                "exclude_duplicates": exclude_duplicates,
                "include_2021": include_2021,
            },
            "explained_boundary_changes_kept": explained_count,
            "excluded_mismatch_count": int(len(excluded_rows)),
            "excluded_for_manual_check": excluded_rows.to_dict(orient="records"),
            "proxy_locations_in_dataset": proxy_count_all,
            "cluster_count": len(clusters),
            "clustered_crashes": clustered_count,
            "noise_crashes": noise_count,
            "clusters": clusters,
            "sensitivity_grid": precomputed[grid_key]["sensitivity_grid"],
        }

    def save_evaluation(self, record: dict[str, Any]) -> tuple[dict[str, Any], int]:
        """Append one validated participant evaluation response to local CSV (thread-safe, deduped)."""
        row = {
            "submitted_at_utc": datetime.now(timezone.utc).isoformat(),
            **record,
        }
        fieldnames = list(row.keys())
        dedupe_key = (
            str(record.get("session_id", "")),
            str(record.get("task_id", "")),
            str(record.get("design_variant", "")),
        )

        with self._eval_lock:
            EVALUATIONS_CSV.parent.mkdir(parents=True, exist_ok=True)
            file_exists = EVALUATIONS_CSV.is_file()
            existing_count = 0

            if file_exists:
                with EVALUATIONS_CSV.open("r", newline="", encoding="utf-8") as f:
                    for existing in csv.DictReader(f):
                        existing_count += 1
                        existing_key = (
                            str(existing.get("session_id", "")),
                            str(existing.get("task_id", "")),
                            str(existing.get("design_variant", "")),
                        )
                        if existing_key == dedupe_key:
                            raise ValueError(
                                "Duplicate evaluation submission for this session, task, and design variant."
                            )

            with EVALUATIONS_CSV.open("a", newline="", encoding="utf-8") as f:
                writer = csv.DictWriter(f, fieldnames=fieldnames)
                if not file_exists or existing_count == 0 and EVALUATIONS_CSV.stat().st_size == 0:
                    writer.writeheader()
                writer.writerow(row)
                f.flush()

            return row, existing_count + 1


store = DataStore()
