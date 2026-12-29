"""Exercise the public sleep exclusion totals, scenarios and verification failure."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
RAW = (ROOT / "docs/SLEEP-COVERAGE-RESULTS.json").read_bytes()
REPORT = json.loads(RAW)
MODULE = (ROOT / "web/lib/sleep-coverage-evidence.mjs").read_text()
CHANGED = MODULE.replace('"amplitude": 2856', '"amplitude": 2857')
assert CHANGED != MODULE


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def local(route, origin, tamper):
    url = route.request.url
    if not url.startswith(origin):
        route.abort()
    elif tamper and url.split("?")[0].endswith("/sleep-coverage-evidence.mjs"):
        route.fulfill(status=200, content_type="text/javascript", body=CHANGED)
    else:
        route.continue_()


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    for key in ("stage", "net", "export"):
        assert page.locator("#coverage-"+key).evaluate("el => el.getBoundingClientRect().right <= innerWidth+1")


def review(page):
    stage = page.locator("#coverage-stage")
    compare = page.locator("#coverage-reproduce")
    prefix = "#research-labs/reproduce/telemetry/sleepCoverage/"
    choices = {"W": "wake", "1": "stage1", "2": "stage2", "3+4": "deep", "R": "rem"}
    net = page.locator("#coverage-net")
    results = page.locator("#coverage-results")
    cancel = page.locator("#coverage-cancel")
    scenario = page.locator("#coverage-scenario")
    expect(stage).to_have_accessible_name("Reference stage for coverage")
    expect(net).to_have_accessible_name("Excluded net correct count")
    expect(results).to_contain_text("2,856 of 42,691 excluded")
    expect(results).to_contain_text("6.69%")
    expect(results).to_contain_text("−5.18 to +8.20")
    expect(compare).to_have_attribute("href", prefix+"all")
    expect(compare).to_contain_text("rated exclusions")
    cancel.press("Enter")
    expect(net).to_have_value("-644")
    expect(scenario).to_contain_text("0.00 percentage points.")
    net.press("Home")
    expect(scenario).to_contain_text("−5.18 percentage points")
    net.press("End")
    expect(scenario).to_contain_text("+8.20 percentage points")
    page.locator("#coverage-zero").press("Enter")
    expect(net).to_have_value("0")
    fits(page)
    for key, row in zip(REPORT["stages"], REPORT["stageResults"], strict=True):
        stage.press("ArrowDown")
        expect(stage).to_be_focused()
        expect(stage).to_have_value(key)
        expect(compare).to_have_attribute("href", prefix+choices[key])
        expect(compare).to_contain_text("other four stages")
        expect(results).to_contain_text(f"{row['excluded']:,} of {row['rated']:,} excluded")
        expect(net).to_have_value("0")
        expect(net).to_have_attribute("max", str(row["excluded"]))
        if key == "3+4":
            expect(cancel).to_be_disabled()
            expect(page.locator("#coverage-explain")).to_contain_text("cannot cancel")
            net.press("Home")
            expect(scenario).to_contain_text("+0.36 percentage points")
        else:
            cancel.press("Enter")
            expect(net).to_have_value(str(-row["agreement"]["gain"]["net"]))
            expect(scenario).to_contain_text("0.00 percentage points.")
        fits(page)
    stage.press("Home")
    expect(stage).to_have_value("all")
    expect(net).to_have_value("0")
    page.locator("#coverage-stages summary").press("Enter")
    expect(page.locator("#coverage-stages [role=region]")).to_have_attribute("tabindex", "0")
    page.locator("#coverage-channels summary").press("Enter")
    population = page.locator("#coverage-population")
    patterns = page.locator("#coverage-patterns")
    expect(population).to_have_accessible_name("Channel counts for")
    expect(patterns).to_contain_text("2,856 of 42,691 epochs")
    population.press("ArrowDown")
    expect(population).to_have_value("complete")
    expect(patterns).to_contain_text("5,286 of 45,446 epochs")
    expect(patterns).to_contain_text("2,430 of these")
    expect(compare).to_have_attribute("href", prefix+"all")
    expect(compare).to_contain_text("rated exclusions")
    expect(results).to_contain_text("2,856 of 42,691 excluded")
    page.locator("#coverage-repeat summary").press("Enter")
    expect(page.locator("#coverage-repeat")).to_contain_text("+1.12 percentage points")
    recurrence = page.locator("#coverage-reproduce-recurrence")
    expect(recurrence).to_have_attribute("href", prefix+"recurrence")
    page.locator("#coverage-method summary").press("Enter")
    method = page.locator("#coverage-method")
    expect(method).to_contain_text("−6.10 to +8.86 points")
    expect(method).to_contain_text(sha256(RAW).hexdigest())
    fits(page)
    with page.expect_download() as saved:
        page.locator("#coverage-export").press("Enter")
    assert saved.value.suggested_filename == "Cerebro-Sleep-Coverage.json"
    assert saved.value.path().read_bytes() == RAW
    narrow = page.viewport_size["width"] == 390
    if narrow:
        recurrence.press("Enter")
    else:
        stage.select_option("3+4")
        compare.press("Enter")
    expect(page.locator("#pc-method")).to_have_value("sleepCoverage")
    expect(page.locator("#pc-condition")).to_have_value("recurrence" if narrow else "deep")
    expect(page.locator("#pc-results code")).to_have_text(sha256(RAW).hexdigest())


with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=ROOT/"web")) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}/"
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                         args=["--disable-dev-shm-usage", "--disable-gpu"])
            expect.set_options(timeout=120000)
            for width, tamper in ((1440, False), (390, False), (390, True)):
                page = browser.new_page(viewport={"width": width, "height": 920}, service_workers="block")
                page.set_default_timeout(120000)
                errors = []
                page.on("pageerror", lambda exc: errors.append(str(exc)))
                page.route("**/*", lambda route: local(route, origin, tamper))
                page.goto(origin+"app/#research-labs/sleep-validation")
                expect(page.locator("#repeat-export")).to_be_enabled()
                if tamper:
                    expect(page.locator("#sleep-coverage")).to_contain_text("could not be verified")
                    expect(page.locator("#coverage-export")).to_have_count(0)
                    expect(page.locator("#coverage-stage")).to_have_count(0)
                    expect(page.locator("#coverage-reproduce, #coverage-reproduce-recurrence")).to_have_count(0)
                else:
                    review(page)
                assert not errors, errors
                page.close()
                print("Verified", width, "tamper handling" if tamper else "coverage", flush=True)
            browser.close()
    finally:
        server.shutdown()
