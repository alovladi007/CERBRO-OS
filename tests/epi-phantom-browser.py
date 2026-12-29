"""Exercise the public water phantom route with local assets only. No scanner file needed."""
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
REPORT = (ROOT / "docs/EPI-WATER-PHANTOM-RESULTS.json").read_bytes()
DIGEST = sha256(REPORT).hexdigest()


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert page.locator("main").evaluate("el => el.scrollWidth <= el.clientWidth+1")


def check(page, origin):
    page.goto(origin + "app/#research-labs/epi-phantom")
    page.locator("#epi-dvars").wait_for()
    assert page.locator("main h1").inner_text() == "Water phantom MRI"
    assert page.locator("#epi-dvars").inner_text() == "0.004654"
    assert page.locator("#epi-plot [data-epi-row]").count() == 8
    summary = page.locator("#epi-summary").inner_text()
    for text in ["141 adjacent pairs", "4.196831", "3.262565", "3.257911", "28 sector pairs",
                 "0.017017", "0.039244", "2.31 times"]:
        assert text in summary
    assert "13,575" in page.locator("#epi-audit").inner_text()
    assert "Sector 1" in page.locator("#epi-detail").inner_text()
    assert "SliceEncodingDirection" in page.locator("main").inner_text()
    assert "no neuronal signal" in page.locator("main").inner_text()
    assert page.locator("main a[href$='EPI-WATER-PHANTOM-PLAN.md']").count() == 1
    assert page.locator("main a[href$='EPI-WATER-PHANTOM-RESULTS.md']").count() == 1
    assert page.locator("main a[href$='/ds000172/versions/1.0.1']").count() == 1
    fits(page)

    page.locator("#epi-sector").press("End")
    assert page.locator("#epi-sector:focus").count() == 1
    assert page.locator("#epi-sector").input_value() == "8"
    assert "0.212868" in page.locator("#epi-detail").inner_text()
    assert "0.244676" in page.locator("#epi-selection").text_content()
    page.locator("#epi-grid").press("End")
    assert page.locator("#epi-grid").input_value() == "native"
    assert "3.275409" in page.locator("#epi-status").inner_text()
    assert page.locator("#epi-dvars").inner_text() == "0.002518"
    assert "0.212813" in page.locator("#epi-detail").inner_text()
    assert "No fitted nuisance model" in page.locator("#epi-summary").inner_text()
    assert "0.039244" not in page.locator("#epi-summary").inner_text()

    page.locator("#epi-sectors summary").press("Enter")
    page.keyboard.press("Tab")
    assert page.locator("#epi-table [role='region']:focus").count() == 1
    assert page.locator("#epi-table tbody tr").count() == 8
    assert "0.244611" in page.locator("#epi-table tbody tr").last.inner_text()
    page.locator("#epi-checks summary").press("Enter")
    assert "0.050785 mm" in page.locator("#epi-checks").inner_text()
    assert "134 residual degrees" in page.locator("#epi-checks").inner_text()
    page.locator("#epi-source summary").press("Enter")
    assert DIGEST in page.locator("#epi-source").inner_text()
    fits(page)

    with page.expect_download() as report:
        page.locator("#epi-export").press("Enter")
    assert report.value.path().read_bytes() == REPORT
    with page.expect_download() as sectors:
        page.locator("#epi-csv").press("Enter")
    with sectors.value.path().open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    assert len(rows) == 8
    assert {row["grid"] for row in rows} == {"native"}
    assert {row["report_sha256"] for row in rows} == {DIGEST}
    assert sum(int(row["voxels"]) for row in rows) == 13575
    assert float(rows[7]["rms_reversed"]) == json.loads(REPORT)["nativeOrders"]["k-"]["sectorRmsShift"][7]

    page.locator("#epi-reset").press("Enter")
    assert page.locator("#epi-grid:focus").count() == 1
    assert page.locator("#epi-sector").input_value() == "1"
    assert page.locator("#epi-dvars").inner_text() == "0.004654"
    assert "0.244676" in page.locator("#epi-table tbody tr").last.inner_text()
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
