"""Local-only route, controls, accessible tables and aggregate exports at phone and desktop widths."""
import hashlib
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert page.locator("main").evaluate("el => el.scrollWidth <= el.clientWidth+1")


def check(page, origin):
    page.goto(origin + "app/#research-labs/masked-residual")
    page.locator("#mr-study").wait_for()
    assert "missing electrode" in page.locator("main h1").inner_text()
    assert "+1.51%" in page.locator("#mr-study").inner_text()
    assert "33 people improved, 27 worsened" in page.locator("#mr-interval").inner_text()
    assert "−0.0085343 to +0.0029320" in page.locator("#mr-interval").inner_text()
    assert page.locator("#mr-study tbody tr").count() == 4
    assert page.locator("#mr-view svg[role=img]").count() == 1
    assert page.locator("main a[href$='MASKED-RESIDUAL-PLAN.md']").count() == 1
    fits(page)
    observed = []
    for w in ("post", "pre"):
        page.select_option("#mr-window", w)
        for layout in ("bipolar", "original"):
            page.select_option("#mr-layout", layout)
            for control in ("same", "rotate"):
                page.select_option("#mr-control", control)
                view = page.locator("#mr-view").inner_text()
                assert ("Primary comparison" in view) == (not observed)
                assert ("shifted by half" in view) == (control == "rotate")
                assert ("before the cue" in view) == (w == "pre")
                assert ("distinct electrodes" in view) == (layout == "bipolar")
                observed.append(page.locator("#mr-interval").inner_text().split(". ")[-1].split()[0])
                fits(page)
    assert observed == ["33", "36", "25", "35", "30", "36", "30", "32"]
    with page.expect_download() as output:
        page.locator("#mr-export").press("Enter")
    data = output.value.path().read_bytes()
    expected = "37f99d58bea41687f6ae5a71a9f138d1ce0150aff7dec44ba5620db24f720d47"
    assert hashlib.sha256(data).hexdigest() == expected
    report = json.loads(data)
    assert report["people"] == 60 and report["fits"] == 60 and report["trials"] == 2692
    page.click('main a[href="#research-labs/foundation-validation"]')
    page.click('main a[href="#research-labs/masked-residual"]')
    assert page.locator("#mr-control").input_value() == "same"


def run():
    web = Path(__file__).resolve().parents[1] / "web"
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=web)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        origin = f"http://127.0.0.1:{server.server_port}/"
        try:
            with sync_playwright() as api:
                browser = api.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                    args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--renderer-process-limit=1"])
                for width in (1440, 390):
                    page = browser.new_page(viewport=dict(width=width, height=940), service_workers="block")
                    errors = []
                    page.on("pageerror", lambda exc: errors.append(str(exc)))

                    def guard(route):
                        if route.request.method == "GET" and route.request.url.startswith(origin):
                            route.continue_()
                        else:
                            errors.append("Unexpected request")
                            route.abort()

                    page.route("**/*", guard)
                    page.set_default_timeout(45000)
                    check(page, origin)
                    assert not errors, errors
                    page.close()
                    print(width, "verified", flush=True)
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    run()
