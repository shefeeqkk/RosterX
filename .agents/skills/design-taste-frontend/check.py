"""Run locally with the regression suite's Playwright install. No live requests."""
import json
import re
import shutil
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

SKILL = Path(__file__).resolve().parent
WEB = SKILL.parents[2] / "web"
OUTPUT = Path(sys.argv[1])
OUTPUT.mkdir(parents=True, exist_ok=True)

for guide in SKILL.parent.glob("*/SKILL.md"):
    for link in re.findall(r"\]\(([^)]+)\)", guide.read_text()):
        if "://" not in link:
            assert (guide.parent / link.split("#")[0]).exists(), link
for catalog in SKILL.rglob("*.json"):
    json.loads(catalog.read_text())


def serve(route):
    url = urlsplit(route.request.url)
    if url.netloc != "portal.test":
        return route.abort()
    path = url.path.lstrip("/")
    if path == "welcome.html":
        return route.fulfill(path=SKILL / path)
    if path.startswith("api/"):
        return route.fulfill(json={"documents": []})
    asset = (WEB / path.removeprefix("web/")).resolve()
    if asset.is_relative_to(WEB) and asset.is_file():
        return route.fulfill(path=asset)
    route.abort()


def check(page, entry, role, width):
    page.route("**/*", serve)
    if role:
        user = dict(username="sample", name="Sample", role=role)
        page.add_init_script(f"""
            localStorage.rosterx_auth_token = 'synthetic';
            localStorage.rosterx_auth_user = JSON.stringify({json.dumps(user)});
        """)
    url = f"https://portal.test/{entry}.html"
    page.goto(url)
    if entry == "welcome":
        control = page.locator("summary")
        names = page.locator("h1, circle").evaluate_all("els => els.map(e => getComputedStyle(e).animationName)")
        assert names == (["none", "none"] if width == 390 else ["enter", "handover"])
        page.keyboard.press("Tab")
        assert control.evaluate("e => e.matches(':focus-visible')")
        page.keyboard.press("Enter")
        assert page.locator("details[open] p").is_visible()
        control.hover()
        page.wait_for_timeout(200)
        assert (control.evaluate("e => getComputedStyle(e).transform") == "none") == (width == 390)
        page.mouse.down()
        assert control.evaluate("e => getComputedStyle(e).boxShadow.includes('inset')")
        page.mouse.up()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    else:
        page.locator('img[src="assets/logo.svg"]').first.wait_for(timeout=5000)
        if role == "engineer":
            page.locator("#panel_dashboard .rx-card").first.wait_for(timeout=5000)
    assert page.url.startswith(url)
    name = f"{role or entry}-{width}"
    page.screenshot(path=OUTPUT / f"{name}.png")
    print(name, page.evaluate("""() => ({
        overflow: document.documentElement.scrollWidth - innerWidth,
        domReadyMs: Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd),
        resources: performance.getEntriesByType('resource').length
    })"""))


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=shutil.which("chromium"))
    for entry, role in [("welcome", ""), ("login", ""), ("index", "admin"),
                        ("user-portal", "engineer"), ("user-portal", "manager")]:
        for width in (1280, 390):
            page = browser.new_page(service_workers="block", viewport=dict(width=width, height=844),
                                    reduced_motion="reduce" if width == 390 else "no-preference")
            check(page, entry, role, width)
            page.close()
    browser.close()
