"""Tests for cloud deployment configuration (FastAPI CORS allow-list)."""

from fastapi.testclient import TestClient

from backend.main import DEFAULT_CORS_ORIGINS, create_app, parse_allowed_origins


def test_parse_allowed_origins_defaults_and_sanitization() -> None:
    assert parse_allowed_origins(None) == DEFAULT_CORS_ORIGINS
    assert parse_allowed_origins("") == DEFAULT_CORS_ORIGINS
    assert parse_allowed_origins(" , * , ") == DEFAULT_CORS_ORIGINS

    parsed = parse_allowed_origins(
        " https://app.example.com/ , *, http://localhost:5173, https://staging.example.com "
    )
    assert parsed == [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "https://app.example.com",
        "https://staging.example.com",
    ]


def test_cors_preflight_allows_configured_and_blocks_disallowed_origins() -> None:
    app = create_app(cors_origins="https://demo.cloudpreview.example/")
    client = TestClient(app)

    # Explicitly configured cloud origin succeeds without credentials.
    ok_res = client.options(
        "/api/health",
        headers={
            "Origin": "https://demo.cloudpreview.example",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert ok_res.status_code == 200
    assert ok_res.headers.get("access-control-allow-origin") == "https://demo.cloudpreview.example"
    assert "access-control-allow-credentials" not in ok_res.headers

    # Localhost dev default remains allowed.
    local_res = client.options(
        "/api/health",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert local_res.status_code == 200
    assert local_res.headers.get("access-control-allow-origin") == "http://localhost:5173"

    # Unlisted external origin is rejected.
    bad_res = client.options(
        "/api/health",
        headers={
            "Origin": "https://evil.untrusted.example",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert bad_res.status_code == 400
    assert "access-control-allow-origin" not in bad_res.headers


def test_cors_rejects_wildcard_env_var() -> None:
    app = create_app(cors_origins="*")
    client = TestClient(app)
    res = client.options(
        "/api/health",
        headers={
            "Origin": "https://evil.untrusted.example",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert res.status_code == 400
    assert "access-control-allow-origin" not in res.headers
