"""Local-only route, controls, accessible tables and aggregate exports at phone and desktop widths."""
import csv
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert page.locator("main").evaluate("el => el.scrollWidth <= el.clientWidth+1")


def check(page, origin):
    page.goto(origin+"app/#research-labs/connectome-contrasts")
    page.locator("#cc-gain").wait_for()
    assert page.locator("main h1").inner_text() == "EEG and fMRI differences"
    assert page.locator("#cc-gain").inner_text() == "−0.003273%"
    summary = page.locator("#cc-summary").inner_text()
    assert "691 pairs" in summary and "−0.015862% to +0.001641%" in summary
    assert "11,583 of 19,999" in page.locator("#cc-identity").inner_text()
    assert "−0.001884%" in page.locator("#cc-within").inner_text()
    assert page.locator("#cc-centers [data-center]").count() == 4
    assert page.locator("#cc-centers [aria-current=true]").get_attribute("data-center") == "64Ch3T"
    assert "325 pairs" in page.locator("#cc-detail").inner_text()
    assert page.locator("main a[href$='CONNECTOME-CONTRASTS-PLAN.md']").count() == 1
    assert page.locator("main a[href$='CONNECTOME-CONTRASTS-RESULTS.md']").count() == 1
    assert page.locator("main a[href='#research-labs/state-replay']").count() == 1
    fits(page)

    page.locator("#cc-comparator").press("End")
    assert page.locator("#cc-comparator").input_value() == "mismatch"
    assert page.locator("#cc-gain").inner_text() == "−0.002420%"
    assert "Both target people are excluded" in page.locator("#cc-summary").inner_text()
    page.select_option("#cc-center", "64Ch7T")
    assert "36 pairs" in page.locator("#cc-detail").inner_text()
    assert "63 people" in page.locator("#cc-detail").inner_text()
    assert page.locator("#cc-centers [aria-current=true]").get_attribute("data-center") == "64Ch7T"
    page.select_option("#cc-atlas", "destrieux")
    assert "10,878" in page.locator("#cc-summary").inner_text()
    assert "+0.000051%" in page.locator("#cc-within").inner_text()
    page.select_option("#cc-scenario", "raw")
    assert page.locator("#cc-gain").inner_text() == "−0.002218%"
    page.select_option("#cc-scenario", "firstSession")
    assert page.locator("#cc-gain").inner_text() == "−0.000625%"
    assert "72 sessions" in page.locator("#cc-summary").inner_text()
    assert "Point estimate only" in page.locator("#cc-summary").inner_text()
    assert "75 sessions" in page.locator("#cc-within").inner_text()
    page.locator("#cc-errors summary").press("Enter")
    page.keyboard.press("Tab")
    assert page.locator("#cc-table .table-wrap:focus").count() == 1
    assert page.locator("#cc-table tbody tr").count() == 5
    assert "Kernel MSE" not in page.locator("#cc-table").inner_text()
    page.locator("#cc-methods summary").press("Enter")
    assert "10,000 bootstrap" in page.locator("#cc-methods").inner_text()
    fits(page)

    with page.expect_download() as output:
        page.click("#cc-export")
    report = json.loads(output.value.path().read_text(encoding="utf-8"))
    assert report["selection"] == dict(atlas="destrieux", scenario="firstSession",
                                       comparator="mismatch", center="64Ch7T")
    assert report["report"]["coverage"]["totals"] == dict(people=72, sessions=121,
                                                           personPairs=691, sessionPairs=72)
    assert set(report["report"]["results"]) == {"desikan", "destrieux"}
    with page.expect_download() as output:
        page.click("#cc-csv")
    with output.value.path().open(encoding="utf-8", newline="") as stream:
        rows = list(csv.DictReader(stream))
    assert len(rows) == 5 and rows[-1]["people"] == "72" and rows[-1]["sessions_used"] == "72"
    assert rows[-1]["gain_vs_zero_p025"] == "" and rows[-1]["kernel_mse"] == ""
    assert float(rows[-1]["gain_vs_mismatch"]) == report["report"]["results"]["destrieux"][
        "firstSession"]["pooled"]["gainVsMismatch"]

    page.locator("#cc-reset").press("Enter")
    assert page.locator("#cc-atlas:focus").count() == 1
    assert page.locator("#cc-gain").inner_text() == "−0.003273%"
    assert "Kernel MSE" in page.locator("#cc-table").inner_text()
    assert page.locator("#cc-center").input_value() == "64Ch3T"
    fits(page)
    page.locator('main a[href="#research-labs/connectome"]').click()
    page.locator("#fc-contrasts").wait_for()
    page.locator("#fc-contrasts").press("Enter")
    page.locator("#cc-gain").wait_for()
    assert page.locator("#cc-gain").inner_text() == "−0.003273%"


def run():
    web = Path(__file__).resolve().parents[1] / "web"
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=web)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        origin = f"http://127.0.0.1:{server.server_port}/"
        try:
            with sync_playwright() as api:
                browser = api.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                    args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--renderer-process-limit=1"])
                for width in (1440, 360):
                    page = browser.new_page(viewport=dict(width=width, height=940), service_workers="block")
                    errors = []
                    page.on("pageerror", lambda exc: errors.append(str(exc)))

                    def guard(route):
                        if route.request.method == "GET" and route.request.url.startswith(origin):
                            route.continue_()
                        else:
                            errors.append("Unexpected request")
                            route.abort()

                    page.route("**/*", guard)
                    page.set_default_timeout(45000)
                    check(page, origin)
                    assert not errors, errors
                    page.close()
                    print(width, "verified", flush=True)
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    run()
