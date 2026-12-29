"""Cross-profile handoff, project recovery, keyboard actions and offline replay."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import hashlib
import json
import os
from pathlib import Path
from threading import Thread

from browser_wait import until
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def profile(browser, origin, width):
    context = browser.new_context(viewport={"width": width, "height": 960})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.set_default_timeout(120000)
    context.route("https://**/*", lambda r: r.abort())
    print(width, "opening review", flush=True)
    page.goto(origin + "app/#overview")
    page.locator('a[href="#research-labs/sleep-review"]').press("Enter")
    page.locator("#sr-status").get_by_text("Calculated", exact=False).wait_for()
    print(width, "awaiting offline cache", flush=True)
    until(page, "navigator.serviceWorker.controller !== null", timeout=180000)
    print(width, "checking offline reload", flush=True)
    context.set_offline(True)
    page.reload(wait_until="domcontentloaded")
    page.locator("#sr-status").get_by_text("Calculated", exact=False).wait_for()
    return context, page, errors


def check_size(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert page.locator("#sr-results .sr-bar").count() == 5
    if os.getenv("CEREBRO_PREVIEW_DIR"):
        page.screenshot(path=str(Path(os.environ["CEREBRO_PREVIEW_DIR"]) /
            f"sleep-review-{page.viewport_size['width']}.png"), full_page=True)


def upload(page, body):
    page.set_input_files("#sr-file", dict(name="study.json", mimeType="application/json", buffer=body))


def transitions(page):
    page.locator('a[href="#research-labs/sleep-transitions"]').press("Enter")
    page.locator("#st-review").wait_for()
    assert page.locator("[data-from][data-to]").count() == 25
    assert "806 epochs" in page.locator("#st-cell").inner_text()
    assert "1,819 errors in 4,364 epochs" in page.locator("#st-summary").inner_text()
    page.locator('[data-from="4"][data-to="3"]').press("Enter")
    assert "undefined" in page.locator("#st-cell").inner_text()
    page.locator('[data-from="2"][data-to="2"]').press("Enter")
    assert "17,763 epochs" in page.locator("#st-cell").inner_text()
    page.select_option("#st-method","combined")
    page.select_option("#st-group","stable")
    assert "7,350 errors in 34,041 epochs" in page.locator("#st-summary").inner_text()
    page.select_option("#st-group","unpaired")
    assert "423 errors in 1,430 epochs" in page.locator("#st-summary").inner_text()
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    with page.expect_download() as d:
        page.locator("#st-export").press("Enter")
    assert hashlib.sha256(d.value.path().read_bytes()).hexdigest() == (
        "6b1467ec0547a35661a279cb71ee4cdc848b0d1a4c4587e5c65f51996de9b185")
    if os.getenv("CEREBRO_PREVIEW_DIR"):
        page.screenshot(path=str(Path(os.environ["CEREBRO_PREVIEW_DIR"]) /
            f"transitions-{page.viewport_size['width']}.png"), full_page=True)
    page.locator('a[href="#research-labs/sleep-review"]').press("Enter")
    page.locator("#sr-status").get_by_text("Calculated",exact=False).wait_for()
    print(page.viewport_size["width"],"offline transition matrices verified",flush=True)


def run(browser, origin):
    first, page, errors = profile(browser, origin, 1440)
    transitions(page)
    assert "39,835" in page.locator("#sr-results").inner_text()
    page.locator("#sr-cohort").press("End")
    page.locator("#sr-model").press("Home")
    page.locator("#sr-stage").press("End")
    page.get_by_text("When the reference stage was REM", exact=True).wait_for()
    assert "408,916" in page.locator("#sr-results").inner_text()
    page.locator("#sr-results summary").first.press("Enter")
    page.locator("#sr-results table").first.wait_for()
    check_size(page)
    with page.expect_download() as download:
        page.locator("#sr-export").press("Enter")
    raw = download.value.path().read_bytes()
    data = json.loads(raw)
    assert data["recipe"] == dict(cohort="cassette", model="eeg", scope="full", stage=4)
    assert "My first project" not in raw.decode()
    page.locator("#sr-save").press("Enter")
    page.get_by_text("Queued in this project", exact=False).wait_for()
    page.goto(origin + "app/#overview")
    link = page.locator('a[href="#research-labs/sleep-review/' + data["sha256"] + '"]')
    link.press("Enter")
    page.get_by_text("When the reference stage was REM", exact=True).wait_for()
    assert page.input_value("#sr-model") == "eeg"
    assert not errors, errors
    first.close()

    second, page, errors = profile(browser, origin, 390)
    transitions(page)
    assert page.input_value("#sr-cohort") == "telemetry"
    upload(page, raw)
    page.get_by_text("File matches this release", exact=False).wait_for()
    assert page.input_value("#sr-cohort") == "cassette"
    assert page.input_value("#sr-stage") == "4"
    page.locator("#sr-results summary").last.press("Enter")
    check_size(page)
    page.locator("#sr-decision").press("End")
    page.locator("#sr-confirm").press("Enter")
    page.get_by_text("Assessment saved", exact=False).wait_for()
    page.goto(origin + "app/#overview")
    page.get_by_text("Needs investigation", exact=False).wait_for()
    page.locator('a[href="#research-labs/sleep-review"]').press("Enter")
    page.locator("#sr-status").get_by_text("Calculated", exact=False).wait_for()
    data["matrix"][1][2] += 1
    for payload, msg in [(json.dumps(data).encode(), "Review mismatch"),
                         (b"{", "Choose a JSON"), (b"x" * 32769, "up to 32 KiB.")]:
        upload(page, payload)
        page.locator("#sr-status").get_by_text(msg, exact=False).wait_for()
        assert page.locator("#sr-export").is_disabled() and page.locator("#sr-review").is_hidden()
    upload(page, raw)
    page.get_by_text("File matches this release", exact=False).wait_for()
    page.locator("#sr-confirm").press("Enter")
    page.get_by_text("Assessment saved", exact=False).wait_for()
    page.goto(origin + "app/#overview")
    page.get_by_text("0 open · 1 checked", exact=True).wait_for()
    assert not errors, errors
    second.close()


web = Path(__file__).resolve().parents[1] / "web"
with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=web)) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                         args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--renderer-process-limit=2", "--disable-extensions", "--disable-background-networking"])
            run(browser, f"http://127.0.0.1:{server.server_port}/")
            browser.close()
    finally:
        server.shutdown()
print("Offline sleep review passed across two browser profiles and viewport sizes.")
