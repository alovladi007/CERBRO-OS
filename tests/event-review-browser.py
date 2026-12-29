"""Offline event review usability and privacy boundaries with generated intervals."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright


class Silent(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def check(page, origin):
    page.goto(origin + "app/#research-labs/epilepsy")
    page.locator('a[href="#research-labs/event-review"]').press("Enter")
    page.locator("#ev-file").wait_for()
    assert page.locator("#ev-export").is_disabled()
    page.locator("details:has(#ev-source) summary").press("Enter")
    with page.expect_download() as exported:
        page.locator("#ev-source").press("Enter")
    audit = json.loads(exported.value.path().read_text())
    assert audit["events"] == 198 and audit["listedRecordings"] == 686
    fixture = dict(schema="cerbro-event-input-v1", protocolSha256="a"*64, sourceSha256="b"*64,
                   development=["train_group"], heldOut=["held_person"], recordings=[
                       dict(key="night_a", person="held_person", seconds=3600,
                            coverage=[[0, 3600]], events=[[30, 50], [100, 118]], alarms=[[32, 55], [250, 260]])])

    def upload():
        page.set_input_files("#ev-file", dict(name="review.json", mimeType="application/json",
                                               buffer=json.dumps(fixture).encode()))

    upload()
    page.locator("#ev-result").get_by_text("50.0%", exact=True).first.wait_for()
    assert "1.00/h" in page.locator("#ev-result").inner_text()
    assert page.locator("#ev-intervals svg").is_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    with page.expect_download() as result:
        page.locator("#ev-export").press("Enter")
    text = result.value.path().read_text()
    data = json.loads(text)
    assert data["schema"] == "cerbro-event-review-v1" and data["metrics"]["matched"] == 1
    assert all(v not in text for v in ["night_a", "held_person", "train_group"])
    fixture["heldOut"] = ["train_group"]
    upload()
    page.locator("#ev-status").get_by_text("overlap", exact=False).wait_for()
    assert page.locator("#ev-export").is_disabled() and not page.locator("#ev-local").is_visible()
    page.click("#ev-clear")
    assert not page.locator("#ev-record option").count()


web = Path(__file__).resolve().parents[1] / "web"
with ThreadingHTTPServer(("127.0.0.1", 0), partial(Silent, directory=web)) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}/"
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                         args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
            for width in (1440, 390):
                page = browser.new_page(viewport={"width": width, "height": 940}, service_workers="block")
                page.set_default_timeout(90000)
                errors = []
                page.on("pageerror", lambda exc: errors.append(str(exc)))
                page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin) else r.abort())
                check(page, origin)
                assert not errors, errors
                print(width, "verified", flush=True)
                page.close()
            browser.close()
    finally:
        server.shutdown()
