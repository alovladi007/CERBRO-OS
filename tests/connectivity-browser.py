"""Cross-check real aggregate interactions and generated local time series against NumPy."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

import numpy as np
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def local_test(page):
    rng = np.random.default_rng(24)
    x = rng.normal(size=(150, 8))
    x[:, 1] += 0.72*x[:, 0]
    x[:, 3] += 1.2*x[:, 5]
    keep = np.arange(len(x)) % 11 != 0
    headers = [f"roi_R{i}" for i in range(5)] + [f"confound_C{i}" for i in range(3)] + ["keep"]
    csv = ",".join(headers)+"\n"+"\n".join(",".join(map(str, row)) for row in np.c_[x, keep])
    select = page.locator("#local-file")
    run = page.locator("#local-run")
    status = page.locator("#local-status")

    def load(data):
        select.set_input_files(dict(name="regions.csv", mimeType="text/csv", buffer=data.encode()))
        run.click()

    load(csv)
    page.locator("#local-period").wait_for()
    assert "136 of 150" in status.inner_text()
    page.locator("#local-period").select_option("first")
    with page.expect_download() as out:
        page.locator("#local-export").click()
    report = json.loads(out.value.path().read_text())
    assert report["halves"] == [68, 68] and report["residualDf"] == 131
    t = np.arange(len(x))
    for key, mask in (("values", keep), ("first", keep & (t < 75)), ("second", keep & (t >= 75))):
        design = np.c_[np.ones(len(x)), t, x[:, 5:]][mask]
        y = x[mask, :5]
        residuals = y - design @ np.linalg.lstsq(design, y, rcond=None)[0]
        np.testing.assert_allclose(np.corrcoef(residuals.T)[np.triu_indices(5, 1)], report[key], atol=1e-11)
    load(csv.replace("roi_R1", "roi_R0"))
    page.get_by_text("Column names must be unique", exact=False).wait_for()
    assert not page.locator("#local-export").count()
    load(csv)
    page.locator("#local-clear").click()
    assert "Cleared" in status.inner_text() and run.is_disabled()
    assert not page.locator("#local-export").count()


def sleep_test(page, width):
    page.goto(origin+"app/#research-labs")
    page.locator('a[href="#research-labs/sleep-validation"]').first.click()
    assert "408,916" in page.locator("#sleep-metrics").inner_text()
    for scope in ("full", "sleepContext"):
        page.locator("#sleep-scope").select_option(scope)
        if scope == "sleepContext":
            assert "cannot be selected" in page.locator("#sleep-metrics").inner_text()
        for method in ("combined", "progress", "eog", "eeg"):
            page.locator("#sleep-method").select_option(method)
            for unit in ("precision", "counts", "recall"):
                page.locator("#sleep-unit").select_option(unit)
                assert page.locator("#sleep-map button").count() == 25
                assert ("%" in page.locator("#sleep-map button").first.inner_text()) == (unit != "counts")
            page.locator('#sleep-map [data-i="2"][data-j="4"]').click()
            assert "Stage 2 rated → REM predicted" in page.locator("#sleep-cell").inner_text()
    with page.expect_download() as out:
        page.locator("#sleep-export").click()
    report = json.loads(out.value.path().read_text())
    assert report["full"]["epochs"] == 408916 and report["files"] == 306
    upload, load = page.locator("#night-file"), page.locator("#night-load")
    upload.set_input_files([dict(name=f"test{i}.edf", mimeType="application/octet-stream", buffer=bytes(n))
                            for i, n in enumerate((3000, 900))])
    load.click()
    page.get_by_text("Checksums do not match", exact=False).wait_for()
    assert not page.locator("#night-controls").is_visible()
    if os.getenv("SLEEP_PRIVATE") and width == 1440:
        root = Path(os.environ["SLEEP_PRIVATE"])
        sources = sorted(root.glob("*-PSG.edf"))
        assert len(sources) >= 2
        for source in sources:
            event = next(root.glob(source.name[:7]+"*-Hypnogram.edf"))
            upload.set_input_files([str(event), str(source)])
            load.click()
            page.get_by_text("Verified pair", exact=False).wait_for(timeout=30000)
            page.locator("#night-chart svg").wait_for()
            page.locator("#night-index").fill("1")
            page.locator("#night-index").press("Tab")
            page.get_by_text("Epoch 1 ·", exact=False).wait_for()
            assert page.locator("#night-prev").is_disabled()
            page.locator("#night-next").click()
            page.get_by_text("Epoch 2 ·", exact=False).wait_for()
            page.locator("#night-lead").select_option("2")
            page.get_by_text("EOG horizontal span", exact=False).wait_for()
            page.locator("#night-change").click()
            page.locator("#night-stage").select_option("R")
            page.get_by_text("s · REM ·", exact=False).wait_for()
            assert page.locator("#night-bands tbody tr").count() == 6
            page.locator("#night-clear").click()
            assert not page.locator("#night-chart svg").count() and load.is_disabled()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    if os.getenv("CHECK_SCREEN"):
        page.evaluate("window.scrollTo(0,0)")
        page.screenshot(path=f"../sleep-{width}.png")


def inspect(page, width):
    page.goto(origin+"app/#research-labs")
    page.locator('a[href="#research-labs/eeg-transfer"]').first.click()
    page.locator("#transfer-arm").select_option("calibrated")
    assert "70.4%" in page.locator("#gaze-result").inner_text()
    page.locator("#gaze-window").select_option("pre")
    assert "48.6%" in page.locator("#gaze-result").inner_text()
    with page.expect_download() as output:
        page.locator("#gaze-export").click()
    assert json.loads(output.value.path().read_text())["trials"] == 1183
    page.locator("#transfer-model").select_option("eye")
    assert "74.7%" in page.locator("#transfer-detail").inner_text()
    page.locator("#transfer-arm").select_option("cho")
    page.locator("#transfer-model").select_option("spatial")
    assert "59.3%" in page.locator("#transfer-detail").inner_text()
    assert "9,676" in page.locator("#transfer-chart").inner_text()
    page.locator("#curve-study").select_option("graz")
    assert "64.5%" in page.locator("#curve").inner_text()
    with page.expect_download() as output:
        page.locator("#cho-export").click()
    assert json.loads(output.value.path().read_text())["audit"]["original"] == 10520
    page.locator("#transfer-arm").select_option("source")
    assert "74.4%" in page.locator("#transfer-chart").text_content()
    page.locator("#transfer-arm").select_option("external")
    assert "59.5%" in page.locator("#transfer-chart").text_content()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    page.locator('a[href="#research-labs/connectome"]').first.click()
    page.locator("#fc-atlas-map canvas").wait_for()
    if os.environ.get("CHECK_SCREEN"):
        page.screenshot(path=f"../connect-{width}.png")
    assert page.locator("#fc-from option").count() == 68
    page.locator("#fc-atlas").select_option("destrieux")
    assert page.locator("#fc-from option").count() == 148
    page.locator("#fc-signal").select_option("alpha")
    page.locator("#fc-from").select_option("102")
    page.locator("#fc-to").select_option("8")
    val = page.locator(".fc-readout").inner_text()
    page.locator("#fc-from").select_option("8")
    assert "different" in page.locator(".fc-readout").inner_text()
    page.locator("#fc-to").select_option("102")
    assert val == page.locator(".fc-readout").inner_text()
    page.locator(".fc-ranks button").first.click()
    page.locator("#fc-atlas-map canvas").click(position=dict(x=83, y=28))
    assert page.locator("#fc-from").input_value() != "8"
    page.locator("#fc-direction").select_option("reverse")
    page.locator("#fc-method").select_option("hilb_Ortho")
    page.locator("#fc-study").select_option("destrieux-short")
    assert page.locator("#fc-method option").count() == 1
    page.locator("#fc-direction").select_option("forward")
    assert "gamma" in page.locator("#fc-detail").inner_text()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    with page.expect_download() as out:
        page.locator("#fc-export").click()
    report = json.loads(out.value.path().read_text())
    assert report["studies"]["desikan-full"]["permutation"]["repeats"] == 99999
    upload = page.locator("#paired-file")
    verify = page.locator("#paired-run")
    upload.set_input_files(dict(name="bad.zip", mimeType="application/zip", buffer=b"broken"))
    verify.click()
    page.get_by_text("Cannot reproduce.", exact=False).wait_for()
    assert page.locator("#paired-save").is_disabled()
    if os.getenv("CONNECTOME_PRIVATE") and width == 1440:
        upload.set_input_files(Path(os.environ["CONNECTOME_PRIVATE"])/"eeg-fmri_connectomes_desikan.zip")
        verify.click()
        page.locator("#paired-cancel").click()
        assert "Cancelled" in page.locator("#paired-status").inner_text()
        verify.click()
        page.get_by_text("Reproduced 72 people", exact=False).wait_for(timeout=120000)
        page.locator("#paired-save").click()
        page.get_by_text("Verification saved in local history.", exact=True).wait_for()
        print("Independent four-center browser replay passed")
    local_test(page)


web = Path(__file__).resolve().parents[1] / "web"
server = ThreadingHTTPServer(("127.0.0.1", 4701), partial(Quiet, directory=web))
Thread(target=server.serve_forever, daemon=True).start()
origin = "http://127.0.0.1:4701/"
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"), args=["--no-sandbox"])
        for width in (1440, 390):
            page = browser.new_page(viewport=dict(width=width, height=980), service_workers="block")
            errors = []
            page.on("pageerror", lambda exc: errors.append(str(exc)))

            def guard(route):
                if route.request.method == "GET" and route.request.url.startswith(origin):
                    route.continue_()
                else:
                    errors.append("Unexpected network request")
                    route.abort()

            page.route("**/*", guard)
            page.set_default_timeout(16000)
            inspect(page, width)
            sleep_test(page, width)
            assert not errors, errors
            print(width, "verified")
            page.close()
        browser.close()
finally:
    server.shutdown()
