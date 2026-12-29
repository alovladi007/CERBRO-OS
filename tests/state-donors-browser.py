"""Loopback-only desktop and narrow donor review. Uses the published aggregate only."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
AGGREGATE = (ROOT/"docs/STATE-DONORS-RESULTS.json").read_bytes()


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    for selector in ("main", "#donor-body"):
        assert page.locator(selector).evaluate("el => el.scrollWidth <= el.clientWidth+1")


def inspect(page):
    opener = page.locator("#st-donors > summary")
    opener.wait_for()
    assert page.locator("#donor-export").count() == 0
    opener.press("Enter")
    page.locator("#donor-primary").wait_for()
    assert page.locator("#donor-primary").inner_text() == "+2.27237 points"
    assert "−0.05178 to +4.59651" in page.locator("#donor-interval").inner_text()
    assert "direction is uncertain" in " ".join(page.locator("#st-donors").inner_text().split())
    assert "15.65714%" in page.locator("#donor-comparison").inner_text()
    assert "13.38478%" in page.locator("#donor-comparison").inner_text()
    assert "0.027978257" in page.locator("#donor-bars").inner_text()
    assert "0.0002858171" in page.locator("#donor-terms").inner_text()
    fits(page)

    scenario, forecast = page.locator("#donor-scenario"), page.locator("#donor-forecast")
    forecast.press("End")
    assert forecast.input_value() == "only"
    assert page.locator("#donor-forecast:focus").count() == 1
    assert "0.041153879" in page.locator("#donor-bars").inner_text()
    assert "higher MSE than history" in page.locator("#donor-terms").inner_text()
    scenario.select_option("reverse")
    assert "lower MSE than history" in page.locator("#donor-terms").inner_text()
    assert "0.033889113" in page.locator("#donor-status").text_content()
    assert "No interval" in page.locator("#donor-comparison").inner_text()
    assert "18.40821%" in page.locator("#donor-comparison").inner_text()
    scenario.press("End")
    assert scenario.input_value() == "256Ch3T"
    assert page.locator("#donor-scenario:focus").count() == 1
    assert "3.71614 points" in page.locator("#donor-comparison").inner_text()
    assert "six donors" in page.locator("#donor-comparison").inner_text()
    assert "+2.27237" in page.locator("#donor-primary").inner_text()

    # The prior replay and the donor comparison keep independent selections.
    page.locator("#st-mode").select_option("eeg")
    assert "1.25%" in page.locator("#st-result").inner_text()
    assert scenario.input_value() == "256Ch3T"
    assert forecast.input_value() == "only"
    page.locator("#donor-values summary").press("Enter")
    page.keyboard.press("Tab")
    assert page.locator("#donor-values [role='region']:focus").count() == 1
    assert page.locator("#donor-values tbody tr").count() == 5
    page.locator("#donor-method summary").press("Enter")
    assert sha256(AGGREGATE).hexdigest() in page.locator("#donor-method").inner_text()
    assert page.locator("#donor-method a[href$='STATE-DONORS-RESULTS.md']").count() == 1
    fits(page)
    with page.expect_download() as receipt:
        page.locator("#donor-export").press("Enter")
    assert receipt.value.suggested_filename == "STATE-DONORS-RESULTS.json"
    assert receipt.value.path().read_bytes() == AGGREGATE
    opener.press("Enter")
    assert not forecast.is_visible()
    opener.press("Enter")
    assert forecast.input_value() == "only"
    page.locator("#donor-reset").press("Enter")
    assert page.locator("#donor-scenario:focus").count() == 1
    assert scenario.input_value() == "primary"
    assert forecast.input_value() == "combined"
    assert page.locator("#st-mode").input_value() == "eeg"
    fits(page)


def run():
    handler = partial(Quiet, directory=ROOT/"web")
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        origin = f"http://127.0.0.1:{server.server_port}/"
        try:
            with sync_playwright() as api:
                browser = api.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                    args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--renderer-process-limit=1"])
                for width in (1280, 360):
                    errors = []
                    page = browser.new_page(viewport=dict(width=width, height=920), service_workers="block")
                    page.on("pageerror", lambda error: errors.append(str(error)))

                    def guard(route):
                        if route.request.method == "GET" and route.request.url.startswith(origin):
                            return route.continue_()
                        errors.append("Unexpected request")
                        return route.abort()

                    page.route("**/*", guard)
                    page.set_default_timeout(45000)
                    page.goto(origin+"app/#research-labs/state-replay")
                    inspect(page)
                    assert not errors, errors
                    page.close()
                    print(width, "verified", flush=True)
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    run()
