"""Keyboard and narrow-screen review of public paired sleep results and tamper handling."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
RAW = (ROOT / "docs/SLEEP-REPEATABILITY-RESULTS.json").read_bytes()
REPORT = json.loads(RAW)


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def local(route, origin, tamper):
    url = route.request.url
    if not url.startswith(origin):
        route.abort()
    elif tamper and url.split("?")[0].endswith("/"+tamper):
        module = (ROOT / "web/lib" / tamper).read_text()
        changed = module.replace('"agreements": 30185', '"agreements": 30184')
        assert changed != module
        route.fulfill(status=200, content_type="text/javascript", body=changed)
    else:
        route.continue_()


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    assert page.locator("#repeat-basis").evaluate("el => el.getBoundingClientRect().right <= innerWidth+1")


def signed(x):
    return f"{x:+.2f}".replace("-", "−")


def review(page):
    card = page.locator("#sleep-repeatability")
    result = card.locator("#repeat-results")
    basis = card.locator("#repeat-basis")
    compare = card.locator("#repeat-reproduce")
    expect(basis).to_have_accessible_name("Comparison basis")
    expect(card).to_contain_text("30,185 of 39,835 epochs")
    expect(card).to_contain_text("462 different-person pairs")
    expect(result).to_contain_text("22 of 22")
    expect(result).to_contain_text("direction remains uncertain")
    expect(result.locator("svg[aria-hidden=true]")).to_have_count(3)
    before = result.inner_text()
    window = page.locator("#telemetry-window")
    window.select_option("sleepContext")
    expect(page.locator("#telemetry-results")).to_contain_text("39,741")
    assert result.inner_text() == before
    for i, key in enumerate(("observed", "lower", "upper")):
        if i:
            basis.press("ArrowDown")
            expect(basis).to_be_focused()
        expect(basis).to_have_value(key)
        expect(compare).to_have_attribute("href", "#research-labs/reproduce/telemetry/sleepRepeat/"+key)
        row = REPORT["observed"]["contrast"] if not i else REPORT["standardized"]["contrast"+key.title()]
        expect(card.locator("#repeat-status")).to_contain_text(signed(row["estimate"])+" points.")
        expect(result).to_contain_text(" to ".join(map(signed, row["interval"])))
        if i:
            expect(result).to_contain_text("219 of 220")
            expect(result).to_contain_text("109 of 110")
            expect(result).to_contain_text("lower endpoint’s interval spans zero")
            opposite = "Upper" if key == "lower" else "Lower"
            matched = REPORT["standardized"]["matched"+opposite]["estimate"]
            expect(result).to_contain_text(f"Same person · {opposite.lower()} bound · {matched:.2f}")
        expect(window).to_have_value("sleepContext")
        fits(page)
    basis.press("Home")
    expect(basis).to_have_value("observed")
    assert result.inner_text() == before
    card.locator("#repeat-design summary").press("Enter")
    expect(card).to_contain_text("10,000 resamples")
    expect(card).to_contain_text(sha256(RAW).hexdigest())
    fits(page)
    with page.expect_download() as saved:
        card.locator("#repeat-export").press("Enter")
    assert saved.value.suggested_filename == "Cerebro-Sleep-Repeatability.json"
    assert saved.value.path().read_bytes() == RAW
    key = "upper" if page.viewport_size["width"] == 390 else "lower"
    basis.select_option(key)
    compare.press("Enter")
    expect(page.locator("#pc-method")).to_have_value("sleepRepeat")
    expect(page.locator("#pc-condition")).to_have_value(key)
    expect(page.locator("#pc-results code")).to_have_text(sha256(RAW).hexdigest())


with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=ROOT/"web")) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}/"
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                         args=["--disable-dev-shm-usage", "--disable-gpu"])
            expect.set_options(timeout=120000)
            for width, tamper in ((1440, None), (390, None), (390, "sleep-repeatability-evidence.mjs"),
                                  (390, "sleep-checkpoint-evidence.mjs")):
                page = browser.new_page(viewport={"width": width, "height": 920}, service_workers="block")
                page.set_default_timeout(120000)
                errors = []
                page.on("pageerror", lambda exc: errors.append(str(exc)))
                page.route("**/*", lambda route: local(route, origin, tamper))
                page.goto(origin+"app/#research-labs/sleep-validation")
                expect(page.locator("#telemetry-export")).to_be_enabled()
                if tamper:
                    expect(page.locator("#sleep-repeatability")).to_contain_text("could not be verified")
                    expect(page.locator("#repeat-export")).to_have_count(0)
                    expect(page.locator("#repeat-results")).to_have_count(0)
                    expect(page.locator("#repeat-reproduce")).to_have_count(0)
                else:
                    review(page)
                assert not errors, errors
                page.close()
                print("Verified", width, tamper or "paired comparison", flush=True)
            browser.close()
    finally:
        server.shutdown()
