"""Unit and API tests for the shared backend geocoding proxy (/api/geocode).

All tests use mocked fetchers, fake clocks, and fake sleepers — zero live
requests are sent to public Nominatim.
"""

from __future__ import annotations

import threading
from concurrent.futures import ThreadPoolExecutor
from typing import Any
from unittest.mock import patch

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.main import create_app
from backend.services.geocoding import (
    GeocodeProxyService,
    GeocodeServiceError,
    normalize_india_highway_query,
)


class _FakeClock:
    """Thread-safe deterministic monotonic clock with sleep recording."""

    def __init__(self, start: float = 100.0) -> None:
        self._lock = threading.Lock()
        self.now = start
        self.sleeps: list[float] = []

    def __call__(self) -> float:
        with self._lock:
            return self.now

    def sleep(self, seconds: float) -> None:
        with self._lock:
            self.sleeps.append(seconds)
            self.now += seconds


def _json_response(payload: Any, status_code: int = 200) -> httpx.Response:
    return httpx.Response(status_code=status_code, json=payload)


def _sample_place(name: str = "New Delhi", lat: str = "28.6139", lon: str = "77.2090") -> list[dict[str, Any]]:
    return [
        {
            "place_id": 101,
            "name": name,
            "display_name": f"{name}, India",
            "lat": lat,
            "lon": lon,
            "type": "city",
            "category": "boundary",
        }
    ]


def test_normalize_india_highway_query() -> None:
    assert normalize_india_highway_query("NH 44 Nagpur") == "NH44 Nagpur"
    assert normalize_india_highway_query("sh-49 chennai") == "SH49 chennai"
    assert normalize_india_highway_query("ne 1 vadodara") == "NE1 vadodara"
    assert normalize_india_highway_query("NH 44A Kochi") == "NH44A Kochi"
    assert normalize_india_highway_query("  Marine Drive Mumbai  ") == "Marine Drive Mumbai"


def test_validation_rejects_short_and_long_queries() -> None:
    calls = 0

    def fake_fetch(*_args: Any) -> httpx.Response:
        nonlocal calls
        calls += 1
        return _json_response([])

    svc = GeocodeProxyService(fetcher=fake_fetch)

    with pytest.raises(GeocodeServiceError) as exc_short:
        svc.search_india("ab")
    assert exc_short.value.status_code == 400

    with pytest.raises(GeocodeServiceError) as exc_blank:
        svc.search_india("   ")
    assert exc_blank.value.status_code == 400

    with pytest.raises(GeocodeServiceError) as exc_long:
        svc.search_india("a" * 161)
    assert exc_long.value.status_code == 400

    assert calls == 0


def test_upstream_headers_params_and_cache_hit() -> None:
    captured: list[tuple[str, dict[str, Any], dict[str, str], float]] = []
    clock = _FakeClock()

    def fake_fetch(url: str, params: dict[str, Any], headers: dict[str, str], timeout_s: float) -> httpx.Response:
        captured.append((url, params, headers, timeout_s))
        return _json_response(_sample_place("NH44", "21.05", "79.05"))

    svc = GeocodeProxyService(
        user_agent="DHV-CAP-Test/1.0 (+https://example.org/dhv-cap)",
        clock=clock,
        sleeper=clock.sleep,
        fetcher=fake_fetch,
    )

    first = svc.search_india("NH 44 Nagpur")
    assert first["cached"] is False
    assert first["provider"] == "nominatim"
    assert "OpenStreetMap" in first["attribution"]
    assert first["query"] == "NH44 Nagpur"
    assert len(first["results"]) == 1

    # Spaced vs unspaced highway query shares the same cache entry.
    second = svc.search_india("nh44 nagpur")
    assert second["cached"] is True
    assert second["results"] == first["results"]
    assert len(captured) == 1

    url, params, headers, _timeout = captured[0]
    assert "nominatim.openstreetmap.org" in url
    assert params["countrycodes"] == "in"
    assert params["format"] == "jsonv2"
    assert params["q"] == "NH44 Nagpur"
    assert headers["User-Agent"] == "DHV-CAP-Test/1.0 (+https://example.org/dhv-cap)"


def test_cache_expires_after_ttl() -> None:
    calls = 0
    clock = _FakeClock()

    def fake_fetch(*_args: Any) -> httpx.Response:
        nonlocal calls
        calls += 1
        return _json_response(_sample_place("Kochi", "9.9312", "76.2673"))

    svc = GeocodeProxyService(
        cache_ttl_s=60.0,
        clock=clock,
        sleeper=clock.sleep,
        fetcher=fake_fetch,
    )

    assert svc.search_india("Kochi")["cached"] is False
    clock.now += 59.0
    assert svc.search_india("Kochi")["cached"] is True
    clock.now += 2.0
    assert svc.search_india("Kochi")["cached"] is False
    assert calls == 2


def test_rate_limiter_enforces_minimum_interval_and_floor() -> None:
    clock = _FakeClock()
    request_times: list[float] = []

    def fake_fetch(*_args: Any) -> httpx.Response:
        request_times.append(clock())
        return _json_response(_sample_place())

    # Attempting to pass < 1.0 must be clamped up to 1.0s to protect Nominatim.
    svc = GeocodeProxyService(
        min_interval_s=0.1,
        clock=clock,
        sleeper=clock.sleep,
        fetcher=fake_fetch,
    )
    assert svc.min_interval_s == 1.0

    svc.search_india("Mumbai")
    clock.now += 0.25
    svc.search_india("Kolkata")
    clock.now += 1.5
    svc.search_india("Chennai")

    assert len(request_times) == 3
    assert pytest.approx(request_times[1] - request_times[0], abs=1e-6) == 1.0
    assert pytest.approx(clock.sleeps[0], abs=1e-6) == 0.75
    # Third request was already >= 1.0s after second, so no extra sleep needed.
    assert len(clock.sleeps) == 1


def test_concurrent_identical_requests_coalesce_to_one_upstream_call() -> None:
    started = threading.Event()
    release = threading.Event()
    calls = 0
    call_lock = threading.Lock()

    def fake_fetch(*_args: Any) -> httpx.Response:
        nonlocal calls
        with call_lock:
            calls += 1
        started.set()
        release.wait(timeout=5.0)
        return _json_response(_sample_place("Bengaluru", "12.9716", "77.5946"))

    svc = GeocodeProxyService(fetcher=fake_fetch)

    with ThreadPoolExecutor(max_workers=4) as pool:
        f_owner = pool.submit(svc.search_india, "Bengaluru")
        assert started.wait(timeout=2.0)
        f_waiters = [pool.submit(svc.search_india, "bengaluru") for _ in range(3)]
        # Give waiter threads a brief window to enqueue on the in-flight lookup.
        threading.Event().wait(0.05)
        release.set()
        results = [f.result(timeout=5.0) for f in [f_owner, *f_waiters]]

    assert calls == 1
    assert sum(1 for r in results if not r["cached"]) == 1
    assert sum(1 for r in results if r["cached"]) == 3
    assert all(r["results"][0]["name"] == "Bengaluru" for r in results)


def test_concurrent_failed_requests_propagate_exact_error_to_waiters() -> None:
    started = threading.Event()
    release = threading.Event()
    calls = 0
    call_lock = threading.Lock()

    def fake_fetch(*_args: Any) -> httpx.Response:
        nonlocal calls
        with call_lock:
            calls += 1
        started.set()
        release.wait(timeout=5.0)
        return httpx.Response(status_code=429, text="Too many requests")

    svc = GeocodeProxyService(fetcher=fake_fetch)

    with ThreadPoolExecutor(max_workers=3) as pool:
        f_owner = pool.submit(svc.search_india, "Guwahati")
        assert started.wait(timeout=2.0)
        f_waiters = [pool.submit(svc.search_india, "guwahati") for _ in range(2)]
        threading.Event().wait(0.05)
        release.set()
        errors: list[GeocodeServiceError] = []
        for f in [f_owner, *f_waiters]:
            with pytest.raises(GeocodeServiceError) as exc:
                f.result(timeout=5.0)
            errors.append(exc.value)

    assert calls == 1
    assert all(err.status_code == 429 for err in errors)


@pytest.mark.parametrize(
    ("fake_behavior", "expected_status"),
    [
        (lambda *_: httpx.Response(status_code=429), 429),
        (lambda *_: httpx.Response(status_code=629), 502),
        (lambda *_: httpx.Response(status_code=503), 502),
        (lambda *_: httpx.Response(status_code=200, content=b"not-json"), 502),
        (lambda *_: httpx.Response(status_code=200, json={"error": "bad"}), 502),
        (lambda *_: (_ for _ in ()).throw(httpx.ReadTimeout("timeout")), 504),
        (lambda *_: (_ for _ in ()).throw(httpx.ConnectError("offline")), 503),
    ],
)
def test_upstream_errors_map_cleanly_and_are_not_cached(
    fake_behavior: Any,
    expected_status: int,
) -> None:
    calls = 0
    clock = _FakeClock()

    def wrapper(*args: Any) -> httpx.Response:
        nonlocal calls
        calls += 1
        return fake_behavior(*args)

    svc = GeocodeProxyService(clock=clock, sleeper=clock.sleep, fetcher=wrapper)

    with pytest.raises(GeocodeServiceError) as first_err:
        svc.search_india("Port Blair")
    assert first_err.value.status_code == expected_status

    # Error responses must not be cached; second attempt calls upstream again.
    with pytest.raises(GeocodeServiceError) as second_err:
        svc.search_india("Port Blair")
    assert second_err.value.status_code == expected_status
    assert calls == 2


def test_custom_provider_url_reflected_in_metadata() -> None:
    svc = GeocodeProxyService(
        api_url="https://geocoder.internal.example/search",
        fetcher=lambda *_: _json_response(_sample_place("Leh", "34.1526", "77.5771")),
    )
    res = svc.search_india("Leh")
    assert res["provider"] == "configured"
    assert res["results"][0]["name"] == "Leh"


def test_api_geocode_endpoint_success_and_errors() -> None:
    app = create_app()
    client = TestClient(app)

    with patch("backend.routers.geocode.geocode_service") as mock_service:
        mock_service.search_india.return_value = {
            "query": "Kavaratti",
            "provider": "nominatim",
            "cached": False,
            "results": _sample_place("Kavaratti", "10.5667", "72.6417"),
            "attribution": "Data © OpenStreetMap contributors (Nominatim)",
        }
        res = client.get("/api/geocode", params={"q": "Kavaratti"})
        assert res.status_code == 200
        body = res.json()
        assert body["query"] == "Kavaratti"
        assert body["results"][0]["name"] == "Kavaratti"
        mock_service.search_india.assert_called_once_with("Kavaratti")

        mock_service.search_india.side_effect = GeocodeServiceError(503, "Geocoding service unreachable.")
        err_res = client.get("/api/geocode", params={"q": "Tawang"})
        assert err_res.status_code == 503
        assert err_res.json()["detail"] == "Geocoding service unreachable."
