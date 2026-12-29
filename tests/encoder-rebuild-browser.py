"""Check published EEG reports in a browser, including a stale cached result."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import json
import os

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
JOIN = (ROOT/"docs/EEG-DEVELOPMENT-JOIN.json").read_bytes()
SCORE = (ROOT/"docs/EEG-SOURCE-REPLAY.json").read_bytes()


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def scenario(browser, origin, width, altered):
    page = browser.new_page(viewport={"width":width, "height":950}, service_workers="block")
    page.set_default_timeout(90000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))

    def route(request):
        url = request.request.url
        if not url.startswith(origin):
            errors.append("Unexpected external request")
            return request.abort()
        if altered and url.endswith("/lib/encoder-completed-evidence.mjs"):
            body = (ROOT/"web/lib/encoder-completed-evidence.mjs").read_text()
            changed = body.replace("1918", "1917")
            assert changed != body
            return request.fulfill(status=200, content_type="text/javascript", body=changed)
        request.continue_()

    page.route("**/*", route)
    page.goto(origin+"app/#research-labs/study-inventory/rebuild")
    expect(page.locator("#er-title")).to_be_focused()
    status = page.locator("#er-status")
    if altered:
        expect(status).to_contain_text("could not be verified")
        expect(page.locator("#er-body")).to_be_empty()
        expect(page.locator("#er-save-score")).to_have_count(0)
        expect(page.locator("#encoder-compare-export")).to_be_enabled()
    else:
        expect(status).to_contain_text("one of three")
        report = json.loads(SCORE)
        for model in ("pre", "post", "spatial"):
            value = report["study"]["models"][model]
            dot = page.locator(f'#er-plot [data-point="{model}"]')
            point = float(dot.evaluate("e=>e.style.left").rstrip("%"))/100
            assert abs(point-value["balancedAccuracy"]) < 1e-5
            line = page.locator(f'#er-plot [data-interval="{model}"]')
            low, high = value["bootstrap95"]
            left, size = line.evaluate("e=>[parseFloat(e.style.left),parseFloat(e.style.width)]")
            assert abs(left/100-low) < 1e-5 and abs((left+size)/100-high) < 1e-5
        for panel in ("er-trials", "er-receipts"):
            page.locator("#"+panel+" summary").press("Enter")
        expect(page.locator("#er-trials table")).to_have_count(2)
        expect(page.locator("#er-receipts tbody tr")).to_have_count(5)
        expect(page.locator("#er-receipts")).to_contain_text("1,384 without timing")
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
        for region in page.locator("#er-body .table-wrap").all():
            assert region.get_attribute("tabindex") == "0" and region.get_attribute("aria-label")
        files = []
        for button, expected, name in (("join", JOIN, "EEG-DEVELOPMENT-JOIN.json"),
                                       ("score", SCORE, "EEG-SOURCE-REPLAY.json")):
            with page.expect_download() as request:
                page.locator("#er-save-"+button).press("Enter")
            download = request.value
            assert download.suggested_filename == name and download.path().read_bytes() == expected
            files.append(dict(name=name, mimeType="application/json", buffer=expected))
        page.locator("#er-open-check").press("Enter")
        expect(page.locator("#ec-dev")).to_be_focused()
        page.set_input_files("#ec-dev", files[0])
        page.set_input_files("#ec-cohorts", files[1])
        page.locator("#ec-check").press("Enter")
        expect(page.locator("#ec-missing")).to_contain_text("Graz, Cho")
        expect(page.locator("#ec-status")).to_contain_text("consistent")
    page.locator("#inventory-transfer").press("Enter")
    expect(page.locator("#encoder-published h2")).to_be_focused()
    page.locator("#inventory-rebuild").press("Enter")
    expect(page.locator("#er-title")).to_be_focused()
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1",0), partial(Quiet,directory=ROOT/"web")) as server:
        Thread(target=server.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                    args=["--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--renderer-process-limit=1"])
                expect.set_options(timeout=90000)
                for width, altered in [(1440,False),(360,False),(360,True)]:
                    scenario(browser, f"http://127.0.0.1:{server.server_port}/", width, altered)
                    print("Verified rebuild browser", width, altered, flush=True)
                browser.close()
        finally:
            server.shutdown()
