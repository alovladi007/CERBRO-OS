"""Keyboard, narrow-screen and exact export checks for retrospective observer ratings."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
MODULE = ROOT / "web/lib/neonatal-agreement-evidence.mjs"
REPORT = json.loads(MODULE.read_text().split(" = ", 1)[1].strip().removesuffix(";"))


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    wrappers = page.locator("#na-review .table-wrap")
    assert wrappers.count() == 3
    for wrapper in wrappers.all():
        assert wrapper.get_attribute("tabindex") == "0"
        assert wrapper.get_attribute("aria-label")


def review(page, origin):
    page.goto(origin + "app/#research-labs/neonatal-agreement")
    expect(page.locator("#na-review")).to_contain_text("18.54%")
    expect(page.locator("#na-plot")).to_contain_text("94.28%")
    expect(page.locator("#na-plot")).to_contain_text("56.49%")
    expect(page.locator("#na-plot")).to_contain_text("22 undefined")
    expect(page.locator("#na-control")).to_contain_text("+3.75 pp")
    expect(page.locator("#na-control")).to_contain_text("-11.61 pp")
    expect(page.locator("#na-review")).to_contain_text("2,445,117")
    observers, radius = page.locator("#na-pair"), page.locator("#na-radius")
    expect(observers).to_have_accessible_name("Observers")
    expect(radius).to_have_accessible_name("Window on each side")
    fits(page)
    panel = page.locator("#na-counts")
    for j, key in enumerate(("all", "AB", "AC", "BC")):
        if j:
            observers.press("ArrowDown")
            expect(observers).to_be_focused()
        assert observers.input_value() == key
        comparison = REPORT["all"] if not j else REPORT["pairs"][key]
        for i, size in enumerate((5, 1, 10)):
            radius.press("ArrowDown" if i else "Home")
            expect(radius).to_be_focused()
            assert radius.input_value() == str(size)
            count = comparison["close"][f"within{size}"]
            expect(panel).to_contain_text(f"{count:,} of {comparison['disagreements']:,}")
            expect(panel.locator("table tr").last.locator("td").last).to_have_text(f"{comparison['pairSeconds']:,}")
            expect(page.locator("#na-status")).to_contain_text(f"±{size} s")
            if j:
                expect(panel).to_contain_text("Only pooled counts")
            else:
                expect(panel).to_contain_text(f"{100*REPORT['means'][f'within{size}']['value']:.2f}%")
        fits(page)
    page.locator("#na-review details summary").press("Enter")
    expect(page.locator("#na-review details")).to_contain_text(REPORT["protocol"])
    fits(page)
    with page.expect_download() as result:
        page.locator("#na-export").press("Enter")
    file = result.value
    assert file.suggested_filename == "Cerebro-Neonatal-Agreement.json"
    raw = file.path().read_bytes()
    assert json.loads(raw) == REPORT
    expect(page.locator("#na-review details")).to_contain_text(sha256(raw).hexdigest())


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
