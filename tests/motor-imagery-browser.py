"""Standard UI tests. Optional offline full replay with IMAGERY_PRIVATE set."""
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
        page.goto(origin+"app/#research-labs/motor-imagery")
        page.locator("#mi-detail table").wait_for()
        assert "74.4%" in page.locator("#main").inner_text()
        page.locator("#mi-window").select_option("pre")
        assert "0.39 dB" in page.locator("#mi-power").inner_text()
        page.locator("#mi-window").select_option("post")
        assert "0.58 dB" in page.locator("#mi-power").inner_text()
        for model,n in [("pre",28),("sequence",43),("frozen",23),("personal",29),("post",30)]:
            page.locator("#mi-model").select_option(model)
            assert page.locator("#mi-detail .metric strong").first.inner_text()==str(n)
        with page.expect_download() as export:
            page.locator("#mi-export").click()
        evidence=json.loads(Path(export.value.path()).read_text())
        assert evidence["models"]["post"]["confusion"]==[[555,416],[401,546]]
        assert evidence["exploratory"]["status"]=="exploratory"
        picker=page.locator("#mi-files")
        run=page.locator("#mi-run")
        status=page.locator("#mi-status")
        assert run.is_disabled()
        # Unrelated filenames are refused before any worker starts.
        picker.set_input_files([dict(name=f"bad{i}.edf",buffer=b"bad",mimeType="application/octet-stream")
                                for i in range(328)])
        page.get_by_text("Select only the required release files",exact=False).wait_for()
        assert run.is_disabled()
        # Correct filenames with altered contents must still fail checksum verification.
        names=["SHA256SUMS.txt"]+[f"S{person:03d}R{n:02d}.edf" for person in range(1,110) for n in (4, 8, 12)]
        assert len(names)==328
        picker.set_input_files([dict(name=name,buffer=b"bad",mimeType="application/octet-stream") for name in names])
        assert run.is_enabled() and "Ready to verify" in status.inner_text()
        run.click()
        page.get_by_text("Cannot reproduce this release.",exact=False).wait_for()
        assert page.locator("#mi-record").is_disabled()
        assert page.evaluate("""async () => (await import('./js/store.mjs')).store.project.runs.length""") == 0
        picker.set_input_files([])
        if os.getenv("IMAGERY_PRIVATE"):
            root=Path(os.environ["IMAGERY_PRIVATE"])
            paths=sorted(root.glob("*.edf"))+[root/"SHA256SUMS.txt"]
            assert len(paths)==328
            watch_replay(page)
            picker.set_input_files(paths)
            run.click()
            page.locator("#mi-cancel").click()
            assert "Cancelled" in status.inner_text()
            run.click()
            expect(page.locator("#mi-run")).to_be_enabled(timeout=180000)
            assert "Reproduced." in status.inner_text(), status.inner_text()
            assert page.locator("#mi-progress").get_attribute("value")=="109"
            page.locator("#mi-record").click()
            page.get_by_text("Aggregate verification saved",exact=False).wait_for()
            check_saved_replay(page, "motor-imagery-verification", evidence, picker)
            print("Verified 327 EDF inputs, cancellation, retry and local aggregate provenance.")
        if os.getenv("IMAGERY_PREVIEW"):
            page.locator("#mi-files").evaluate("el=>el.blur()")
            page.evaluate("window.scrollTo(0,0)")
            page.screenshot(path=os.environ["IMAGERY_PREVIEW"],full_page=True)
        assert not errors and not blocked,(errors,blocked)
        browser.close()
        print("Motor imagery browser passed.")
finally:
    server.shutdown()
