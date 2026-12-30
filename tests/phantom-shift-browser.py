"""Check offline transfer summaries, exact public exports and optional local Walking verification."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
RESULT = (ROOT/"docs/PHANTOM-SHIFT-RESULTS.json").read_bytes()


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass


def check(page,origin):
    page.goto(origin+"app/#phantom-shift")
    root = page.locator("#ps-shift")
    root.locator("#ps-export").wait_for()
    text = root.inner_text()
    assert all(term in text for term in ("1,632.48 µV","15.51 µV","27.54%","0 of 12","54 of 54"))
    assert "816" in root.locator("#ps-steps").inner_text()
    assert "39 of 48" in root.locator("#ps-edges").inner_text()
    root.locator("#ps-magnitude").select_option("100")
    assert "48 of 48" in root.locator("#ps-edges").inner_text()
    assert "4,908 extra" in root.locator("#ps-edges").inner_text()
    root.locator("#ps-steps details summary").press("Enter")
    with page.expect_download() as export:
        root.locator("#ps-steps-export").press("Enter")
    assert export.value.path().read_bytes() == (ROOT/"docs/PHANTOM-STEPS-RESULTS.json").read_bytes()
    root.locator("#ps-windows summary").press("Enter")
    assert "3,207" in root.locator("#ps-windows").inner_text()
    root.locator("#ps-condition").select_option("Brain")
    assert "increased" in root.locator("#ps-interpretation").inner_text()
    root.locator("#ps-condition").select_option("Eyes")
    assert "1% excess" in root.locator("#ps-interpretation").inner_text()
    root.locator("#ps-condition").select_option("Walking")
    for family,n in [("delay",12),("gain",12),("flat",12),("swap",18),("step",0)]:
        root.locator("#ps-family").select_option(family)
        target = 18 if family=="swap" else 12
        assert f"{n} of {target}" in root.locator("#ps-family-result").inner_text()
    root.locator("#ps-controls summary").press("Enter")
    assert "5 DC flags" in root.locator("#ps-controls").inner_text()
    root.locator("#ps-method summary").press("Enter")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    with page.expect_download() as saved:
        root.locator("#ps-export").press("Enter")
    assert saved.value.suggested_filename=="PHANTOM-SHIFT-RESULTS.json"
    assert saved.value.path().read_bytes()==RESULT
    for raw,expected in [(RESULT,"Exact published"),(RESULT.replace(b"14102",b"14103"),"bytes differ")]:
        root.locator("#ps-report").set_input_files(dict(name="report.json",mimeType="application/json",buffer=raw))
        root.locator("#ps-report-status").get_by_text(expected,exact=False).wait_for()
    root.locator("#ps-file").set_input_files(dict(name="invalid.npz",mimeType="application/octet-stream",buffer=b"bad"))
    root.locator("#ps-status").get_by_text("original Walking.npz",exact=False).wait_for()
    if os.getenv("PHANTOM_NPZ"):
        root.locator("#ps-file").set_input_files(os.environ["PHANTOM_NPZ"])
        root.locator("#ps-status").get_by_text("Walking verified locally",exact=False).wait_for()
        assert "22 digital changes and 5 controls" in root.locator("#ps-status").inner_text()
        assert "96 signed step scenarios" in root.locator("#ps-status").inner_text()
    root.locator("#ps-clear").press("Enter")
    assert "cleared" in root.locator("#ps-status").inner_text()
    assert not root.locator("#ps-report-status").inner_text()
    assert not root.locator("#ps-file").input_value()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")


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
