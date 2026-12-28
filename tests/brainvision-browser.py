"""Actual encrypted sync API + application in a disposable loopback server."""
import json
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
from playwright.sync_api import sync_playwright

server = """
import { createServer } from './server/server.mjs';
const port = 4701;
const sync = { directory:process.env.TEST_STORE, key:process.env.TEST_KEY,
  registration:true, origin:'http://127.0.0.1:'+port };
const server = createServer({log:false, sync});
server.listen(port, '127.0.0.1', () => console.log('ready'));
process.on('SIGTERM', async () => { await server.drain(); process.exit(0); });
"""
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    proc = subprocess.Popen(["node", "--input-type=module", "-e", server],
                            cwd=Path(__file__).resolve().parents[1], stdout=subprocess.PIPE,
                            env={**os.environ, "TEST_STORE": tmp, "TEST_KEY": secrets.token_hex(32)})
    try:
        assert proc.stdout.readline().strip() == b"ready"
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"), args=["--no-sandbox"])
        page = browser.new_page()
        page.set_default_timeout(8000)
        page.goto("http://127.0.0.1:4701/app/#account")
        page.locator('#account-form [name=username]').fill("planner")
        page.locator('#account-form [name=password]').fill(secrets.token_hex(20))
        page.locator('#account-form [value=register]').click()
        page.locator("#codes-done").click()
        page.locator("#sign-out").wait_for()
        page.goto("http://127.0.0.1:4701/app/#research-labs/brainvision")
        rows = page.locator("#bv-retention tbody tr")
        rows.last.wait_for()
        assert rows.last.locator("td").all_text_contents() == ["3","46","33","13"]
        page.locator("#bv-choice").press("End")
        assert rows.last.locator("td").all_text_contents() == ["3","45","34","13"]
        page.keyboard.press("Tab")
        assert page.locator("#bv-retention .table-wrap:focus").count() == 1
        page.locator("#bv-discrepancies summary").click()
        assert page.locator("#bv-audit table").count() == 2
        with page.expect_download() as artifact:
            page.locator("#bv-audit-download").click()
        exported = json.loads(artifact.value.path().read_bytes())
        assert exported["decision"] == "hold"
        assert exported["comparison"]["tasks"] == ["memory", "music"]
        assert len(exported["sizes"]) == 2
        page.locator("#bv-choice").select_option("0")
        assert page.locator("#bv-audit table").count() == 1
        assert "27 people had channel flags only" in page.locator("#bv-audit").inner_text()
        page.locator("#bv-choice").select_option("9")
        page.locator("#bv-validator summary").click()
        assert "45,492" in page.locator("#bv-validator").inner_text()
        with page.expect_download() as diagnostic:
            page.click("#bv-validator-download")
        counts = json.loads(diagnostic.value.path().read_bytes())
        assert counts["findings"]["error"]["total"] == 541
        assert counts["decision"] == "hold" and not counts["payloadValidated"]
        page.locator("#bv-save").click()
        saved = page.locator("#bv-list button").first
        saved.wait_for()
        page.reload()
        page.locator("#bv-load").click()
        saved.click()
        assert page.locator("#bv-choice").input_value() == "9"
        page.locator("#bv-list button").last.click()
        page.get_by_text("planner · 0 saved comparison(s)").wait_for()
        browser.close()
        print("Account creation, save, page reload, reopen and delete passed")
    finally:
        proc.terminate()
        proc.wait(timeout=10)
