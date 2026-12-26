"""Mocked Playwright E2E regression tests for explicit-submit geocoding.

Verifies against a running frontend (http://localhost:5173) with mocked
/api/geocode responses and blocked direct Nominatim requests:
1. Typing into the search box triggers 0 remote geocoding requests.
2. No browser request ever hits nominatim.openstreetmap.org directly.
3. Pressing Enter submits /api/geocode and navigates + drops a pin + popup.
4. Clicking the explicit Search button submits /api/geocode.
5. Re-submitting an already searched query hits client cache (no extra fetch).
6. Failed (HTTP 503) response displays a clean warning without crashing the map.
"""

from __future__ import annotations

import argparse
import json
import sys
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import sync_playwright

MOCK_RESULTS = {
    "india gate new delhi": [
        {
            "place_id": 1,
            "name": "India Gate",
            "display_name": "India Gate, Kartavya Path, New Delhi, Delhi, 110001, India",
            "lat": "28.6129",
            "lon": "77.2295",
            "type": "monument",
            "category": "historic",
        }
    ],
    "marine drive mumbai": [
        {
            "place_id": 2,
            "name": "Marine Drive",
            "display_name": "Marine Drive, Nariman Point, Mumbai, Maharashtra, India",
            "lat": "18.9432",
            "lon": "72.8235",
            "type": "primary",
            "category": "highway",
        }
    ],
}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://localhost:5173")
    args = parser.parse_args()

    direct_nominatim_calls: list[str] = []
    proxy_calls: list[str] = []
    console_errors: list[str] = []
    page_errors: list[str] = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1366, "height": 768})
        page = context.new_page()

        page.on(
            "console",
            lambda msg: console_errors.append(msg.text) if msg.type == "error" else None,
        )
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        def _block_direct_nominatim(route):
            direct_nominatim_calls.append(route.request.url)
            route.abort()

        def _mock_proxy(route):
            url = route.request.url
            qs = parse_qs(urlparse(url).query)
            q = (qs.get("q") or [""])[0]
            proxy_calls.append(q)
            if "error" in q.lower() or "outage" in q.lower():
                route.fulfill(
                    status=503,
                    content_type="application/json",
                    body=json.dumps({"detail": "Geocoding service unreachable. Showing local matches."}),
                )
                return
            hits = MOCK_RESULTS.get(q.strip().lower(), [])
            route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps(
                    {
                        "query": q,
                        "provider": "nominatim",
                        "cached": False,
                        "results": hits,
                        "attribution": "Data © OpenStreetMap contributors (Nominatim)",
                    }
                ),
            )

        page.route("**nominatim.openstreetmap.org**", _block_direct_nominatim)
        page.route("**/api/geocode**", _mock_proxy)

        page.goto(f"{args.base_url}/?page=map", wait_until="domcontentloaded")
        page.wait_for_selector("#map-place-search")
        page.wait_for_selector("main aside >> text=Zoom ")

        search_input = page.locator("#map-place-search")
        search_btn = page.get_by_role("button", name="Search location")

        # 1. Typing must NOT trigger any remote request (wait longer than the old 450ms debounce).
        search_input.click()
        search_input.type("India Gate New Delhi", delay=25)
        page.wait_for_timeout(900)
        assert proxy_calls == [], f"Expected 0 proxy calls while typing, got {proxy_calls}"
        assert direct_nominatim_calls == [], f"Direct Nominatim call detected: {direct_nominatim_calls}"
        assert page.get_by_text("Press Enter or click Search for India-wide lookup").is_visible()
        print("[OK] Typing triggered 0 remote geocoding requests")

        # 2. Pressing Enter triggers /api/geocode and displays remote result.
        search_input.press("Enter")
        page.wait_for_selector('ul[aria-label="Search results"] >> text=India Gate')
        assert proxy_calls == ["India Gate New Delhi"], f"Unexpected proxy calls after Enter: {proxy_calls}"
        assert page.get_by_text("Data © OpenStreetMap contributors (Nominatim)").is_visible()
        print("[OK] Pressing Enter triggered /api/geocode")

        # 3. Clicking result navigates map and shows pin + popup.
        page.locator('ul[aria-label="Search results"] button').first.click()
        page.wait_for_timeout(950)
        assert page.locator(".maplibregl-popup-content").is_visible(), "Expected popup after selecting result"
        assert "India Gate" in page.locator(".maplibregl-popup-content").inner_text()
        assert "Zoom 1" in page.locator("main aside").inner_text()
        print("[OK] Selecting search result navigated map and showed popup")

        # 4. Clicking the Search button triggers /api/geocode for a new place.
        search_input.fill("Marine Drive Mumbai")
        page.wait_for_timeout(700)
        assert len(proxy_calls) == 1, f"Filling second query must not auto-search: {proxy_calls}"
        search_btn.click()
        page.wait_for_selector('ul[aria-label="Search results"] >> text=Marine Drive')
        assert proxy_calls == ["India Gate New Delhi", "Marine Drive Mumbai"], (
            f"Unexpected proxy calls after Search button click: {proxy_calls}"
        )
        print("[OK] Clicking Search button triggered /api/geocode")

        # 5. Re-submitting an already-cached query uses client cache (no extra proxy request).
        page.get_by_role("button", name="Clear search").click()
        search_input.fill("India Gate New Delhi")
        search_btn.click()
        page.wait_for_selector('ul[aria-label="Search results"] >> text=India Gate')
        assert len(proxy_calls) == 2, f"Expected client cache hit (2 total calls), got {proxy_calls}"
        print("[OK] Repeat query served from client cache (0 extra requests)")

        # 6. HTTP 503 failure shows clean message without crashing map.
        search_input.fill("Test Outage Place")
        search_btn.click()
        page.wait_for_selector("text=Geocoding service unreachable.")
        assert len(proxy_calls) == 3
        assert page.locator(".maplibregl-canvas").is_visible()
        print("[OK] HTTP 503 handled gracefully without crashing map")

        # 7. Verify no direct Nominatim calls and no unexpected console/page errors.
        # Filter out the expected browser console log for our mocked HTTP 503 status.
        real_console_errors = [
            e for e in console_errors if "503" not in e and "Service Unavailable" not in e
        ]
        assert direct_nominatim_calls == [], f"Direct Nominatim calls: {direct_nominatim_calls}"
        assert real_console_errors == [], f"Console errors: {real_console_errors}"
        assert page_errors == [], f"Page errors: {page_errors}"
        print("[OK] Zero direct Nominatim calls and zero unexpected console/page errors")

        browser.close()

    return 0


if __name__ == "__main__":
    sys.exit(main())
