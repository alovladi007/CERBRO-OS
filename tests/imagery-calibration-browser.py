"""Verify all paired imagery choices, keyboard navigation, mobile layout and exact group export."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
MODULE = ROOT / "web/lib/imagery-calibration-evidence.mjs"
REPORT = json.loads(MODULE.read_text().split(" = ", 1)[1].strip().removesuffix(";"))


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    wrappers = page.locator("#ic-review .table-wrap")
    assert wrappers.count() == 3
    for wrapper in wrappers.all():
        assert wrapper.get_attribute("tabindex") == "0"
        assert wrapper.get_attribute("aria-label")


def review(page, origin):
    page.goto(origin + "app/#research-labs/imagery-calibration")
    panel = page.locator("#ic-comparison")
    expect(panel).to_contain_text("+4.78 pp")
    expect(panel).to_contain_text("+1.58 pp to +8.10 pp")
    expect(page.locator("#ic-plot")).to_contain_text("61.50%")
    expect(page.locator("#ic-review")).to_contain_text("-0.40 pp")
    expect(page.locator("#ic-review")).to_contain_text("11 did worse")
    expect(page.locator("#ic-review")).to_contain_text("original holdout remained sealed")
    scope, pair = page.locator("#ic-condition"), page.locator("#ic-pair")
    expect(scope).to_have_accessible_name("Input or control")
    expect(pair).to_have_accessible_name("Methods")
    assert pair.input_value() == "blend-personal"
    fits(page)
    for j, key in enumerate(("post", "pre", "anterior", "realMinusShuffled")):
        if j:
            scope.press("ArrowDown")
            expect(scope).to_be_focused()
        assert scope.input_value() == key
        contrasts = REPORT["contrasts"][key]
        seen = set()
        for position in range(len(contrasts)):
            if position:
                pair.press("ArrowDown")
                expect(pair).to_be_focused()
            selected = pair.input_value()
            seen.add(selected)
            record = contrasts[selected]
            text = panel.inner_text()
            assert f"{record['value'] * 100:+.2f} pp" in text
            expect(panel.locator(".metric strong")).to_have_text(
                [str(record[k]) for k in ("improved", "tied", "declined")] +
                [f"{sum(record[k]):,}" for k in ("corrected", "lost")])
            expect(panel.locator("table").last.locator("tr").last.locator("td").last).to_have_text(
                f"{REPORT['testTrials'] * record['repeats']:,}")
        assert seen == set(contrasts)
        fits(page)
    expect(panel).to_contain_text("32 times")
    expect(panel).to_contain_text("donor learned from genuine labels")
    page.locator("#ic-review details summary").press("Enter")
    expect(page.locator("#ic-review details")).to_contain_text(REPORT["tensors"])
    fits(page)
    with page.expect_download() as result:
        page.locator("#ic-export").press("Enter")
    file = result.value
    assert file.suggested_filename == "Cerebro-Imagery-Calibration.json"
    raw = file.path().read_bytes()
    assert json.loads(raw) == REPORT
    expect(page.locator("#ic-review details")).to_contain_text(sha256(raw).hexdigest())
    scope.press("Home")
    assert pair.input_value() == "blend-personal"
    expect(panel).to_contain_text("+4.78 pp")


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
