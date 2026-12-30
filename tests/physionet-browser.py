"""Standard UI tests. Optional offline full replay with EEGMMIDB_PRIVATE set."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread
from playwright.sync_api import expect, sync_playwright
from browser_wait import check_saved_replay, watch_replay


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


web = Path(__file__).resolve().parents[1]/"web"
server = ThreadingHTTPServer(("127.0.0.1",4701), partial(Quiet,directory=web))
Thread(target=server.serve_forever,daemon=True).start()
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"),args=["--no-sandbox"])
        page = browser.new_page(viewport=dict(width=1440,height=1050),service_workers="block")
        origin = "http://127.0.0.1:4701/"
        blocked, errors = [], []
        page.on("pageerror",lambda error: errors.append(str(error)))

        def guard(route):
            if route.request.url.startswith(origin) and route.request.method == "GET":
                route.continue_()
            else:
                blocked.append(route.request.method)
                route.abort()

        page.route("**/*",guard)
        page.goto(origin+"app/#research-labs/physionet")
        page.locator("#mm-chart svg").wait_for()
        assert "17 training and 8 test" in page.locator("#main").inner_text()
        page.locator("#mm-band").select_option("alpha")
        assert "13 Hz" not in page.locator("#mm-chart").inner_text()
        page.locator("#mm-band").select_option("all")
        for model,n in [("alpha",8),("quality",3),("spectral",12)]:
            page.locator("#mm-model").select_option(model)
            assert page.locator("#mm-detail .metric strong").first.inner_text()==str(n)
        with page.expect_download() as export:
            page.locator("#mm-export").click()
        evidence=json.loads(Path(export.value.path()).read_text())
        assert evidence["models"]["spectral"]["confusion"]==[[18,4],[7,15]]
        assert evidence["status"]=="exploratory"
        picker=page.locator("#mm-files")
        run=page.locator("#mm-run")
        status=page.locator("#mm-status")
        assert run.is_disabled()
        # Unrelated filenames are refused before any worker starts.
        picker.set_input_files([dict(name=f"bad{i}.edf",buffer=b"bad",mimeType="application/octet-stream")
                                for i in range(219)])
        page.get_by_text("Select only the required release files",exact=False).wait_for()
        assert run.is_disabled()
        # Correct filenames with altered contents must still fail checksum verification.
        names=["SHA256SUMS.txt"]+[f"S{person:03d}R{n:02d}.edf" for person in range(1,110) for n in (1, 2)]
        assert len(names)==219
        picker.set_input_files([dict(name=name,buffer=b"bad",mimeType="application/octet-stream") for name in names])
        assert run.is_enabled() and "Ready to verify" in status.inner_text()
        run.click()
        page.get_by_text("Cannot reproduce this release.",exact=False).wait_for()
        assert page.locator("#mm-record").is_disabled()
        assert page.evaluate("""async () => (await import('./js/store.mjs')).store.project.runs.length""") == 0
        picker.set_input_files([])
        if os.getenv("EEGMMIDB_PRIVATE"):
            root=Path(os.environ["EEGMMIDB_PRIVATE"])
            paths=sorted(root.glob("*.edf"))+[root/"SHA256SUMS.txt"]
            assert len(paths)==219
            watch_replay(page)
            picker.set_input_files(paths)
            run.click()
            page.locator("#mm-cancel").click()
            assert "Cancelled" in status.inner_text()
            run.click()
            expect(page.locator("#mm-run")).to_be_enabled(timeout=180000)
            assert "Reproduced." in status.inner_text(), status.inner_text()
            assert page.locator("#mm-progress").get_attribute("value")=="109"
            page.locator("#mm-record").click()
            page.get_by_text("Aggregate verification saved",exact=False).wait_for()
            check_saved_replay(page, "physionet-baseline-verification", evidence, picker)
            print("Verified 218 EDF inputs, cancellation, retry and local aggregate provenance.")
        if os.getenv("EEGMMIDB_PREVIEW"):
            page.locator("#mm-files").evaluate("el=>el.blur()")
            page.evaluate("window.scrollTo(0,0)")
            page.screenshot(path=os.environ["EEGMMIDB_PREVIEW"],full_page=True)
        assert not errors and not blocked,(errors,blocked)
        browser.close()
        print("PhysioNet browser passed.")
finally:
    server.shutdown()
