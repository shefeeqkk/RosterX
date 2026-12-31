"""Run with pytest and Playwright (Chromium). All requests are intercepted."""
import json
import os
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
        instance = playwright.chromium.launch(executable_path=None if os.getenv("GITHUB_ACTIONS") else shutil.which("chromium"))
        yield instance
        instance.close()


@pytest.mark.parametrize("day,code", [
    ("2026-12-31", "SG"),
    ("2027-12-31", "overnight"),
    ("2026-04-30", "night_unpublished"),
    ("2026-12-15", "SG"),
    ("2026-04-30", "SG"),
    ("2026-12-31", "OFF"),
    ("2026-12-30", "SG"),
    ("2026-04-29", "OFF"),
    ("2028-02-29", "SG"),
    ("2026-12-31", "missing"),
    ("2026-12-31", "draft"),
])
def test_dashboard(browser, day, code):
    today = datetime.fromisoformat(day + "T00:15:00+05:30")
    tomorrow = today + timedelta(days=1)
    current, following = [d.strftime("%Y-%m") for d in (today, tomorrow)]
    after = tomorrow + timedelta(days=1)
    last = after.strftime("%Y-%m")
    calls = []
    no_next = code == "night_unpublished"
    night = code == "overnight" or no_next
    if night:
        code = "missing" if no_next else "SG"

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
                shifts = {"1": "OFF", str(today.day): "NS" if night else "SG"}
            if key == following:
                if code in ("missing", "draft"):
                    return route.fulfill(status=404, json=dict(document=None, is_draft=code == "draft"))
                shifts[str(tomorrow.day)] = code
            if key == last:
                shifts[str(after.day)] = "SG" if code == "OFF" else "OFF"
            return route.fulfill(json=dict(document=roster(key, shifts)))
        if path.startswith("api/"):
            return route.fulfill(json=dict(documents=[USER]))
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
        expect(cards.filter(has_text="TODAY'S SHIFT")).to_contain_text("NS" if night else "SG")
        card = cards.filter(has_text="TOMORROW'S SHIFT")
        expect(card).to_contain_text(tomorrow.strftime("%b %d"))
        timer = page.locator("#rxDashShiftTimerValue")
        rest = cards.filter(has_text="SCHEDULED REST DAYS")
        if night:
            expect(timer).to_have_text("20h 45m 00s")
            page.clock.set_fixed_time(today.replace(hour=22, minute=9))
            expect(timer).to_have_text("9h 21m 00s")
            page.clock.set_fixed_time(tomorrow)
            expect(timer).to_have_text("7h 15m 00s")
            # The admin month picker must agree even while the UTC browser is in December.
            assert page.evaluate("""async () => {
                const dates = await import('/js/dateUtils.js');
                return dates.periodRange(1, 1).find(p => p.isCurrent).key;
            }""") == following
            if no_next:
                expect(cards.filter(has_text="TODAY'S SHIFT")).to_contain_text("Pending Roster")
                page.reload()
                expect(timer).to_have_text("7h 15m 00s")
                page.clock.set_fixed_time(tomorrow.replace(hour=7, minute=30))
                expect(timer).to_have_text("Not Published")
                expect(rest).to_contain_text("Pending Roster")
                return
            expect(cards.filter(has_text="TODAY'S SHIFT")).to_contain_text("Jan 01")
            page.locator('[data-desktop-tab="team_shifts"]').dispatch_event("click")
            team = page.locator("#panel_team_shifts")
            expect(team).to_contain_text("1 on duty now")
            page.locator("#btnPrevDay").dispatch_event("click")
            expect(team).to_contain_text("Dec 31, 2027")
            page.locator("#btnNextDay").dispatch_event("click")
            expect(team).to_contain_text("Jan 01, 2028")
            page.locator('[data-desktop-tab="dashboard"]').dispatch_event("click")
            page.clock.set_fixed_time(tomorrow.replace(hour=7, minute=30))
            expect(timer).to_have_text("3h 30m 00s")
            return
        expect(timer).to_have_text("10h 45m 00s")
        # Move through today's shift end and let the dashboard's real interval tick.
        page.clock.set_fixed_time(today.replace(hour=22, minute=9))
        unavailable = code in ("missing", "draft")
        if unavailable:
            expect(card).to_contain_text("Pending Roster")
            expect(timer).to_have_text("Not Published")
            expect(rest).to_contain_text("Rest Day: Pending Roster")
            assert sorted(calls) == sorted({current, following})
            code = "SG"
            page.locator("#btnRefreshPortal").dispatch_event("click")
        expect(card).to_contain_text(code)
        expect(card).to_contain_text("Rest Day" if code == "OFF" else "Active Duty")
        expect(timer).to_have_text("36h 51m 00s" if code == "OFF" else "12h 51m 00s")
        rest_day = tomorrow if code == "OFF" else after
        rest_text = rest_day.strftime("%a, %b %-d")
        expect(rest).to_contain_text("Rest Day: " + rest_text)
        expect(cards.filter(has_text="Welcome,")).to_contain_text(rest_text)
        if not unavailable:
            assert sorted(calls) == sorted({current, following, last})
        if code == "OFF":
            code = "SG"
            page.locator("#btnRefreshPortal").dispatch_event("click")
            expect(card).to_contain_text("SG")
            expect(timer).to_have_text("12h 51m 00s")
            expect(rest).to_contain_text(after.strftime("%a, %b %-d"))
    finally:
        page.close()
