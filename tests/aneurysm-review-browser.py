"""Keyboard and export checks on the paired aneurysm reports. Only local web assets are used."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
ORIGINAL = (ROOT / "docs/ANEURYSM-INDEX-RESULTS.json").read_bytes()
FOLLOWUP = (ROOT / "docs/ANEURYSM-EXTENSIONS-RESULTS.json").read_bytes()
BOUNDARY = (ROOT / "docs/ANEURYSM-BOUNDARY-RESULTS.json").read_bytes()


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert page.locator("main").evaluate("el => el.scrollWidth <= el.clientWidth+1")


def check(page, origin):
    page.goto(origin + "app/#research-labs/aneurysm-review")
    page.locator("#an-gap").wait_for()
    assert page.locator("main h1").inner_text() == "Aneurysm mask review"
    assert "0 of 198 masks eligible" in page.locator("#an-strict").inner_text()
    assert "150 of 198 masks included" in page.locator("#an-followup").inner_text()
    assert "47 excluded for missing units" in page.locator("main").inner_text()
    assert "Annotation method is unknown" in page.locator("main").inner_text()
    assert page.locator("#an-gap").inner_text() == "0.132209"
    assert page.locator("#an-boundary-cohort").input_value() == "primary"
    assert page.locator("#an-hd95").inner_text() == "0.480902"
    primary = page.locator("#an-boundary-results").inner_text()
    for item in ["0.463034 to 0.498384 mm", "0.907700", "9.23059%", "9.22931%"]:
        assert item in primary
    assert page.locator("#an-distance").inner_text() == "0.129630"
    assert "46,942 of 3,628,800" in page.locator("#an-tail").inner_text()
    summary = page.locator("#an-shift").inner_text()
    for item in ["77 of 104 identifiers", "85 visits", "100 masks", "600 shifts",
                 "0.999994", "0.867786", "0.120086 to 0.144491", "0.018038%"]:
        assert item in summary
    assert page.locator('main a[href="#research-labs/vascular-review"]').count() == 1
    assert page.locator('main input[type="file"]').count() == 0
    for study in ("INDEX", "EXTENSIONS"):
        for part in ("PLAN", "RESULTS"):
            assert page.locator(f'main a[href$="ANEURYSM-{study}-{part}.md"]').count() == 1
    fits(page)

    page.locator("#an-cohort").press("End")
    assert page.locator("#an-cohort:focus").count() == 1
    assert page.locator("#an-cohort").input_value() == "replication"
    assert page.locator("#an-gap").inner_text() == "0.149896"
    assert page.locator("#an-boundary-cohort").input_value() == "replication"
    assert page.locator("#an-hd95").inner_text() == "0.477356"
    assert "0.449809 to 0.506542 mm" in page.locator("#an-boundary-status").text_content()
    assert "11.29282%" in page.locator("#an-boundary-results").inner_text()
    assert page.locator("#an-distance").inner_text() == "0.129630"
    assert "41 of 52 identifiers" in page.locator("#an-shift").inner_text()
    assert "0.129845 to 0.172094" in page.locator("#an-status").text_content()
    page.locator("#an-table summary").press("Enter")
    page.keyboard.press("Tab")
    assert page.locator("#an-table [role=region]:focus").count() == 1
    assert page.locator("#an-table tbody tr").count() == 2
    assert "906" in page.locator("#an-table").inner_text()
    assert "453" in page.locator("#an-table").inner_text()
    fits(page)

    page.locator("#an-boundary-cohort").press("Home")
    assert page.locator("#an-boundary-cohort:focus").count() == 1
    assert page.locator("#an-cohort").input_value() == "primary"
    assert page.locator("#an-gap").inner_text() == "0.132209"
    page.locator("#an-boundary-cohort").press("End")
    assert page.locator("#an-cohort").input_value() == "replication"
    page.locator("#an-boundary-checks summary").press("Enter")
    page.keyboard.press("Tab")
    assert page.locator("#an-boundary-checks [role=region]:focus").count() == 1
    checks = page.locator("#an-boundary-checks").inner_text()
    for value in ["906 shifted foregrounds", "453 deliberate geometry mismatches", "905 shifts",
                  sha256(BOUNDARY).hexdigest()]:
        assert value in checks
    assert page.locator("#an-boundary-checks tbody tr").count() == 2
    with page.expect_download() as boundary:
        page.locator("#an-boundary-json").press("Enter")
    assert boundary.value.path().read_bytes() == BOUNDARY
    fits(page)

    page.locator("#an-stage").press("End")
    assert page.locator("#an-stage:focus").count() == 1
    assert page.locator("#an-stage").input_value() == "struct2tof"
    assert page.locator("#an-distance").inner_text() == "0.074074"
    assert "46,942" not in page.locator("#an-tail").inner_text()
    page.select_option("#an-stage", "mni2struct")
    assert page.locator("#an-distance").inner_text() == "0.185185"
    assert page.locator("#an-gap").inner_text() == "0.149896"
    assert "Template to structural MRI" in page.locator("#an-repeat-status").text_content()
    page.locator("#an-ranks summary").press("Enter")
    assert "average ranks for ties" in page.locator("#an-ranks").inner_text()
    page.locator("#an-source summary").press("Enter")
    assert sha256(ORIGINAL).hexdigest() in page.locator("#an-source").inner_text()
    assert sha256(FOLLOWUP).hexdigest() in page.locator("#an-source").inner_text()
    fits(page)

    with page.expect_download() as combined:
        page.locator("#an-export").press("Enter")
    report = json.loads(combined.value.path().read_bytes())
    assert report["selection"] == {"cohort": "replication", "stage": "mni2struct"}
    assert report["original"] == json.loads(ORIGINAL)
    assert report["followup"] == json.loads(FOLLOWUP)
    for key, data in (("original", ORIGINAL), ("followup", FOLLOWUP)):
        with page.expect_download() as output:
            page.locator(f"#an-{key}-json").press("Enter")
        assert output.value.path().read_bytes() == data
        assert report["reportSha256"][key] == sha256(data).hexdigest()

    page.locator("#an-reset").press("Enter")
    assert page.locator("#an-cohort:focus").count() == 1
    assert page.locator("#an-stage").input_value() == "combined"
    assert page.locator("#an-boundary-cohort").input_value() == "primary"
    assert page.locator("#an-hd95").inner_text() == "0.480902"
    assert page.locator("#an-gap").inner_text() == "0.132209"
    assert page.locator("#an-distance").inner_text() == "0.129630"
    assert "46,942 of 3,628,800" in page.locator("#an-tail").inner_text()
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
