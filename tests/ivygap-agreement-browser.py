"""IvyGAP aggregate selection, keyboard controls, narrow layout, stop record and exact export."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
MODULE = ROOT / "web/lib/ivygap-agreement-evidence.mjs"
REPORT = json.loads(MODULE.read_text().split(" = ", 1)[1].strip().removesuffix(";"))
AUDIT = (ROOT/"docs/IVYGAP-CONSISTENCY-RESULTS.json").read_bytes()


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    wrapper = page.locator('#ia-review .table-wrap[aria-label="Regional loss summaries"]')
    expect(wrapper).to_have_attribute("tabindex", "0")
    expect(wrapper).to_have_accessible_name("Regional loss summaries")
    expect(wrapper.locator("tbody tr")).to_have_count(5)
    expect(wrapper).to_contain_text("Withheld · 29 failed checks")


def counting_audit(page):
    page.locator("#ia-explain").press("Enter")
    panel = page.locator("#ia-audit")
    expect(panel).to_be_focused()
    expect(panel).to_have_accessible_name("Whole-tumor counting audit")
    expect(panel).to_contain_text("All 29 earlier failures stand")
    expect(panel).to_contain_text("28 of 28 eligible rows")
    rule, example = panel.locator("#ia-count-rule"), panel.locator("#ia-example")
    expect(rule).to_have_accessible_name("Counting rule")
    expect(example).to_have_accessible_name("Generated example")
    observed, demo = panel.locator("#ia-audit-result"), panel.locator("#ia-demo")
    for name, key, count in (("pooled", "Home", 28), ("binary", "ArrowDown", 0)):
        rule.press(key)
        expect(rule).to_be_focused()
        expect(rule).to_have_value(name)
        expect(observed).to_contain_text(f"{count} of 28 eligible rows fit this rule")
        for control, action, total in (("disagree", "Home", 7), ("agree", "ArrowDown", 6)):
            example.press(action)
            expect(example).to_be_focused()
            expect(example).to_have_value(control)
            matched = total if name == "binary" else 6
            expect(demo).to_contain_text(f"Generated example · {matched} of {total} tumor locations count")
            expect(demo.locator("svg g")).to_have_count(total+2)
            expect(observed).to_contain_text(f"{count} of 28")
            expect(panel.locator("#ia-audit-status")).to_contain_text(f"{matched} of {total}")
            expect(page.locator("#ia-result")).to_contain_text("Whole tumor · withheld")
            expect(page.locator("#ia-denominator")).to_be_disabled()
            fits(page)
    method = panel.locator("#ia-audit-method")
    method.locator("summary").press("Enter")
    table = method.locator(".table-wrap")
    expect(table).to_have_accessible_name("Counting rule outcomes")
    expect(table).to_have_attribute("tabindex", "0")
    expect(table.locator("tbody tr")).to_have_count(6)
    expect(table.locator("tbody tr").filter(has_text="Pooled same-label only").locator("td")).to_have_text(["28"]*3)
    expect(method).to_contain_text("±0.000001")
    expect(method).to_contain_text(sha256(AUDIT).hexdigest())
    fits(page)
    with page.expect_download() as result:
        panel.locator("#ia-audit-export").press("Enter")
    assert result.value.suggested_filename == "Cerebro-IvyGAP-Consistency.json"
    assert result.value.path().read_bytes() == AUDIT


def review(page, origin):
    page.goto(origin+"app/#research-labs/ivygap-agreement")
    expect(page.locator("#ia-review")).to_contain_text("All 29 whole-tumor rows failed")
    region, mode = page.locator("#ia-region"), page.locator("#ia-denominator")
    expect(region).to_have_accessible_name("Tumor region")
    expect(mode).to_have_accessible_name("Low-overlap denominator")
    result = page.locator("#ia-result")
    expect(result).to_contain_text("14.04")
    expect(result).to_contain_text("10.87 to 17.88")
    expect(result).to_contain_text("12.69 to 22.36")
    for i, key in enumerate(("ET", "NET", "ED", "TC", "WT")):
        region.press("ArrowDown" if i else "Home")
        expect(region).to_be_focused()
        assert region.input_value() == key
        x = REPORT["regions"][key]
        if key == "WT":
            expect(mode).to_be_disabled()
            expect(result).to_contain_text("Whole tumor · withheld")
            expect(result.locator("#ia-rate")).to_have_count(0)
            expect(result.locator("#ia-loss")).to_have_count(0)
            expect(page.locator("#ia-status")).to_contain_text("Withheld after 29 failed checks")
        else:
            expect(mode).to_be_enabled()
            expect(result).to_contain_text(f"{x['counts']['validated']} of 31")
            for k in ("residual", "dice", "mismatch", "loss"):
                m = x["means"][k]
                expect(result).to_contain_text(f"{100*m['value']:.2f}")
                expect(result).to_contain_text(" to ".join(f"{100*v:.2f}" for v in m["bootstrap95"]))
            for value, action in [("joint", "Home"), ("amongClose", "ArrowDown")]:
                mode.press(action)
                expect(mode).to_be_focused()
                assert mode.input_value() == value
                rate = x[value]
                expect(page.locator("#ia-rate")).to_contain_text(f"{rate['cases']} of {rate['total']}")
                expect(page.locator("#ia-rate")).to_contain_text(
                    " to ".join(f"{100*v:.2f}%" for v in rate["wilson95"]))
        fits(page)
    counting_audit(page)
    region.press("Home")
    expect(mode).to_be_enabled()
    expect(page.locator("#ia-rate")).to_contain_text("3 of 4")
    page.locator("#ia-checks summary").press("Enter")
    for field in ("protocol", "stop", "amendment"):
        expect(page.locator("#ia-checks")).to_contain_text(REPORT[field])
    fits(page)
    with page.expect_download() as result:
        page.locator("#ia-export").press("Enter")
    file = result.value
    assert file.suggested_filename == "Cerebro-IvyGAP-Agreement.json"
    raw = file.path().read_bytes()
    assert json.loads(raw) == REPORT
    expect(page.locator("#ia-checks")).to_contain_text(sha256(raw).hexdigest())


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
