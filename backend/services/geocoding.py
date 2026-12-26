"""Shared backend geocoding proxy with centralized rate limiting, caching, and deduplication.

Designed for compliance with the OSMF Nominatim Usage Policy:
- Explicit identifying User-Agent header (cannot be set by browser fetch()).
- Absolute maximum of 1 upstream request per second within this backend process
  (default min interval 1.1s). Note: multi-worker/multi-replica deployments must
  run a shared rate limiter/cache (e.g., Redis) or a dedicated geocoder.
- In-memory bounded TTL cache to avoid repeating identical queries.
- In-flight request coalescing so concurrent identical queries hit upstream once.
- Configurable upstream URL via GEOCODING_API_URL so the provider can be switched
  without modifying application code.
"""

from __future__ import annotations

import os
import re
import threading
import time
from collections import OrderedDict
from collections.abc import Callable
from typing import Any

import httpx

DEFAULT_GEOCODING_API_URL = "https://nominatim.openstreetmap.org/search"
DEFAULT_GEOCODING_USER_AGENT = (
    "DHV-CAP-IndiaRoadSafetyAnalytics/1.0 (+https://github.com/sanjaykumar3L/DHV-CAP)"
)
DEFAULT_MIN_INTERVAL_S = 1.1
DEFAULT_TIMEOUT_S = 8.0
DEFAULT_CACHE_TTL_S = 86400.0
DEFAULT_MAX_CACHE_ENTRIES = 512

HIGHWAY_REF_RE = re.compile(r"\b(NH|SH|NE|MDR|AH)[\s-]+(\d+[A-Za-z]?)\b", re.IGNORECASE)


def normalize_india_highway_query(query: str) -> str:
    """Normalize spaced/hyphenated Indian highway codes (e.g., NH 44 -> NH44)."""
    return HIGHWAY_REF_RE.sub(
        lambda m: f"{m.group(1).upper()}{m.group(2).upper()}",
        query.strip(),
    )


class GeocodeServiceError(Exception):
    """Structured error raised when an upstream geocoding request fails."""

    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.message = message


class _InFlightLookup:
    """Mutable outcome holder shared between an owner thread and coalesced waiters."""

    __slots__ = ("event", "data", "error")

    def __init__(self) -> None:
        self.event = threading.Event()
        self.data: list[dict[str, Any]] | None = None
        self.error: GeocodeServiceError | None = None


class GeocodeProxyService:
    """Process-wide rate-limited, cached, deduplicating geocoding proxy."""

    def __init__(
        self,
        *,
        api_url: str | None = None,
        user_agent: str | None = None,
        min_interval_s: float = DEFAULT_MIN_INTERVAL_S,
        timeout_s: float = DEFAULT_TIMEOUT_S,
        cache_ttl_s: float = DEFAULT_CACHE_TTL_S,
        max_cache_entries: int = DEFAULT_MAX_CACHE_ENTRIES,
        clock: Callable[[], float] = time.monotonic,
        sleeper: Callable[[float], None] = time.sleep,
        fetcher: Callable[[str, dict[str, Any], dict[str, str], float], httpx.Response] | None = None,
    ) -> None:
        self.api_url = (api_url or os.getenv("GEOCODING_API_URL") or DEFAULT_GEOCODING_API_URL).strip()
        self.user_agent = (
            user_agent or os.getenv("GEOCODING_USER_AGENT") or DEFAULT_GEOCODING_USER_AGENT
        ).strip()
        self.min_interval_s = max(1.0, float(os.getenv("GEOCODING_MIN_INTERVAL_S", min_interval_s)))
        self.timeout_s = float(os.getenv("GEOCODING_TIMEOUT_S", timeout_s))
        self.cache_ttl_s = max(0.0, float(os.getenv("GEOCODING_CACHE_TTL_S", cache_ttl_s)))
        self.max_cache_entries = max(1, max_cache_entries)
        self._clock = clock
        self._sleeper = sleeper
        self._fetcher = fetcher or self._default_fetch

        self._provider = "nominatim" if "nominatim" in self.api_url.lower() else "configured"
        self._attribution = (
            "Data © OpenStreetMap contributors (Nominatim)"
            if self._provider == "nominatim"
            else "Data © OpenStreetMap contributors"
        )

        self._state_lock = threading.Lock()
        self._rate_lock = threading.Lock()
        self._last_request_at: float | None = None
        self._cache: OrderedDict[str, tuple[float, list[dict[str, Any]]]] = OrderedDict()
        self._in_flight: dict[str, _InFlightLookup] = {}

    @staticmethod
    def _default_fetch(
        url: str,
        params: dict[str, Any],
        headers: dict[str, str],
        timeout_s: float,
    ) -> httpx.Response:
        with httpx.Client(timeout=timeout_s, follow_redirects=False) as client:
            return client.get(url, params=params, headers=headers)

    def _get_cached(self, key: str) -> list[dict[str, Any]] | None:
        if self.cache_ttl_s <= 0:
            return None
        now = self._clock()
        entry = self._cache.get(key)
        if entry is None:
            return None
        expires_at, data = entry
        if expires_at <= now:
            del self._cache[key]
            return None
        self._cache.move_to_end(key)
        return data

    def _set_cached(self, key: str, data: list[dict[str, Any]]) -> None:
        if self.cache_ttl_s <= 0:
            return
        expires_at = self._clock() + self.cache_ttl_s
        self._cache[key] = (expires_at, data)
        self._cache.move_to_end(key)
        while len(self._cache) > self.max_cache_entries:
            self._cache.popitem(last=False)

    def _wait_for_rate_slot(self) -> None:
        with self._rate_lock:
            now = self._clock()
            if self._last_request_at is not None:
                elapsed = now - self._last_request_at
                wait_s = self.min_interval_s - elapsed
                if wait_s > 0:
                    self._sleeper(wait_s)
                    now = self._clock()
            self._last_request_at = now

    def _build_response(self, query: str, results: list[dict[str, Any]], *, cached: bool) -> dict[str, Any]:
        return {
            "query": query,
            "provider": self._provider,
            "cached": cached,
            "results": results,
            "attribution": self._attribution,
        }

    def search_india(self, raw_query: str) -> dict[str, Any]:
        """Search India-scoped places through cache, deduplication, and rate limiter."""
        normalized = normalize_india_highway_query(raw_query)
        if len(normalized) < 3:
            raise GeocodeServiceError(400, "Query must be at least 3 characters.")
        if len(normalized) > 160:
            raise GeocodeServiceError(400, "Query must be 160 characters or fewer.")

        key = normalized.lower()

        with self._state_lock:
            cached = self._get_cached(key)
            if cached is not None:
                return self._build_response(normalized, cached, cached=True)
            lookup = self._in_flight.get(key)
            if lookup is None:
                lookup = _InFlightLookup()
                self._in_flight[key] = lookup
                is_owner = True
            else:
                is_owner = False

        if not is_owner:
            if not lookup.event.wait(timeout=self.timeout_s + self.min_interval_s + 2.0):
                raise GeocodeServiceError(
                    504, "Geocoding request timed out while waiting for an active lookup."
                )
            if lookup.error is not None:
                raise lookup.error
            return self._build_response(normalized, lookup.data or [], cached=True)

        result_data: list[dict[str, Any]] | None = None
        result_error: GeocodeServiceError | None = None
        try:
            self._wait_for_rate_slot()
            params = {
                "format": "jsonv2",
                "countrycodes": "in",
                "addressdetails": 1,
                "limit": 6,
                "q": normalized,
            }
            headers = {
                "User-Agent": self.user_agent,
                "Accept": "application/json",
            }
            res = self._fetcher(self.api_url, params, headers, self.timeout_s)
            if res.status_code == 429:
                result_error = GeocodeServiceError(
                    429, "Geocoding service rate limit reached. Please wait a moment and try again."
                )
            elif res.status_code >= 400:
                result_error = GeocodeServiceError(
                    502, f"Geocoding service unavailable (HTTP {res.status_code})."
                )
            else:
                payload = res.json()
                if not isinstance(payload, list):
                    result_error = GeocodeServiceError(
                        502, "Geocoding service returned an unexpected response format."
                    )
                else:
                    result_data = [item for item in payload if isinstance(item, dict)]
        except httpx.TimeoutException:
            result_error = GeocodeServiceError(504, "Geocoding service timed out. Please try again.")
        except httpx.RequestError:
            result_error = GeocodeServiceError(
                503, "Geocoding service unreachable. Showing local matches."
            )
        except ValueError:
            result_error = GeocodeServiceError(
                502, "Geocoding service returned invalid JSON."
            )
        finally:
            with self._state_lock:
                if result_data is not None:
                    self._set_cached(key, result_data)
                lookup.data = result_data
                lookup.error = result_error
                lookup.event.set()
                # Remove entry cleanly only if this thread still owns it.
                if self._in_flight.get(key) is lookup:
                    del self._in_flight[key]

        if result_error is not None:
            raise result_error

        return self._build_response(normalized, result_data or [], cached=False)


geocode_service = GeocodeProxyService()
