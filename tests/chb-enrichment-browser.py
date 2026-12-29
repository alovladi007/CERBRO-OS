"""Responsive CHB-MIT sampling study on a local server with external requests blocked."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass


def check(page,origin):
    page.goto(origin+"app/#research-labs/chb-enrichment")
    panel = page.locator("#ce-audit")
    panel.locator("#ce-export").wait_for()
    initial=panel.inner_text()
    for term in ("1.79×","7.42%","13.28%","17 of 128","30 of 473","3.15%","111 annotated events"):
        assert term in initial,term
    for key,amount in [("fileAllocation","−0.00666"),("eventPairing","+0.22571"),
                       ("firstInList","−0.04454"),("netDifference","+0.17451")]:
        panel.locator("#ce-step").select_option(key)
        assert amount in panel.locator("#ce-comparison").inner_text()
        assert panel.locator("#ce-comparison svg").count()==2
    panel.locator("#ce-accounting summary").press("Enter")
    assert "2,083,599" in panel.locator("#ce-accounting").inner_text()
    panel.locator("#ce-pairing").select_option("balancedPairs")
    distribution=panel.locator("#ce-distribution").inner_text()
    assert "66.67%" in distribution and "15 to 23" in distribution
    panel.locator("#ce-pairing").select_option("uniformPairs")
    assert "3 to 17" in panel.locator("#ce-distribution").inner_text()
    panel.locator("#ce-requirements summary").press("Enter")
    assert "rule this target out" in panel.locator("#ce-feasibility").inner_text()
    for value,term in [("89","110 additional matches"),("3","already cover"),("101","whole percentage"),
                       ("","whole percentage"),("90","112 additional matches")]:
        panel.locator("#ce-target").fill(value)
        assert term in panel.locator("#ce-feasibility").inner_text()
    panel.locator("#ce-source summary").press("Enter")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    with page.expect_download() as exported:
        panel.locator("#ce-export").press("Enter")
    assert exported.value.suggested_filename=="CHB-ENRICHMENT-RESULTS.json"
    assert exported.value.path().read_bytes()==(ROOT/"docs/CHB-ENRICHMENT-RESULTS.json").read_bytes()
    page.locator('main a[href="#research-labs/event-review"]').first.press("Enter")
    page.locator("#ev-file").wait_for()


with ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory=ROOT/"web")) as server:
    Thread(target=server.serve_forever,daemon=True).start()
    origin=f"http://127.0.0.1:{server.server_port}/"
    try:
        with sync_playwright() as tool:
            browser=tool.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                         args=["--no-sandbox","--disable-dev-shm-usage","--disable-gpu"])
            for width in (1440,390):
                page=browser.new_page(viewport={"width":width,"height":940},service_workers="block")
                page.set_default_timeout(90000)
                errors=[]
                page.on("pageerror",lambda error:errors.append(str(error)))
                page.route("**/*",lambda route:route.continue_() if route.request.url.startswith(origin) else route.abort())
                check(page,origin)
                assert not errors,errors
                print(width,"verified",flush=True)
                page.close()
            browser.close()
    finally:
        server.shutdown()
