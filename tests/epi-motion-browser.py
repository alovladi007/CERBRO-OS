"""Local-only motion report interaction, redaction, integrity and accessible narrow layouts."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
PUBLISHED = (ROOT/"docs/EPI-MOTION-RECOVERY-RESULTS.json").read_bytes()
EVIDENCE = (ROOT/"web/lib/epi-motion-evidence.mjs").read_bytes()


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    for selector in ("main", "#motion-body"):
        assert page.locator(selector).evaluate("el => el.scrollWidth <= el.clientWidth + 1")


def inspect(page):
    main = page.locator("#epi-motion")
    opener = page.locator("#epi-motion > summary")
    assert main.locator("select").count() == 0
    opener.press("Enter")
    page.locator("#motion-primary").wait_for()
    assert page.locator("#motion-primary").inner_text() == "24 of 24"
    for term in ("0.282560 mm", "13,575 voxel centers", "All movements were digital",
                 "same water-phantom scan", "cannot establish device or clinical accuracy"):
        assert term in " ".join(main.inner_text().split())
    assert page.locator("#motion-selection").inner_text() == "Translation X · ±0.25 mm"
    assert page.locator("#motion-asymmetry").inner_text() == "0.0167079 mm"
    assert "at or below" in page.locator("#motion-fd").inner_text()
    assert page.locator("#motion-plot [data-motion-row]").count() == 6
    assert "0.03463" in page.locator("#motion-detail").inner_text()
    assert page.locator("#motion-detail [role='region']").get_attribute("tabindex") == "0"
    fits(page)

    for name, value in (("kind", "rotation"), ("axis", "Z"), ("level", "high")):
        select = page.locator("#motion-"+name)
        select.press("End")
        assert select.input_value() == value
        assert select.evaluate("el => el === document.activeElement")
    assert page.locator("#motion-selection").inner_text() == "Rotation Z · ±0.020 rad"
    assert page.locator("#motion-asymmetry").inner_text() == "0.0000577 rad"
    assert "above the 0.5 mm" in page.locator("#motion-fd").inner_text()
    assert "0.28256 mm" in page.locator("#motion-status").text_content()
    for value in ("−0.014826", "+0.014883", "0.27433", "0.28256", "0.90996"):
        assert value in page.locator("#motion-detail").inner_text()
    assert page.locator("#motion-plot [data-motion-row] [font-weight='bold']").count() == 2

    # Earlier spatial selections and the two follow-ups use independent state.
    page.locator("#epi-grid").select_option("native")
    assert page.locator("#motion-selection").inner_text() == "Rotation Z · ±0.020 rad"
    assert page.locator("#stability-subset").count() == 0
    page.locator("#motion-values > summary").press("Enter")
    page.keyboard.press("Tab")
    assert page.locator("#motion-values [role='region']:focus").count() == 1
    assert page.locator("#motion-values tbody tr").count() == 24
    assert "0.9984989" in page.locator("#motion-values tbody tr").last.inner_text()
    page.locator("#motion-method > summary").press("Enter")
    assert sha256(PUBLISHED).hexdigest() in page.locator("#motion-method").inner_text()
    assert main.locator("a[href$='EPI-MOTION-RECOVERY-RESULTS.md']").count() == 1
    assert main.locator("a[href$='EPI-MOTION-RECOVERY-PLAN.md']").count() == 1
    assert "2,048 locations" in page.locator("#motion-method").inner_text()
    fits(page)

    with page.expect_download() as download:
        page.locator("#motion-export").press("Enter")
    assert download.value.suggested_filename == "EPI-MOTION-RECOVERY-RESULTS.json"
    assert download.value.path().read_bytes() == PUBLISHED
    opener.press("Enter")
    assert not page.locator("#motion-kind").is_visible()
    opener.press("Enter")
    assert page.locator("#motion-axis").input_value() == "Z"
    page.locator("#motion-reset").press("Enter")
    assert page.locator("#motion-kind:focus").count() == 1
    assert page.locator("#motion-selection").inner_text() == "Translation X · ±0.25 mm"
    assert page.locator("#epi-grid").input_value() == "native"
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
                for width, corrupt in ((1366, False), (360, False), (360, True)):
                    page = browser.new_page(viewport=dict(width=width, height=940), service_workers="block")
                    failures = []
                    page.on("pageerror", lambda error: failures.append(str(error)))

                    def guard(route):
                        request = route.request
                        if request.method != "GET" or not request.url.startswith(origin):
                            failures.append("Unexpected request")
                            return route.abort()
                        if corrupt and "epi-motion-evidence.mjs" in request.url:
                            altered = EVIDENCE.replace(b"0.24138812719756306", b"0.24138812719756316", 1)
                            assert altered != EVIDENCE
                            return route.fulfill(status=200, content_type="text/javascript", body=altered)
                        return route.continue_()

                    page.route("**/*", guard)
                    page.set_default_timeout(45000)
                    page.goto(origin+"app/#research-labs/epi-phantom")
                    page.locator("#epi-dvars").wait_for()
                    if corrupt:
                        page.locator("#epi-motion > summary").press("Enter")
                        page.get_by_text("Could not verify digital motion", exact=False).wait_for()
                        assert page.locator("#motion-export").count() == 0
                        page.locator("#epi-grid").select_option("native")
                        assert page.locator("#epi-dvars").inner_text() == "0.002518"
                        fits(page)
                    else:
                        inspect(page)
                    assert not failures, failures
                    page.close()
                    print(width, "mismatch contained" if corrupt else "verified", flush=True)
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    run()
