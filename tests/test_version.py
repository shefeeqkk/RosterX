"""Guard release metadata against drift across clients and the server."""
from pathlib import Path

from server import SERVER_BUILD_CODE, SERVER_VERSION


def test_release_metadata():
    root = Path(__file__).resolve().parents[1]
    version, code = SERVER_VERSION, SERVER_BUILD_CODE
    notes = f"release/RELEASE_NOTES_v{version}.md"
    expected = {
        "android/app/build.gradle.kts": [f'versionName = "{version}"', f"versionCode = {code}\n"],
        "web/index.html": [f"app.js?v={version}\"", f"v{version} (Build {code})", f"Build Code: {code}<"],
        "web/user-portal.html": [f"userPortal.js?v={version}\""],
        "web/js/userPortal.js": [f"APP_VERSION = '{version}'"],
        "web/js/app.js": [f"serverTel.version || '{version}'", f"build.build_code || {code};"],
        "web/sw.js": [f"rosterx-pwa-v{version}'"],
        "README.md": [notes],
        notes: [f"v{version} · Build {code}"],
    }
    for path, markers in expected.items():
        content = (root / path).read_text(encoding="utf-8")
        for marker in markers:
            assert marker in content, f"{path} is missing {marker!r}"
