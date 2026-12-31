"""Run with pytest and Playwright (Chromium). All requests are intercepted."""
import json
import shutil
from datetime import datetime, timedelta
from pathlib import Path

import pytest
from playwright.sync_api import expect, sync_playwright

WEB = Path(__file__).resolve().parents[1] / "web"
USER = dict(username="sample", name="Sample Engineer", role="engineer")


@pytest.fixture(scope="module")
def browser():
    with sync_playwright() as playwright:
        instance = playwright.chromium.launch(executable_path=shutil.which("chromium"))
        yield instance
        instance.close()


@pytest.mark.parametrize("day,code", [
    ("2026-12-31", "SG"),
    ("2026-12-15", "SG"),
    ("2026-04-30", "SG"),
    ("2026-12-31", "OFF"),
    ("2026-12-31", "missing"),
    ("2026-12-31", "draft"),
])
def test_dashboard(browser, day, code):
    today = datetime.fromisoformat(day + "T00:15:00+05:30")
    tomorrow = today + timedelta(days=1)
    current, following = [d.strftime("%Y-%m") for d in (today, tomorrow)]
    calls = []

    def roster(key, shifts):
        return dict(_id=key, engineers=[dict(USER, shifts=shifts)] + [
            dict(username=f"other{i}", shifts={}) for i in range(4)
        ])

    def intercept(route):
        url = route.request.url
        if not url.startswith("https://portal.test/"):
            return route.abort()
        path = url.split("?", 1)[0].split("/", 3)[3]
        if path.startswith("api/roster/"):
            key = path.split("/")[-1]
            calls.append(key)
            shifts = {}
            if key == current:
                shifts = {"1": "OFF", str(today.day): "SG"}
            if key == following:
                if code in ("missing", "draft"):
                    return route.fulfill(status=404, json=dict(document=None, is_draft=code == "draft"))
                shifts[str(tomorrow.day)] = code
            return route.fulfill(json=dict(document=roster(key, shifts)))
        if path.startswith("api/"):
            return route.fulfill(json=dict(engineers=[USER]))
        if (WEB / path).is_file():
            return route.fulfill(path=WEB / path)
        route.abort()

    page = browser.new_page(timezone_id="UTC", service_workers="block")
    try:
        page.route("**/*", intercept)
        page.clock.set_fixed_time(today)
        stale = {following: roster(following, {"1": "OFF"})}
        page.add_init_script(f"""
            localStorage.rosterx_auth_token = 'synthetic';
            localStorage.rosterx_auth_user = JSON.stringify({json.dumps(USER)});
            localStorage.rosterx_rosters_cache = JSON.stringify({json.dumps(stale)});
        """)
        page.goto("https://portal.test/user-portal.html")
        cards = page.locator("#panel_dashboard .rx-card")
        expect(cards.filter(has_text="TODAY'S SHIFT")).to_contain_text("SG")
        card = cards.filter(has_text="TOMORROW'S SHIFT")
        expect(card).to_contain_text(tomorrow.strftime("%b %d"))
        assert sorted(calls) == sorted({current, following}), card.inner_text()
        if code in ("missing", "draft"):
            expect(card).to_contain_text("Pending Roster")
            code = "SG"
            page.locator("#btnRefreshPortal").dispatch_event("click")
        expect(card).to_contain_text(code)
        expect(card).to_contain_text("Rest Day" if code == "OFF" else "Active Duty")
        if code == "OFF":
            code = "SG"
            page.locator("#btnRefreshPortal").dispatch_event("click")
            expect(card).to_contain_text("SG")
    finally:
        page.close()
