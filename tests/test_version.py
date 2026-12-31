"""Guard release metadata against drift across clients and the server."""
import os
import re
import subprocess
from pathlib import Path

from server import SERVER_BUILD_CODE, SERVER_VERSION


def test_release_metadata():
    root = Path(__file__).resolve().parents[1]
    version, code = SERVER_VERSION, SERVER_BUILD_CODE
    notes = f"release/RELEASE_NOTES_v{version}.md"
    expected = {
        "android/app/build.gradle.kts": [f'versionName = "{version}"', f"versionCode = {code}\n"],
        "web/index.html": [f"app.js?v={version}\"", f"v{version} (Build {code})", f"Build Code: {code}<", f">v{version}<"],
        "web/user-portal.html": [f"userPortal.js?v={version}\""],
        "web/js/userPortal.js": [f"APP_VERSION = '{version}'"],
        "web/js/app.js": [f"serverTel.version || '{version}'", f"build.build_code || {code};"],
        "web/sw.js": [f"rosterx-pwa-v{version}'"],
        "README.md": [f"[RosterX v{version} · Build {code}]({notes})"],
        notes: [f"v{version} · Build {code}"],
    }
    for path, markers in expected.items():
        content = (root / path).read_text(encoding="utf-8")
        for marker in markers:
            assert marker in content, f"{path} is missing {marker!r}"


def version_parts(version):
    assert re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version), "Expected major.minor.patch"
    return tuple(map(int, version.split(".")))


def test_release_progression():
    current = version_parts(SERVER_VERSION)
    base = os.getenv("ROSTERX_BASE_SHA")
    # A manual run or the first push to a new branch has no previous revision.
    if not base or base == "0" * 40:
        return
    assert re.fullmatch(r"[0-9a-f]{40}", base), "Expected full base commit SHA"
    previous = subprocess.check_output(
        ["git", "show", f"{base}:server.py"], cwd=Path(__file__).resolve().parents[1], text=True
    )
    version = re.search(r'^SERVER_VERSION\s*=\s*"([^"]+)"', previous, re.MULTILINE)
    build = re.search(r"^SERVER_BUILD_CODE\s*=\s*(\d+)", previous, re.MULTILINE)
    assert version and build, f"Cannot read release metadata from {base}"
    assert current > version_parts(version[1]), f"Increment SERVER_VERSION beyond {version[1]}"
    assert SERVER_BUILD_CODE > int(build[1]), f"Increment build code beyond {build[1]}"
