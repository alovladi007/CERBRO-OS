"""Local Cork hour-choice controls, narrow layout, fallback and byte-exact aggregate export."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
RAW = (ROOT/"docs/CORK-HOUR-CHOICE-RESULTS.json").read_bytes()
RECEIPT = json.loads(RAW)
MODULE = (ROOT/"web/lib/cork-hour-choice-evidence.mjs").read_text(encoding="utf-8")
REPRODUCE = "#research-labs/reproduce/cork/corkChoices/"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")


def score(value):
    return f"{value:+.4f}"


def interval(values):
    return " to ".join(map(score, values))


def inspect(page):
    panel = page.locator("#cork-choice")
    view = panel.locator("#cork-choice-view")
    rule = panel.locator("#cork-choice-rule")
    status = panel.locator("#cork-choice-status")
    chart = panel.locator("#cork-choice-chart")
    reproduce = panel.locator("#cork-choice-reproduce")
    expect(reproduce).to_have_attribute("href", REPRODUCE+"uniform")
    expect(panel).to_contain_text("Same 16 paired infants")
    expect(panel).to_contain_text("1,920 minutes")
    expect(panel).to_contain_text("compatible with zero")
    expect(panel).to_contain_text("cannot recover missing signal")
    expect(panel.locator("#cork-choice-primary")).to_contain_text(interval(RECEIPT["observed"]["lower"]["bootstrap95"]))
    expect(view).to_have_accessible_name("What varies?")
    expect(rule).to_have_accessible_name("Selection rule")
    expect(rule).to_be_disabled()
    expect(chart.locator("svg")).to_have_count(2)
    for key in ("observed", "shuffled"):
        group = RECEIPT[key]
        expect(chart).to_contain_text(interval(group["choice95"]))
        expect(chart).to_contain_text(interval([group["lower"]["value"], group["upper"]["value"]]))
        expect(chart).to_contain_text(group["nonpositiveProbability"])
    expect(chart).not_to_contain_text("bootstrap interval")
    fits(page)
    view.press("ArrowDown")
    expect(view).to_be_focused()
    expect(rule).to_be_enabled()
    expect(view).to_have_value("infants")
    for i, pick in enumerate(("lower", "uniform", "upper")):
        if i:
            rule.press("ArrowDown")
            expect(rule).to_be_focused()
        expect(rule).to_have_value(pick)
        variant = ("minimum", "uniform", "maximum")[i]
        expect(reproduce).to_have_attribute("href", REPRODUCE+variant)
        expect(reproduce).to_contain_text("shuffle" if pick == "uniform" else variant+" vs mean")
        expect(chart).to_contain_text("10,000 draws")
        expect(chart).not_to_contain_text("Probability")
        expect(status).to_contain_text(score(RECEIPT["observed"][pick]["value"]))
        for key in ("observed", "shuffled"):
            item = RECEIPT[key][pick]
            expect(chart).to_contain_text(interval(item["bootstrap95"]))
            expect(chart).to_contain_text(score(item["value"]))
        fits(page)
    view.press("Home")
    expect(rule).to_be_disabled()
    expect(rule).to_have_value("all")
    expect(reproduce).to_have_attribute("href", REPRODUCE+"uniform")
    expect(chart).to_contain_text("Central 95% of choices")
    expect(page.locator("#cork-scope")).to_have_value("primary")
    panel.locator("#cork-choice-details summary").press("Enter")
    expect(panel).to_contain_text(sha256(RAW).hexdigest())
    fits(page)
    with page.expect_download() as transfer:
        panel.locator("#cork-choice-export").press("Enter")
    assert transfer.value.suggested_filename == "Cerebro-Cork-Hour-Choice.json"
    assert transfer.value.path().read_bytes() == RAW
    view.select_option("infants")
    rule.select_option("upper")
    reproduce.press("Enter")
    expect(page.locator("#pc-method")).to_have_value("corkChoices")
    expect(page.locator("#pc-condition")).to_have_value("maximum")
    expect(page.locator("#pc-results")).to_contain_text("0.3399306")
    expect(page.locator("#pc-save")).to_be_enabled()


def serve(route, origin, changed):
    url = route.request.url
    if not url.startswith(origin):
        route.abort()
    elif changed and url.split("?")[0].endswith("/cork-hour-choice-evidence.mjs"):
        route.fulfill(status=200, content_type="text/javascript", body=MODULE.replace("23.4%", "23.5%"))
    else:
        route.continue_()


with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=ROOT/"web")) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}/"
    try:
        with sync_playwright() as tool:
            browser = tool.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                           args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
            expect.set_options(timeout=120000)
            for width, changed in ((1440, False), (360, False), (390, True)):
                page = browser.new_page(viewport={"width": width, "height": 920}, service_workers="block")
                page.set_default_timeout(120000)
                errors = []
                page.on("pageerror", lambda exc: errors.append(str(exc)))
                page.route("**/*", lambda route: serve(route, origin, changed))
                page.goto(origin+"app/#research-labs/cork-continuity")
                expect(page.locator("#cork-export")).to_be_enabled()
                if changed:
                    expect(page.locator("#cork-choice")).to_contain_text("could not be verified")
                    expect(page.locator("#cork-choice-export")).to_have_count(0)
                    expect(page.locator("#cork-choice-reproduce")).to_have_count(0)
                    expect(page.locator("#cork-run")).to_be_enabled()
                    fits(page)
                else:
                    inspect(page)
                assert not errors, errors
                page.close()
                print("Verified", width, "fallback" if changed else "hour choice", flush=True)
            browser.close()
    finally:
        server.shutdown()
