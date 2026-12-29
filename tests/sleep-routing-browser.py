"""Exercise the six routing conditions using only the checked-in aggregate."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
RAW = (ROOT/"docs/SLEEP-ROUTING-RESULTS.json").read_bytes()
REPORT = json.loads(RAW)
MODULE = (ROOT/"web/lib/sleep-routing-evidence.mjs").read_text()
CHANGED = MODULE.replace('"correct": 17', '"correct": 18', 1)
assert CHANGED != MODULE


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def local(route, origin, tamper):
    url = route.request.url
    if not url.startswith(origin):
        route.abort()
    elif tamper and url.split("?")[0].endswith("/sleep-routing-evidence.mjs"):
        route.fulfill(status=200, content_type="text/javascript", body=CHANGED)
    else:
        route.continue_()


def review(page):
    result = page.locator("#sn-results")
    for row in REPORT["comparisons"]:
        page.locator("#sn-direction").select_option(row["direction"])
        page.locator("#sn-margin").select_option(str(row["margin"]))
        pair = row["personal"], row["pooled"]
        expected = [f"{a[key]} {b[key]}" for a, b in [pair]
                    for key in ["falseAlarms", "missedSwaps", "abstainUnchanged", "abstainSwapped", "correct"]]
        cells = result.locator("tbody tr")
        expect(cells).to_have_count(5)
        assert [" ".join(c.locator("td").all_text_contents()[-2:]) for c in cells.all()] == expected
        expect(result.locator("i")).to_have_count(44)
        points = row["differencePoints"]
        expect(result.locator("h2")).to_contain_text(("+" if points>0 else "")+f"{points:.2f}")
        if row["intervalPoints"]:
            expect(result).to_contain_text("-31.82 to +18.18")
        else:
            expect(result).to_contain_text("No interval was specified")
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    page.locator("#sn-reset").press("Enter")
    expect(result).to_contain_text("Primary comparison")
    expect(page.locator("#sn-margin")).to_have_value("0.05")
    expect(page.locator("#sn-direction")).to_have_value("1to2")
    page.locator("#sn-method summary").press("Enter")
    expect(page.locator("#sn-method code")).to_have_text(sha256(RAW).hexdigest())
    expect(page.locator("#sn-method")).to_contain_text("272,676,000")
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    with page.expect_download() as export:
        page.locator("#sn-export").press("Enter")
    assert export.value.path().read_bytes() == RAW
    assert page.evaluate("async()=>(await import('./js/store.mjs')).store.project.runs.length") == 0


with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=ROOT/"web")) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}/"
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                         args=["--disable-dev-shm-usage", "--disable-gpu"])
            expect.set_options(timeout=90000)
            for width, tamper in ((1440, False), (390, False), (390, True)):
                page = browser.new_page(viewport={"width":width, "height":930}, service_workers="block")
                page.set_default_timeout(90000)
                errors = []
                page.on("pageerror", lambda exc: errors.append(str(exc)))
                page.route("**/*", lambda route: local(route, origin, tamper))
                page.goto(origin+"app/#research-labs/routing-native")
                page.locator('#main a[href="#research-labs/sleep-routing"]').press("Enter")
                if tamper:
                    expect(page.locator("#main")).to_contain_text("could not be verified")
                    expect(page.locator("#sn-results, #sn-export, #sn-margin")).to_have_count(0)
                else:
                    review(page)
                assert not errors, errors
                page.close()
                print(width, "tamper withheld" if tamper else "all six results and exact export", flush=True)
            browser.close()
    finally:
        server.shutdown()
