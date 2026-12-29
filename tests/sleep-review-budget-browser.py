"""Exercise the public Sleep Telemetry review queues. No recordings are inputs."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright


WEB = Path(__file__).resolve().parents[1]/"web"
EVIDENCE = WEB/"lib/sleep-review-budget-evidence.mjs"
RAW = EVIDENCE.read_text().split("export const reviewBudget", 1)[1].split("=", 1)[1]
REPORT = json.loads(RAW.strip().removesuffix(";"))


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def layout(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    tables = page.locator("#budget-results .table-wrap")
    expect(tables).to_have_count(3)
    for wrapper in tables.all():
        assert wrapper.get_attribute("tabindex") == "0"
        assert wrapper.get_attribute("aria-label")
        assert wrapper.locator("th[scope=row]").count() >= 3


def check_rows(page, rule, partition):
    cells = (REPORT["byStage"] if partition == "stage" else
             [REPORT["byPosition"][p] for p in ("change", "stable", "unpaired")])
    rows = page.locator("#budget-pool table").first.locator("tbody tr")
    expect(rows).to_have_count(len(cells))
    for i, cell in enumerate(cells):
        actual = rows.nth(i).locator("td").all_text_contents()
        assert actual[:5] == [f"{value:,}" for value in (cell["epochs"], cell[rule]["selected"],
                                                        cell["errors"], cell[rule]["found"], cell[rule]["missed"])]
        assert actual[5] == f'{100*cell[rule]["found"]/cell["errors"]:.2f}%'
    chosen = REPORT["total"][rule]
    expect(page.locator("#budget-status")).to_contain_text(
        f'{chosen["found"]:,} disagreements found and {chosen["missed"]:,} missed')
    expect(page.locator("#budget-primary")).to_contain_text(
        f'{100*REPORT["comparisons"]["marginUniform"]["difference"]:+.2f} pp')
    layout(page)


def review(page, origin):
    page.goto(origin+"app/#research-labs/sleep-review-budget")
    expect(page.locator("#budget-results")).to_be_visible()
    expect(page.locator("h1").first).to_contain_text("10%")
    expect(page.locator("#budget-chart")).to_contain_text("Uniform expectation")
    for method in ("margin", "uniform", "disagreement"):
        item = REPORT["means"][method]
        expect(page.locator("#budget-chart")).to_contain_text(
            f'{100*item["coverage"]:.2f}% coverage · {100*item["yield"]:.2f}% yield')
    expect(page.locator("#budget-results")).to_contain_text("No second reader")
    page.locator("#budget-contrasts summary").press("Enter")
    expect(page.locator("#budget-contrasts")).to_contain_text("10,000 bootstrap draws")
    for comparison in REPORT["comparisons"].values():
        lower, upper = comparison["interval"]
        expect(page.locator("#budget-contrasts")).to_contain_text(f"{100*lower:+.2f} pp to {100*upper:+.2f} pp")
    rule = page.locator("#budget-rule")
    partition = page.locator("#budget-partition")
    expect(rule).to_have_accessible_name("Ranking rule")
    expect(partition).to_have_accessible_name("Group by")
    check_rows(page, "margin", "position")
    expect(page.locator("#budget-pool")).to_contain_text("No usable predecessor")
    page.locator("#budget-swaps summary").press("Enter")
    rule.press("ArrowDown")
    expect(rule).to_be_focused()
    expect(rule).to_have_value("disagreement")
    expect(page.locator("#budget-swaps table")).to_be_visible()
    check_rows(page, "disagreement", "position")
    partition.press("ArrowDown")
    expect(partition).to_be_focused()
    expect(partition).to_have_value("stage")
    check_rows(page, "disagreement", "stage")
    expect(page.locator("#budget-pool")).to_contain_text("Deep (3 + 4)")
    rule.press("ArrowUp")
    check_rows(page, "margin", "stage")
    page.locator("#budget-checks summary").press("Enter")
    expect(page.locator("#budget-checks")).to_contain_text(REPORT["protocol"])
    expect(page.locator("#budget-checks")).to_contain_text("45,446 complete epochs")
    layout(page)
    with page.expect_download() as event:
        page.locator("#budget-export").press("Enter")
    download = event.value
    assert download.suggested_filename == "Cerebro-Sleep-Review-Budget.json"
    raw = download.path().read_bytes()
    assert json.loads(raw) == REPORT
    expect(page.locator("#budget-checks")).to_contain_text(sha256(raw).hexdigest())
    page.locator('#budget-results a[href="#research-labs/sleep-stage-mix"]').press("Enter")
    expect(page.locator("#sm-review")).to_be_visible()


with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=WEB)) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}/"
    try:
        with sync_playwright() as tool:
            browser = tool.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                           args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
            expect.set_options(timeout=90000)
            for width in (1440, 390):
                page = browser.new_page(viewport={"width": width, "height": 920}, service_workers="block")
                page.set_default_timeout(90000)
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.on("request", lambda r: errors.append("Unexpected submission") if r.post_data else None)
                page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin) else r.abort())
                review(page, origin)
                assert not errors, errors
                page.close()
                print(width, "verified", flush=True)
            browser.close()
    finally:
        server.shutdown()
