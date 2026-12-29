"""Exercise the matched Sleep Telemetry comparison and exact public export at two widths."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
EVIDENCE = ROOT / "web/lib/sleep-stage-mix-evidence.mjs"
REPORT = json.loads(EVIDENCE.read_text().split(" = ", 1)[1].strip().removesuffix(";"))


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert page.locator("#sm-review .table-wrap").count() == 3
    for wrapper in page.locator("#sm-review .table-wrap").all():
        assert wrapper.get_attribute("tabindex") == "0"
        assert wrapper.get_attribute("aria-label")


def review(page, origin):
    page.goto(origin + "app/#research-labs/sleep-stage-mix")
    expect(page.locator("#sm-figure")).to_contain_text("+21.65 pp")
    expect(page.locator("#sm-figure")).to_contain_text("+13.15 pp")
    expect(page.locator("#sm-figure")).to_contain_text("+11.42 pp")
    expect(page.locator("#sm-estimates")).to_contain_text("4,361")
    expect(page.locator("#sm-estimates")).to_contain_text("+9.68 pp to +16.65 pp")
    expect(page.locator("#sm-bounds")).to_contain_text("+13.04 pp to +13.14 pp")
    expect(page.locator("#sm-counts")).to_contain_text("34,037")
    expect(page.locator("#sm-design")).to_have_accessible_name("Match on")
    expect(page.locator("#sm-stage")).to_have_accessible_name("Current rating")
    fits(page)
    design, stage = page.locator("#sm-design"), page.locator("#sm-stage")
    design.press("ArrowDown")
    expect(design).to_be_focused()
    assert design.input_value() == "stageQuarter"
    expect(page.locator("#sm-status")).to_contain_text("+11.42 pp")
    expect(page.locator("#sm-estimates")).to_contain_text("+7.99 pp to +14.81 pp")
    expect(page.locator("#sm-bounds")).to_contain_text("+8.72 pp to +12.21 pp")
    expect(page.locator("#sm-counts")).to_contain_text("4,242 of 4,364")
    for i, row in enumerate(REPORT["stageQuarter"]["byStage"]):
        stage.press("ArrowDown")
        assert stage.input_value() == str(i)
        expect(page.locator("#sm-counts")).to_contain_text(f"{row['supported']:,} of {row['changes']:,}")
        expect(page.locator("#sm-count-status")).to_contain_text(f"{row['comparators']:,} eligible stable")
        expect(page.locator("#sm-estimates")).to_contain_text("4,242")
    fits(page)
    design.press("ArrowUp")
    assert stage.input_value() == "4"
    expect(page.locator("#sm-counts")).to_contain_text("345 of 345")
    expect(page.locator("#sm-counts")).to_contain_text("REM")
    page.locator("#sm-review details summary").press("Enter")
    expect(page.locator("#sm-review details")).to_contain_text(REPORT["protocol"])
    fits(page)
    with page.expect_download() as result:
        page.locator("#sm-export").press("Enter")
    file = result.value
    assert file.suggested_filename == "Cerebro-Sleep-Stage-Mix.json"
    raw = file.path().read_bytes()
    assert json.loads(raw) == REPORT
    expect(page.locator("#sm-review details")).to_contain_text(sha256(raw).hexdigest())
    page.locator('a[href="#research-labs/sleep-transitions"]').first.press("Enter")
    expect(page.locator("#st-review")).to_be_visible()


with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=ROOT / "web")) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}/"
    try:
        with sync_playwright() as tool:
            browser = tool.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                           args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
            for width in (1440, 390):
                page = browser.new_page(viewport={"width": width, "height": 920}, service_workers="block")
                page.set_default_timeout(120000)
                expect.set_options(timeout=120000)
                errors = []
                page.on("pageerror", lambda exc: errors.append(str(exc)))
                page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(origin)
                           else route.abort())
                review(page, origin)
                assert not errors, errors
                page.close()
                print(width, "verified", flush=True)
            browser.close()
    finally:
        server.shutdown()
