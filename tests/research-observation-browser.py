"""Offline practice round with real public sleep exports. No human observations."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright, expect

WEB = Path(__file__).resolve().parents[1] / "web"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def upload(payload, name="private-marker"):
    return {"name": name + ".json", "mimeType": "application/json", "buffer": payload}


def save(page, selector):
    with page.expect_download() as item:
        page.locator(selector).press("Enter")
    return item.value.path().read_bytes()


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")


def study(browser, origin, source=None):
    # The researcher uses two isolated profiles. This fixture runs them sequentially.
    with browser.new_context(viewport={"width": 390 if source else 1440, "height": 980},
                             service_workers="block") as context:
        page = context.new_page()
        page.set_default_timeout(100000)
        page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin) else r.abort())
        page.goto(origin + "app/#overview")
        page.locator('a[href="#research-labs/sleep-review"]').press("Enter")
        page.locator("#sr-status").get_by_text("Calculated", exact=False).wait_for()
        context.set_offline(True)
        if source:
            page.locator("#sr-file").set_input_files(upload(source))
            page.get_by_text("File matches this release", exact=False).wait_for()
        else:
            page.locator("#sr-stage").press("End")
        page.get_by_text("When the reference stage was REM", exact=True).wait_for()
        payload = save(page, "#sr-export")
        if source:
            page.locator("#sr-confirm").press("Enter")
            page.get_by_text("Assessment saved", exact=False).wait_for()
        assert json.loads(payload)["recipe"] == dict(cohort="telemetry", model="combined", scope="full", stage=4)
        fits(page)
        return payload


def observe(browser, origin, width, source, second):
    page = browser.new_page(viewport={"width": width, "height": 950}, service_workers="block")
    page.set_default_timeout(100000)
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin) else r.abort())
    page.goto(origin + "app/#overview/operations")
    page.locator("#pr-observer").press("Enter")
    page.locator("#ro-create").wait_for()
    page.context.set_offline(True)
    page.locator("#ro-create").press("Enter")
    plan = save(page, "#ro-plan-save")
    assert json.loads(plan)["mode"] == "rehearsal"
    page.locator("#ro-reset").press("Enter")
    page.locator("#ro-open").set_input_files(upload(plan))
    page.locator("#ro-start").press("Enter")
    assert page.locator("#ro-reset").is_disabled()
    page.locator("#ro-step").press("Enter")
    page.locator("#ro-help").press("Enter")
    page.locator("#ro-step").press("Enter")
    page.locator("#ro-check").set_input_files(upload(b"{"))
    expect(page.locator("#ro-status")).to_contain_text("failure is retained")
    page.locator("#ro-check").set_input_files(upload(source))
    page.locator("#ro-second").wait_for()
    assert page.locator("#ro-check").is_disabled()
    page.locator("#ro-second").press("Space")
    page.locator("#ro-check").set_input_files(upload(second))
    page.locator("#ro-step").press("Enter")
    first = save(page, "#ro-save")
    assert [e["action"] for e in json.loads(first)["events"]] == [
        "found", "help", "inspected", "rejected", "exported", "reopened", "assessed"]
    fits(page)
    page.locator("#ro-next").press("Enter")
    assert page.input_value("#ro-slot") == "2"
    page.locator("#ro-start").press("Enter")
    page.locator("#ro-stop").press("Enter")
    stopped = save(page, "#ro-save")
    page.locator("#ro-sessions").set_input_files([upload(first), upload(stopped, "stopped")])
    page.locator("#ro-calculate").press("Enter")
    expect(page.locator("#ro-results")).to_contain_text("3 missing")
    fits(page)
    public = save(page, "#ro-summary-save")
    report = json.loads(public)
    assert report["fileFailures"] == 1 and report["helpRequests"] == 1 and report["unresolved"] == 0
    assert report["complete"] == report["reopened"] == report["stopped"] == 1
    assert report["completionFraction"] is None and report["independenceVerified"] is False
    for marker in ("private-marker", "events", json.loads(plan)["sha256"], json.loads(plan)["round"]):
        assert marker not in public.decode()
    page.locator("#ro-sessions").set_input_files([upload(first), upload(first, "repeated")])
    assert page.locator("#ro-summary-save").is_disabled() and not page.locator("#ro-results").inner_text()
    page.locator("#ro-calculate").press("Enter")
    expect(page.locator("#ro-report-status")).to_contain_text("duplicate slots")
    page.locator("#ro-forget").press("Enter")
    assert not page.locator("#ro-sessions").evaluate("n=>n.files.length")
    assert not errors, errors
    page.close()
    print(width, "rehearsal, recovery, duplicate controls and redaction passed", flush=True)


with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=WEB)) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                         args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"])
            origin = f"http://127.0.0.1:{server.server_port}/"
            a = study(browser, origin)
            b = study(browser, origin, a)
            assert a == b
            for w in (1440, 390):
                observe(browser, origin, w, a, b)
            browser.close()
    finally:
        server.shutdown()
