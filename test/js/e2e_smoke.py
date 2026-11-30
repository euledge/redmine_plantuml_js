#!/usr/bin/env python3
"""Headless Chromium E2E smoke test for test/js/render_smoke.html."""

import http.server
import os
import socketserver
import sys
import threading
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parents[2]


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(REPO_ROOT), **kwargs)

    def log_message(self, format, *args):
        pass


def main() -> int:
    errors: list[str] = []
    screenshot_path = os.environ.get("PLANTUML_E2E_SCREENSHOT")

    with socketserver.TCPServer(("127.0.0.1", 0), QuietHandler) as httpd:
        port = httpd.server_address[1]
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()

        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True)
                page = browser.new_page(viewport={"width": 1000, "height": 1200})
                page.on("pageerror", lambda err: errors.append(f"pageerror: {err}"))
                page.on(
                    "console",
                    lambda msg: errors.append(f"console.{msg.type}: {msg.text}")
                    if msg.type == "error"
                    else None,
                )

                # Block and fail on any outbound network requests outside localhost
                def enforce_offline(route):
                    parsed = urlparse(route.request.url)
                    if parsed.scheme in ("data", "blob") or (
                        parsed.hostname == "127.0.0.1" and parsed.port == port
                    ):
                        route.continue_()
                    else:
                        errors.append(f"unexpected outbound request: {route.request.url}")
                        route.abort("blockedbyclient")

                page.route("**/*", enforce_offline)

                page.goto(
                    f"http://127.0.0.1:{port}/test/js/render_smoke.html",
                    wait_until="networkidle",
                )
                page.wait_for_function(
                    "() => document.querySelectorAll('.plantuml-js-container[data-plantuml-status=\"rendered\"] svg').length === 3",
                    timeout=30000,
                )

                # Verify dynamic preview injection via MutationObserver
                page.click("#add-preview")
                page.wait_for_function(
                    "() => document.querySelectorAll('.plantuml-js-container[data-plantuml-status=\"rendered\"] svg').length === 4",
                    timeout=30000,
                )

                rendered = page.eval_on_selector_all(
                    ".plantuml-js-container[data-plantuml-status='rendered'] svg",
                    "els => els.map(e => ({w: e.getAttribute('width') || e.getBoundingClientRect().width, h: e.getAttribute('height') || e.getBoundingClientRect().height}))",
                )
                print("Rendered SVGs:", rendered)

                if screenshot_path:
                    page.screenshot(path=screenshot_path, full_page=True)

                browser.close()
        finally:
            httpd.shutdown()

    if errors:
        print("Errors detected:", errors, file=sys.stderr)
        return 1

    print("E2E smoke test PASSED with 0 errors and 0 outbound requests!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
