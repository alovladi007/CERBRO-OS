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
const port = Number(process.env.BRAINVISION_TEST_PORT || 4701);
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
        page.set_default_timeout(30000)
        base = "http://127.0.0.1:" + os.environ.get("BRAINVISION_TEST_PORT", "4701") + "/app/#"
        page.goto(base + "account")
        page.locator('#account-form [name=username]').fill("planner")
        page.locator('#account-form [name=password]').fill(secrets.token_hex(20))
        page.locator('#account-form [value=register]').click()
        page.locator("#codes-done").click()
        page.locator("#sign-out").wait_for()
        page.goto(base + "research-labs/brainvision")
        rows = page.locator("#bv-retention tbody tr")
        rows.last.wait_for()
        assert rows.last.locator("td").all_text_contents() == ["3","46","33","13"]
        page.locator("#bv-choice").press("End")
        assert rows.last.locator("td").all_text_contents() == ["3","45","34","13"]
        page.keyboard.press("Tab")
        assert page.locator("#bv-retention .table-wrap:focus").count() == 1
        page.keyboard.press("Tab")
        assert page.locator("#bv-order summary:focus").count() == 1
        page.keyboard.press("Enter")
        tables = page.locator("#bv-order table")
        assert tables.count() == 2
        assert "49.3%" in tables.nth(1).inner_text() and "97.8%" in tables.nth(1).inner_text()
        page.locator("#bv-choice").select_option("0")
        assert tables.count() == 3 and "45.5%" in tables.nth(2).inner_text()
        assert tables.nth(1).inner_text().count("100.0%") == 2
        assert "Recording position separates" in page.locator("#bv-counts").inner_text()
        page.set_viewport_size({"width":390, "height":844})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        with page.expect_download() as artifact:
            page.locator("#bv-order-download").click()
        exported = json.loads(artifact.value.path().read_bytes())
        assert exported["comparison"]["controls"]["session1"]["correct"] == 66
        assert exported["disjointPositions"] and exported["decision"] == "hold"
        assert "sub-" not in json.dumps(exported)
        page.set_viewport_size({"width":1440, "height":900})
        page.locator("#bv-choice").select_option("9")
        assert tables.count() == 2 and "97.8%" in tables.nth(1).inner_text()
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
        with page.expect_download() as protocol:
            page.click("#bv-download")
        plan = json.loads(protocol.value.path().read_bytes())
        # One generated consistency fixture, never persisted or treated as study evidence.
        report = dict(schema="cerbro-brainvision-result-v1", plan=plan, counts={"test":5},
            primary=dict(informativePairs=2,accuracy=0.7,bootstrap95=[0.5,0.9],pairedTwoSidedP=0.5),
            confusion={f"session{i}":[[4,1],[2,3]] for i in range(1,4)})
        def upload():
            page.locator("#bv-file").set_input_files(dict(name="aggregate.json", mimeType="application/json",
                buffer=json.dumps(report).encode()))
        upload()
        page.locator("#bv-report table").wait_for()
        assert "2 people had both tasks correct" in page.locator("#bv-report").inner_text()
        report["primary"]["pairedTwoSidedP"] = 0.001
        upload()
        page.get_by_text("Invalid report or comparison mismatch.").wait_for()
        assert page.locator("#bv-report table").count() == 0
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
