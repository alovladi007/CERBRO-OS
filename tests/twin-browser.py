"""Run with Python Playwright and Chromium from the repository root."""
import json
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from browser_wait import until
from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
with TemporaryDirectory() as tmp, sync_playwright() as pw:
    folder = Path(tmp)
    (folder / "CERBRO-OS").symlink_to(root / "web", target_is_directory=True)
    (folder / "test.html").write_text('<main></main><script type="module">import { render } from "/CERBRO-OS/app/js/views/twin-registry.mjs"; import {store} from "/CERBRO-OS/app/js/store.mjs"; await store.load(); window.workspace=store; render(document.querySelector("main"))</script>')
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=folder))
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"), args=["--no-sandbox"])
    url = f"http://127.0.0.1:{server.server_port}/test.html"
    try:
        page = browser.new_page()
        page.goto(url)
        page.get_by_text("Register revision", exact=True).click()
        expect(page.locator("select").first.locator("option")).to_have_count(1, timeout=30000)
        page.reload()
        page.get_by_text("Replay against revision").click()
        page.get_by_text("Outside limits", exact=True).wait_for()
        until(page, "window.workspace.project.runs.some(r => r.tool === 'twin-qualification') && !window.workspace.dirty")
        assert page.evaluate("workspace.project.runs[0].input.omitted !== undefined")
        with page.expect_download() as download:
            page.get_by_text("Export qualification").click()
        artifact = folder / "evidence.json"
        download.value.save_as(artifact)
        reviewer = browser.new_page()
        reviewer.goto(url)
        reviewer.locator("input[type=file]").set_input_files(artifact)
        reviewer.get_by_text("Outside limits — reproduced from file").wait_for()
        until(reviewer, "workspace.project.runs.some(r=>r.tool==='twin-qualification-verification' && r.input.omitted && r.fullResultSha256.length===64) && !workspace.dirty")
        data = json.loads(artifact.read_text())
        data["result"]["passed"] = True
        artifact.write_text(json.dumps(data))
        reviewer.locator("input[type=file]").set_input_files(artifact)
        reviewer.get_by_text("Qualification result differs from replay.").wait_for()
    finally:
        browser.close()
        server.shutdown()
