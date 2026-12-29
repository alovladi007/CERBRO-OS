"""Check interval comparison, opt-in example and exact public download independently of pairwise choices."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
RAW = (ROOT/"docs/NEONATAL-INTERVAL-RESULTS.json").read_bytes()
REPORT = json.loads(RAW)
ROUTE = "app/#research-labs/neonatal-agreement"
RELEASE = "1e65858cd92c7244b051ee98a3f761a15ca8c170"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def percent(x):
    return f"{100*x:.2f}%"


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    for selector in ("#na-intervals", "#na-interval-control", "#na-interval-results", "#na-interval-example"):
        assert page.locator(selector).evaluate("el => el.scrollWidth <= el.clientWidth + 1")


def check_rule(page, rule):
    result = REPORT["rules"][rule]
    expect(page.locator("#na-interval-rule")).to_have_value(rule)
    box = page.locator("#na-interval-results")
    expect(box).to_contain_text(f'{result["matchedIntervals"]:,} of {result["positiveIntervals"]:,}')
    expect(box).to_contain_text(f'{percent(result["pooledFraction"])} pooled')
    expect(box.locator(".result-big")).to_contain_text(percent(result["recordingMean"]["value"]))
    expect(box.locator(".metric strong")).to_have_text([
        f'{result[k]:,}' for k in ("eligibleCandidates", "matchedTrios", "matchedIntervals", "unmatchedIntervals")
    ])
    expect(page.locator("#na-interval-status")).to_contain_text(f'{result["matchedTrios"]} trios')
    expect(box.locator('[aria-current="true"]')).to_have_attribute("data-rule", rule)
    for key, row in REPORT["rules"].items():
        figure = box.locator(f'[data-rule="{key}"]')
        mean = row["recordingMean"]
        expect(figure).to_contain_text(percent(mean["value"]))
        expect(figure).to_contain_text(" to ".join(map(percent, mean["bootstrap95"])))
    expect(page.locator("#na-interval-example")).to_contain_text(
        "0 of 5 matched" if rule == "half" else "3 of 5 matched")
    fits(page)


def review(page, origin):
    page.goto(origin+ROUTE)
    panel = page.locator("#na-intervals")
    expect(panel).to_be_visible()
    expect(panel).to_contain_text("same 79 recordings")
    expect(panel).to_contain_text("22 recordings with no positive marks")
    expect(panel).to_contain_text("27,722 of 39,259")
    expect(panel).to_contain_text("70.61%")
    expect(panel).to_contain_text("122 intervals")
    expect(panel).to_contain_text("833 unmatched intervals are withheld")
    expect(panel).to_contain_text("fewer than five recordings")
    expect(panel).to_contain_text(sha256(RAW).hexdigest())
    assert REPORT["protocol"] in panel.get_by_role("link", name="Interval plan").get_attribute("href")
    assert RELEASE in panel.get_by_role("link", name="Study report").get_attribute("href")
    assert RELEASE in panel.get_by_role("link", name="Published JSON").get_attribute("href")
    selector = page.locator("#na-interval-rule")
    expect(selector).to_have_accessible_name("Minimum shared time")
    expect(selector).to_have_attribute("aria-controls", "na-interval-results na-interval-example")
    expect(page.locator("#na-interval-status")).to_have_attribute("role", "status")
    check_rule(page, "third")
    control = page.locator("#na-interval-control")
    for label in ("one-third rule only", "39.83%", "3.85%", "1.68% to 6.57%", "+35.98 pp",
                  "+26.39 pp to +45.78 pp", "10,000"):
        expect(control).to_contain_text(label)
    fixed = control.inner_text()
    page.locator("#na-pair").select_option("BC")
    page.locator("#na-radius").select_option("10")
    original = page.locator("#na-counts").inner_text()
    demo, example = page.locator("#na-interval-demo"), page.locator("#na-interval-example")
    expect(example).to_be_hidden()
    demo.press("Enter")
    expect(demo).to_have_attribute("aria-expanded", "true")
    expect(example).to_be_visible()
    expect(example).to_contain_text("Generated example")
    for key, rule in (("Home", "any"), ("ArrowDown", "third"), ("ArrowDown", "half")):
        selector.press(key)
        expect(selector).to_be_focused()
        check_rule(page, rule)
        assert control.inner_text() == fixed
        assert page.locator("#na-counts").inner_text() == original
    demo.press("Enter")
    expect(example).to_be_hidden()
    expect(demo).to_have_attribute("aria-expanded", "false")
    with page.expect_download() as result:
        page.locator("#na-interval-export").press("Enter")
    file = result.value
    assert file.suggested_filename == "Cerebro-Neonatal-Intervals.json"
    assert file.path().read_bytes() == RAW
    expect(page.locator("#na-export")).to_be_enabled()


def altered_aggregate(page, origin):
    # A byte change in the optional study must leave the original study and its export available.
    asset = (ROOT/"web/lib/neonatal-intervals-evidence.mjs").read_text()
    modified = asset.replace('"fragmentedIntervals": 122', '"fragmentedIntervals": 123', 1)
    assert modified != asset
    page.route("**/neonatal-intervals-evidence.mjs",
               lambda route: route.fulfill(content_type="text/javascript", body=modified))
    page.goto(origin+ROUTE)
    expect(page.locator("#na-review")).to_contain_text("interval follow-up failed verification")
    expect(page.locator("#na-interval-export")).to_have_count(0)
    expect(page.locator("#na-export")).to_be_enabled()
    expect(page.locator("#na-control")).to_contain_text("+3.75 pp")


with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=ROOT/"web")) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}/"
    try:
        with sync_playwright() as tool:
            browser = tool.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
            expect.set_options(timeout=120000)
            for width, case in ((1366, review), (390, review), (390, altered_aggregate)):
                page = browser.new_page(viewport={"width": width, "height": 920}, service_workers="block")
                page.set_default_timeout(120000)
                errors = []
                page.on("pageerror", lambda exc: errors.append(str(exc)))
                page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(origin)
                           else route.abort())
                case(page, origin)
                assert not errors, errors
                page.close()
                print(width, case.__name__, "verified", flush=True)
            browser.close()
    finally:
        server.shutdown()
