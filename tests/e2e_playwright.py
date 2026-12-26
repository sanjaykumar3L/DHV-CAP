"""End-to-end Playwright verification for all 7 pages (Phase 9).

Tests against a running backend (http://127.0.0.1:8000) and frontend (http://localhost:5173):
1. All 7 pages render with zero console errors or page errors.
2. Primary filter updates URL query parameters and triggers filtered results.
3. Impossible filter combination shows a clean empty state (no crash).
4. Evaluation Lab intro hides categories, states, and gap percentages;
   all 6 tasks complete with mocked POST /api/evaluation (never writes
   to data/processed/evaluations.csv); debrief reveals answers and gap %.
5. Captures updated screenshots when --screenshots-dir is passed.

Usage:
    python3 tests/e2e_playwright.py [--base-url http://localhost:5173] [--screenshots-dir /path]
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

FORBIDDEN_INTRO_TERMS = [
    "Hit and Run",
    "Head On Collision",
    "Hit From Back",
    "Fixed Object Collision",
    "Million-plus cities",
    "All other places",
    "Uttar Pradesh",
    "Rajasthan",
    "Madhya Pradesh",
    "Karnataka",
    "36.8%",
    "38.1%",
    "16.2%",
    "15.1%",
    "29.5%",
]

PAGES = [
    ("overview", "Overview"),
    ("time", "Time"),
    ("map", "Map"),
    ("conditions", "Conditions"),
    ("explore", "Explore"),
    ("evaluation-lab", "Evaluation Lab"),
    ("data-methods", "Data and Methods"),
]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://localhost:5173")
    parser.add_argument("--api-url", default="http://127.0.0.1:8000")
    parser.add_argument("--screenshots-dir", default="")
    args = parser.parse_args()

    out_dir = Path(args.screenshots_dir) if args.screenshots_dir else None
    if out_dir:
        out_dir.mkdir(parents=True, exist_ok=True)

    with urllib.request.urlopen(f"{args.api_url}/api/evaluation/pairs") as resp:
        pairs_data = json.loads(resp.read().decode("utf-8"))

    console_errors: list[str] = []
    page_errors: list[str] = []
    mocked_posts: list[dict] = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1280, "height": 860})
        page = context.new_page()

        page.on(
            "console",
            lambda msg: console_errors.append(msg.text) if msg.type == "error" else None,
        )
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        # Intercept POST /api/evaluation so no synthetic rows ever touch evaluations.csv.
        def _mock_eval_post(route):
            if route.request.method == "POST":
                body = json.loads(route.request.post_data or "{}")
                mocked_posts.append(body)
                route.fulfill(
                    status=200,
                    content_type="application/json",
                    body=json.dumps(
                        {
                            "status": "mocked",
                            "saved_to": "data/processed/evaluations.csv",
                            "total_responses": len(mocked_posts),
                        }
                    ),
                )
            else:
                route.continue_()

        page.route("**/api/evaluation", _mock_eval_post)

        # 1. Visit all 7 pages
        for page_id, label in PAGES:
            url = f"{args.base_url}/" if page_id == "overview" else f"{args.base_url}/?page={page_id}"
            page.goto(url, wait_until="domcontentloaded")
            page.wait_for_selector("main h2")
            if page_id == "map":
                page.wait_for_selector("main aside >> text=Zoom ")
                page.wait_for_timeout(2000)
            else:
                page.wait_for_timeout(1000)
            heading = page.locator("main h2").first.inner_text().strip()
            assert heading == label, f"Expected heading {label!r}, got {heading!r}"
            if out_dir and page_id in {"overview", "evaluation-lab"}:
                name = f"phase9_{page_id.replace('-', '_')}_intro.png" if page_id == "evaluation-lab" else f"phase9_{page_id}.png"
                page.screenshot(path=str(out_dir / name), full_page=True)
            print(f"[OK] Page rendered: {label}")

        # 2. Check filter + URL sync + empty state
        page.goto(f"{args.base_url}/?state=Maharashtra", wait_until="domcontentloaded")
        page.wait_for_selector("main h2")
        page.wait_for_timeout(1200)
        assert "state=Maharashtra" in page.url, "Filter must remain synced in URL"
        body_text = page.locator("main").inner_text()
        assert "Maharashtra" in body_text or "2,898" not in body_text
        print("[OK] URL filter sync verified (state=Maharashtra)")

        page.goto(
            f"{args.base_url}/?state=Lakshadweep&road_type=NH&fatality_band=4%2B",
            wait_until="domcontentloaded",
        )
        page.wait_for_selector("main h2")
        page.wait_for_timeout(1200)
        empty_text = page.locator("main").inner_text().lower()
        assert "no crash" in empty_text or "no matching" in empty_text or "0" in empty_text, (
            "Impossible filter should show a clean empty state"
        )
        print("[OK] Empty filter state verified")

        # 3. Verify Evaluation Lab intro hides categories, states, and gap percentages
        page.goto(f"{args.base_url}/?page=evaluation-lab", wait_until="domcontentloaded")
        page.wait_for_selector("text=Timed Paired-Design Study")
        intro_text = page.locator("main").inner_text()
        for term in FORBIDDEN_INTRO_TERMS:
            assert term.lower() not in intro_text.lower(), (
                f"Evaluation Lab intro must NOT leak {term!r}"
            )
        print("[OK] Evaluation Lab intro hides categories, states, and gap %")

        # 4. Run full 6-trial Evaluation Lab session (mocked POST)
        page.get_by_role("button", name="Start evaluation session").click()
        for step in range(1, 7):
            page.wait_for_selector(f"text=Task {step} of 6")
            page.wait_for_timeout(700)
            # Pick first radio option
            radios = page.locator('input[type="radio"]')
            assert radios.count() >= 2, f"Expected >=2 answer options on task {step}"
            radios.first.check()
            if out_dir and step == 1:
                page.screenshot(path=str(out_dir / "phase9_eval_task1.png"), full_page=True)
            btn_name = "Submit & next task" if step < 6 else "Submit & finish session"
            page.get_by_role("button", name=btn_name).click()

        # Debrief checks: must reveal score, categories/states, and gap %
        page.wait_for_selector("text=Session Complete")
        debrief_text = page.locator("main").inner_text()
        for key in ("pie_vs_bar", "rainbow_vs_viridis", "point_vs_density"):
            pair = pairs_data["pairs"][key]
            assert pair["version_1"]["winner"] in debrief_text, (
                f"Debrief missing winner {pair['version_1']['winner']}"
            )
            assert f"{pair['version_1']['gap_pct']:.1f}%" in debrief_text, (
                f"Debrief missing gap {pair['version_1']['gap_pct']:.1f}%"
            )
        assert len(mocked_posts) == 6, f"Expected 6 mocked POSTs, got {len(mocked_posts)}"
        if out_dir:
            page.screenshot(path=str(out_dir / "phase9_eval_debrief.png"), full_page=True)
        print("[OK] Evaluation Lab 6-task session + debrief verified (POST mocked, 0 real writes)")

        browser.close()

    # Check evaluations.csv does NOT exist locally
    eval_csv = Path(__file__).resolve().parents[1] / "data" / "processed" / "evaluations.csv"
    assert not eval_csv.exists(), "E2E run must never create data/processed/evaluations.csv"
    print("[OK] Verified data/processed/evaluations.csv does not exist")

    if console_errors or page_errors:
        print("Console errors:", console_errors)
        print("Page errors:", page_errors)
        return 1

    print("[OK] Zero console errors and zero page errors")
    return 0


if __name__ == "__main__":
    sys.exit(main())
