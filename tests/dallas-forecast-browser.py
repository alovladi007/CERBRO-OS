"""Exercise the Dallas aggregate route with local assets only. No study workbook needed."""
import csv
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
REPORT = (ROOT / "docs/DALLAS-FORECAST-RESULTS.json").read_bytes()
DIGEST = sha256(REPORT).hexdigest()


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert page.locator("main").evaluate("el => el.scrollWidth <= el.clientWidth+1")


def check(page, origin):
    page.goto(origin + "app/#research-labs/dallas-forecast")
    page.locator("#dallas-estimate").wait_for()
    assert page.locator("main h1").inner_text() == "MRI and word recall"
    assert page.locator("#dallas-estimate").inner_text() == "+0.00205"
    assert page.locator("#dallas-bounds").inner_text() == "−0.00134 to +0.00415"
    assert page.locator("#dallas-interval").inner_text() == "−0.05436 to +0.10352"
    assert "74 of 108" in page.locator("#dallas-attendance").inner_text()
    assert "5.305 years" in page.locator("#dallas-attendance").inner_text()
    assert "original analysis remains blocked" in page.locator("#dallas-correction").inner_text()
    for path in ["DALLAS-FORECAST-PLAN.md", "DALLAS-FORECAST-AMENDMENT.md", "DALLAS-FORECAST-RESULTS.md",
                 "/ds004856/versions/1.3.0", "/ds004856/versions/1.2.0"]:
        assert page.locator(f"main a[href$='{path}']").count() == 1
    fits(page)

    page.locator("#dallas-all summary").press("Enter")
    page.keyboard.press("Tab")
    assert page.locator("#dallas-forecasts [role='region']:focus").count() == 1
    assert page.locator("#dallas-forecasts tbody tr").count() == 5
    assert "1.65346" in page.locator("#dallas-forecasts").inner_text()
    page.locator("#dallas-outcome").press("End")
    assert page.locator("#dallas-outcome:focus").count() == 1
    assert page.locator("#dallas-outcome").input_value() == "H"
    assert page.locator("#dallas-estimate").inner_text() == "+0.00146"
    assert "0.25641" in page.locator("#dallas-forecasts").inner_text()
    assert "69 of 108" in page.locator("#dallas-attendance").inner_text()
    assert "5.08 years" in page.locator("#dallas-attendance").inner_text()
    assert "39 missing outcomes" in page.locator("#dallas-comparison").inner_text()
    page.locator("#dallas-contrast").select_option("joint")
    assert page.locator("#dallas-estimate").inner_text() == "−0.07464"
    assert "below zero" in page.locator("#dallas-comparison").inner_text()
    assert "could change" in page.locator("#dallas-comparison").inner_text()
    page.locator("#dallas-contrast").press("End")
    assert page.locator("#dallas-contrast:focus").count() == 1
    assert page.locator("#dallas-estimate").inner_text() == "+0.13159"
    assert "parts per thousand" in page.locator("#dallas-status").text_content()
    page.locator("#dallas-outcome").press("Home")
    assert page.locator("#dallas-estimate").inner_text() == "+1.21511"
    assert "most favorable" in page.locator("#dallas-comparison").inner_text()
    page.locator("#dallas-coverage summary").press("Enter")
    assert page.locator("#dallas-coverage tbody tr").count() == 4
    assert "67" in page.locator("#dallas-coverage tbody tr").last.inner_text()
    page.locator("#dallas-methods summary").press("Enter")
    assert "penalty of 10" in page.locator("#dallas-methods").inner_text()
    page.locator("#dallas-source summary").press("Enter")
    assert DIGEST in page.locator("#dallas-source").inner_text()
    fits(page)

    with page.expect_download() as aggregate:
        page.locator("#dallas-export").press("Enter")
    assert aggregate.value.path().read_bytes() == REPORT
    with page.expect_download() as comparisons:
        page.locator("#dallas-csv").press("Enter")
    with comparisons.value.path().open(encoding="utf-8", newline="") as file:
        rows = list(csv.DictReader(file))
    assert len(rows) == 10
    assert all(row["report_sha256"] == DIGEST for row in rows)
    assert float(rows[4]["delta"]) == json.loads(REPORT)["outcomes"]["C"]["contrasts"][-1]["delta"]
    assert rows[-1]["observed"] == "69" and rows[-1]["missing"] == "39"

    page.locator("#dallas-reset").press("Enter")
    assert page.locator("#dallas-outcome:focus").count() == 1
    assert page.locator("#dallas-contrast").input_value() == "addition"
    assert page.locator("#dallas-estimate").inner_text() == "+0.00205"
    fits(page)


def run():
    handler = partial(Quiet, directory=ROOT / "web")
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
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
