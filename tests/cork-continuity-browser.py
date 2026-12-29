"""Keyboard controls, grade support gates, narrow layout and exact Cork aggregate export."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
MODULE = ROOT / "web/lib/cork-continuity-evidence.mjs"
REPORT = json.loads(MODULE.read_text().split(" = ", 1)[1].strip().removesuffix(";"))


def display(value):
    return f"{value:.3f}"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")


def inspect(page, row, key):
    result = page.locator("#cork-result")
    for group in ("grade1", "grades23"):
        info = row["support"][group]
        expect(result).to_contain_text(f"{info['people']} people · {info['hours']} hours · {info['minutes']:,} minutes")
    expect(result).to_contain_text(f"{row['support']['both']} contributed to both")
    if row["status"] == "reported":
        expected = row["measures"][key]
        for group in ("grade1", "grades23", "difference"):
            item = expected[group]
            expect(result).to_contain_text(display(item["value"]))
            if item["bootstrap95"]:
                expect(result).to_contain_text(" to ".join(map(display, item["bootstrap95"])))
        expect(page.locator("#cork-status")).to_contain_text(display(expected["difference"]["value"]))
    else:
        expect(page.locator("#cork-status")).to_contain_text("Withheld")
        expect(result).to_contain_text("At least five people")
        expect(page.locator("#cork-plot")).to_have_count(0)
    fits(page)


def review(page, origin):
    page.goto(origin+"app/#research-labs/cork-continuity")
    expect(page.locator("#cork-review")).to_contain_text("cannot measure suppression")
    expect(page.locator("#cork-coverage")).to_contain_text("608,400")
    run = page.locator("#cork-run")
    group = page.locator("#cork-scope")
    metric = page.locator("#cork-measure")
    expect(run).to_have_accessible_name("Quiet run duration")
    expect(group).to_have_accessible_name("Included recordings")
    expect(metric).to_have_accessible_name("Measurement")
    for i, n in enumerate((1, 2, 3, 4, 6, 12)):
        run.press("ArrowDown" if i else "Home")
        expect(run).to_be_focused()
        expect(page.locator("#cork-example")).to_contain_text(f"{12-12//n} adjacent pairs")
        expect(page.locator("#cork-example svg rect")).to_have_count(60)
        expect(page.locator('#cork-example svg rect[height="22"]')).to_have_count(12)
    for i, kind in enumerate(("observed", "shuffled", "observedMinusShuffled", "level")):
        metric.press("ArrowDown" if i else "Home")
        expect(metric).to_be_focused()
        assert metric.input_value() == kind
        inspect(page, REPORT["primary"], kind)
    for name in ("paired", "first", "complete", "hz200", "hz256"):
        group.press("ArrowDown")
        expect(group).to_be_focused()
        assert group.input_value() == name
        expect(metric).to_be_disabled()
        assert metric.input_value() == "observed"
        inspect(page, REPORT["sensitivity"][name], "observed")
    group.press("Home")
    expect(metric).to_be_enabled()
    inspect(page, REPORT["primary"], "observed")
    page.locator("#cork-checks summary").press("Enter")
    expect(page.locator("#cork-checks")).to_contain_text(REPORT["protocol"])
    expect(page.locator("#cork-checks")).to_contain_text(REPORT["files"]["EDF_format.zip"])
    fits(page)
    with page.expect_download() as result:
        page.locator("#cork-export").press("Enter")
    file = result.value
    assert file.suggested_filename == "Cerebro-Cork-Continuity.json"
    raw = file.path().read_bytes()
    assert json.loads(raw) == REPORT
    expect(page.locator("#cork-checks")).to_contain_text(sha256(raw).hexdigest())


with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=ROOT/"web")) as server:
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
