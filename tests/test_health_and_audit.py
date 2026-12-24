"""Phase 0 and Phase 1 smoke tests."""

from pathlib import Path

from fastapi.testclient import TestClient

from backend.main import app
from pipeline.audit import format_markdown_report, run_audit

client = TestClient(app)


def test_health_endpoint_ok():
    response = client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert "raw_files_found" in body
    assert isinstance(body["raw_files_count"], int)


def test_audit_reports_missing_files_without_inventing_data(tmp_path: Path):
    report = run_audit(tmp_path)
    assert report["expected_files_count"] == 8
    assert report["found_files_count"] == 0
    assert report["missing_files_count"] == 8
    assert all(entry["status"] == "not available" for entry in report["files"])

    md = format_markdown_report(report)
    assert "No expected dataset files are currently present" in md
    assert "not available" in md.lower()


def test_audit_flags_excluded_file_without_loading(tmp_path: Path):
    excluded = tmp_path / "accident_prediction_india.csv"
    excluded.write_text("bad,data\n1,2\n", encoding="utf-8")

    report = run_audit(tmp_path)
    entry = next(f for f in report["files"] if f["filename"] == "accident_prediction_india.csv")
    assert entry["present"] is True
    assert "excluded" in entry["status"]
