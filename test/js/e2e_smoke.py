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

                # Verify real browser DOMParser SVG sanitization & fail-closed behavior
                sanitized = page.evaluate(
                    """() => {
                      const dirty = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">' +
                        '<style>@import url(https://evil.example/a.css); .x{fill:red}</style>' +
                        '<script>alert(1)</script>' +
                        '<animate attributeName="href" to="javascript:alert(1)" />' +
                        '<image href="https://evil.example/leak.png" />' +
                        '<use href="https://evil.example/evil.svg#x" />' +
                        '<use href="#local-symbol" />' +
                        '<a href="javascript:alert(2)" target="_blank"><text onclick="evil()">bad</text></a>' +
                        '<a href="https://plantuml.com" target="_blank"><text>ok</text></a>' +
                        '</svg>';
                      return window.RedminePlantumlJs.sanitizeSvgString(dirty);
                    }"""
                )
                for forbidden in ("<script", "<animate", "evil.example", "javascript:", "onload", "onclick", "@import"):
                    if forbidden in sanitized.lower():
                        errors.append(f"sanitizer leaked forbidden token '{forbidden}': {sanitized}")
                if 'rel="noopener noreferrer"' not in sanitized:
                    errors.append(f"sanitizer did not enforce rel='noopener noreferrer': {sanitized}")
                if "#local-symbol" not in sanitized or "https://plantuml.com" not in sanitized:
                    errors.append(f"sanitizer stripped safe references: {sanitized}")

                malformed = page.evaluate(
                    "() => window.RedminePlantumlJs.parseAndSanitizeSvg('<svg><unclosed>')"
                )
                if malformed is not None:
                    errors.append("parseAndSanitizeSvg did not fail closed on malformed XML")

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
