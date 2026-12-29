"""Offline event review usability and privacy boundaries with generated intervals."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from hashlib import sha256
import json
import os
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright


class Silent(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def public_signal(page):
    panel = page.locator("#ev-signal")
    panel.locator("#ev-signal-export").wait_for()
    visible = panel.inner_text()
    for term in ("Weak detection on an enriched sample", "13 of 17 events missed", "29 of 33 alarms were false",
                 "No clinical use", "23.53%", "5.56% to 46.67%", "6.67% to 53.33%", "0.233/h to 1.476/h",
                 "12.12%", "+11 s", "79,237 seconds"):
        assert term in visible, term
    panel.locator("#ev-signal-coverage summary").press("Enter")
    exposure = panel.locator("#ev-signal-coverage").inner_text()
    for term in ("491,288,576", "239,887", "154,675", "151,590", "1,285", "3,028,022,528",
                 "48 event boundaries"):
        assert term in exposure, term
    panel.locator("#ev-signal-method summary").press("Enter")
    method = panel.locator("#ev-signal-method").inner_text()
    assert "4.916757947135587" in method and "missed 7 of 7" in method
    panel.locator("#ev-signal-targets summary").press("Enter")
    panel.locator("#ev-min-sensitivity").fill("70")
    panel.locator("#ev-max-rate").fill("0.5")
    panel.locator("#ev-compare").press("Enter")
    status = panel.locator("#ev-comparison")
    assert "Sensitivity misses" in status.inner_text() and "False alarm rate misses" in status.inner_text()
    assert "interval crosses" in status.inner_text()
    panel.locator("#ev-min-sensitivity").fill("101")
    assert not status.inner_text()
    panel.locator("#ev-compare").press("Enter")
    assert "Enter a sensitivity" in status.inner_text()
    panel.locator("#ev-min-sensitivity").fill("23.53")
    panel.locator("#ev-max-rate").fill("0.675")
    panel.locator("#ev-compare").press("Enter")
    assert "Sensitivity misses" in status.inner_text() and "False alarm rate meets" in status.inner_text()
    panel.get_by_role("button", name="Clear limits").press("Enter")
    assert not status.inner_text() and panel.locator("#ev-max-rate").input_value()==""
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    assert page.locator("#ev-export").is_disabled()


def check(page, origin):
    page.goto(origin + "app/#research-labs/epilepsy")
    page.locator('a[href="#research-labs/event-review"]').press("Enter")
    page.locator("#ev-file").wait_for()
    assert page.locator("#ev-export").is_disabled()
    public_signal(page)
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
    with page.expect_download() as published:
        page.locator("#ev-signal-export").press("Enter")
    public = published.value.path().read_bytes()
    assert published.value.suggested_filename == "CHB-SIGNAL-RESULTS.json"
    assert sha256(public).hexdigest() == "f35bc44c74a97342012e424d76b512989073bfc636d9fa87503b68c7d54ca976"
    assert public == (web.parent/"docs/CHB-SIGNAL-RESULTS.json").read_bytes()
    assert json.loads(public)["evaluation"]["matched"] == 4 and b"held_person" not in public
    fixture["heldOut"] = ["train_group"]
    upload()
    page.locator("#ev-status").get_by_text("overlap", exact=False).wait_for()
    assert page.locator("#ev-export").is_disabled() and not page.locator("#ev-local").is_visible()
    page.click("#ev-clear")
    assert not page.locator("#ev-record option").count()
    assert page.locator("#ev-signal-export").is_enabled()
    assert "13 of 17 events missed" in page.locator("#ev-signal").inner_text()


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
