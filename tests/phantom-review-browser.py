"""Run with PHANTOM_NPZ pointing to Walking.npz from the public replay kit."""
import json
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from browser_wait import until
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
recording = Path(os.environ["PHANTOM_NPZ"]).resolve(strict=True)
with TemporaryDirectory() as tmp, sync_playwright() as pw:
    folder = Path(tmp)
    (folder / "CERBRO-OS").symlink_to(root / "web", target_is_directory=True)
    (folder / "test.html").write_text('<main></main><script type="module">import {render} from "/CERBRO-OS/app/js/views/phantom-replay.mjs";import {store} from "/CERBRO-OS/app/js/store.mjs";await store.load();window.workspace=store;render(document.querySelector("main"))</script>')
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=folder))
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"), args=["--no-sandbox"])
    try:
        for reviewer in (False, True):
            context = browser.new_context()
            page = context.new_page()
            page.goto(f"http://127.0.0.1:{server.server_port}/test.html")
            page.get_by_label("Walking recording").set_input_files(recording)
            page.get_by_text("Reference results reproduced.", exact=False).wait_for()
            assert page.locator("canvas").count() == 4
            report = folder / "report.json"
            if reviewer:
                page.locator("[data-report]").set_input_files(report)
                page.get_by_text("Verified against the selected recording",exact=False).wait_for()
                until(page, "workspace.project.runs.some(r=>r.tool==='phantom-replay-verification' && r.fullResultSha256.length===64) && !workspace.dirty")
                altered = json.loads(report.read_text())
                altered["channels"][1]["failed"] = 0
                report.write_text(json.dumps(altered))
                page.locator("[data-report]").set_input_files(report)
                page.get_by_text("Report differs on channel A2.").wait_for()
            else:
                with page.expect_download() as download:
                    page.get_by_text("Export replay report").click()
                download.value.save_as(report)
            context.close()
    finally:
        browser.close()
        server.shutdown()
