"""Local-only study view and routing checks at both widths. Test signals are generated."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import hashlib
import json
import math
import os
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright


class Silent(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def csv_input():
    a = lambda t: math.sin(.015 * t * t) + math.cos(.89 * t * t)
    b = lambda t: math.cos(.21 * t * t) - math.sin(.30 * t * t)
    rows = [f"{i},{a(i)},{b(i)},{b(i-5)},{a(i+2)}" for i in range(320)]
    return ("sample,ref_C3,ref_C4,dev_C3,dev_C4\n" + "\n".join(rows)).encode()


def check(page, origin):
    page.goto(origin + "app/#research-labs")
    page.locator('a[href="#research-labs/signal-audit"]').first.press("Enter")
    page.locator("#signal-audit-group").wait_for()
    with page.expect_download() as exported:
        page.locator("#signal-audit-export").press("Enter")
    data = json.loads(exported.value.path().read_text())
    assert data["totals"]["samples"] == data["crossCheck"]["samples"]
    assert data["scope"] == "all" and data["totals"]["samples"] == 1780056064
    assert data["totals"]["files"] == data["crossCheck"]["files"] == 1526
    assert "1,780,056,064" in page.locator("#signal-audit-summary").inner_text()
    assert page.locator("#signal-audit-group option").count() == 6
    page.locator("#signal-coverage summary").press("Enter")
    assert page.locator("#signal-coverage tbody tr").count() == 5
    assert "58.187%" in page.locator("#signal-coverage").inner_text()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    for key, row in data["groups"].items():
        page.select_option("#signal-audit-group", key)
        text = page.locator("#signal-audit-summary").inner_text()
        assert f'{row["samples"]:,}' in text and f'{row["flaggedSeconds"]:,}' in text
    group = "unilateralImagery"
    page.select_option("#signal-audit-group", group)
    assert "410,996,736" in page.locator("#signal-audit-summary").inner_text()
    assert page.locator("#routing-run").is_disabled()
    page.set_input_files("#routing-file", dict(name="pair.csv", mimeType="text/csv", buffer=csv_input()))
    page.fill("#routing-rate", "160")
    page.locator("#routing-run").press("Enter")
    page.get_by_text("0 unresolved.", exact=False).wait_for()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    with page.expect_download() as result:
        page.locator("#routing-export").press("Enter")
    text = result.value.path().read_text()
    assert all(v not in text for v in ["pair.csv", "C3", "C4"])
    parsed = json.loads(text)
    assert [m["delaySamples"] for m in parsed["mapping"]] == [5, -2]
    assert parsed["correctedRmseUv"] < 1e-9
    assert page.locator("#routing-method").input_value() == "absolute"
    page.select_option("#routing-method", "relative")
    assert page.locator("#routing-export").is_disabled()
    assert not page.locator("#routing-result table").count()
    page.locator("#routing-run").press("Enter")
    page.get_by_text("0 unresolved.", exact=False).wait_for()
    with page.expect_download() as result:
        page.locator("#routing-export").press("Enter")
    second = json.loads(result.value.path().read_text())
    assert "Experimental relative" in second["method"]
    assert second["mapping"] == parsed["mapping"]
    assert second["correctedRmseUv"] == parsed["correctedRmseUv"]
    page.fill("#routing-rate", "128")
    assert page.locator("#routing-export").is_disabled()
    page.set_input_files("#routing-file", dict(name="bad.csv", mimeType="text/csv",
                         buffer=csv_input().replace(b"\n8,", b"\n9,")))
    page.click("#routing-run")
    page.get_by_text("Number samples consecutively", exact=False).wait_for()
    assert not page.locator("#routing-result table").count()
    page.click("#routing-clear")
    assert page.locator("#routing-run").is_disabled()
    page.locator('a[href="#research-labs/routing-native"]').first.press("Enter")
    page.locator("#rn-export").wait_for()
    with page.expect_download() as result:
        page.locator("#rn-export").press("Enter")
    raw = result.value.path().read_bytes()
    assert hashlib.sha256(raw).hexdigest() == "f9251ee547c6211c72fc3fc5e85d3c30f482e3507c2a962db54a3e1354d26799"
    assert "45.87 pp" in page.locator("#rn-summary").inner_text()
    for run, rows in json.loads(raw)["results"].items():
        page.select_option("#rn-run", run)
        for mode, row in rows.items():
            page.select_option("#rn-condition", mode)
            key = "swap" if mode in ("noisy", "fault") else "fullyCorrect"
            fields = page.locator("#rn-summary .metric strong").all_text_contents()
            assert fields[:2] == [str(row[method][key])+" / 109" for method in ("absolute", "relative")]
            page.locator("#rn-summary summary").press("Enter")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")


web = Path(__file__).resolve().parents[1] / "web"
with ThreadingHTTPServer(("127.0.0.1", 0), partial(Silent, directory=web)) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}/"
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                         args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
            for width in (1440, 390):
                page = browser.new_page(viewport={"width": width, "height": 940}, service_workers="block")
                page.set_default_timeout(90000)
                errors = []
                page.on("pageerror", lambda exc: errors.append(str(exc)))
                page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin) else r.abort())
                check(page, origin)
                assert not errors, errors
                print(width, "verified", flush=True)
                page.close()
            browser.close()
    finally:
        server.shutdown()
