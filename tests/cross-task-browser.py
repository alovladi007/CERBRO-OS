"""Exercise the native movement study and aggregate comparison with external requests blocked."""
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


def check(browser, origin, width):
    page = browser.new_page(viewport={"width": width, "height": 960}, service_workers="block",
                            color_scheme="light" if width > 500 else "dark")
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(origin) else route.abort())
    page.goto(origin+"app/#research-labs")
    page.get_by_role("link", name="Compare motor tasks").click()
    page.locator("#ct-score svg").wait_for()
    for task in ("bilateral", "unilateral"):
        page.select_option("#ct-task", task)
        for mode in ("execution", "imagery"):
            page.select_option("#ct-mode", mode)
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
            assert page.locator("#ct-route").is_disabled()
            for key in ("order", "timing", "increment"):
                page.select_option("#ct-pair", key)
                for route in ("cross", "within"):
                    page.select_option("#ct-route", route)
                    assert page.locator("#ct-pairs tbody tr").count() == 2
            page.select_option("#ct-pair", "shift")
            if task == "bilateral" and mode == "imagery":
                page.locator("#ct-share").press("End")
                assert "-14.98 pp" in page.locator("#ct-mix").inner_text()
                assert "27.95%" in page.locator("#ct-mix").inner_text()
                page.locator("#ct-share").press("Home")
                assert "+5.81 pp" in page.locator("#ct-mix").inner_text()
            page.locator("#ct-rate").press("End")
            assert page.locator("#ct-value").inner_text() == "100%"
            page.click("#ct-observed")
            assert page.locator("#ct-value").inner_text() != "100%"
            page.click("#ct-equal")
            assert page.locator("#ct-value").inner_text() == "50%"
    assert "76.27%" in page.locator("#ct-history").inner_text()
    assert "50.00%" in page.locator("#ct-history").inner_text()
    assert "-0.63 pp" in page.locator("#ct-score").inner_text()
    with page.expect_download() as download:
        page.click("#ct-export")
    path = download.value.path()
    data = json.loads(path.read_text())
    assert data["study"]["totals"]["files"] == 1526
    page.get_by_text("Methods and reproducibility", exact=True).click()
    page.set_input_files("#ct-file", path)
    page.get_by_text("Full study matches", exact=False).wait_for()
    for body, message in [(b'{"test":"<img>"}', "differs"), (b" "*131073, "Choose a valid")]:
        page.set_input_files("#ct-file", dict(name="report.json", mimeType="application/json", buffer=body))
        page.locator("#ct-status").get_by_text(message, exact=False).wait_for()
        assert page.locator("#ct-status img").count() == 0
    assert not errors, errors
    page.close()


web = Path(__file__).resolve().parents[1]/"web"
with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=web)) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"), args=["--no-sandbox"])
    try:
        for w in (1440, 390):
            check(browser, f"http://127.0.0.1:{server.server_port}/", w)
            print(f"Passed at {w} pixels")
    finally:
        browser.close()
        server.shutdown()
