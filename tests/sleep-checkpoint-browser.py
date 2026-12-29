"""Exercise the local-only checkpoint evidence view with public aggregate bytes and generated edits."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
RAW = (ROOT/"docs/SLEEP-CHECKPOINT-RESULTS.json").read_bytes()
REPORT = json.loads(RAW)
MODULE = (ROOT/"web/lib/sleep-checkpoint-evidence.mjs").read_text(encoding="utf-8")


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")


def examine(page):
    panel = page.locator("#sleep-checkpoint")
    parent = page.locator("#telemetry-window")
    scope = panel.locator("#sleep-checkpoint-scope")
    stage = panel.locator("#sleep-checkpoint-stage")
    result = panel.locator("#sleep-checkpoint-result")
    expect(scope).to_have_accessible_name("Checkpoint window")
    expect(stage).to_have_accessible_name("Technician rating")
    expect(panel.locator("#sleep-checkpoint-summary")).to_contain_text("39,835 decisions")
    expect(panel.locator("#sleep-checkpoint-summary")).to_contain_text("9,650 epochs")
    expect(result.locator("svg")).to_have_count(2)
    expect(result).to_contain_text("30,185 / 39,835")
    expect(result).to_contain_text("75.78%")
    parent.press("End")
    expect(scope).to_have_value("sleepContext")
    expect(result).to_contain_text("30,094 / 39,741")
    expect(result).to_contain_text("reuses the same predictions")
    for key in ("full", "sleepContext"):
        scope.press("Home" if key == "full" else "End")
        expect(scope).to_be_focused()
        expect(parent).to_have_value(key)
        group = REPORT["scopes"][key]
        expect(page.locator("#telemetry-results")).to_contain_text(f"{group['epochs']:,}")
        stage.press("Home")
        for i, cells in enumerate(group["confusion"]):
            stage.press("ArrowDown")
            expect(stage).to_be_focused()
            expect(stage).to_have_value(REPORT["stages"][i])
            n = sum(cells)
            expect(result).to_contain_text(f"{n:,} / {n:,}")
            expect(result).to_contain_text(f"{cells[i]:,} / {n:,}")
            expect(result).to_contain_text(f"{n-cells[i]:,} predictions")
            fits(page)
    panel.locator("#sleep-checkpoint-checks summary").press("Enter")
    expect(panel).to_contain_text("199,175")
    expect(panel).to_contain_text(REPORT["checkpointSha256"])
    expect(panel).to_contain_text(sha256(RAW).hexdigest())
    expect(panel).to_contain_text("use different person identifiers")
    fits(page)
    with page.expect_download() as transfer:
        panel.locator("#sleep-checkpoint-export").press("Enter")
    assert transfer.value.suggested_filename == "Cerebro-Sleep-Checkpoint.json"
    assert transfer.value.path().read_bytes() == RAW
    pick = panel.locator("#sleep-checkpoint-file")
    status = panel.locator("#sleep-checkpoint-status")
    expect(pick).to_have_accessible_name("Aggregate receipt")
    before = result.inner_text()
    for sample, expected in [(RAW, "Exact match"), (RAW.replace(b"199175", b"199174"), "No exact match"),
                             (RAW, "Exact match"), (RAW[:-1], "No exact match")]:
        pick.set_input_files(dict(name="synthetic-private-name.json", mimeType="application/json", buffer=sample))
        expect(status).to_contain_text(expected)
        expect(pick).to_have_value("")
        assert "synthetic-private-name" not in panel.inner_text()
        assert result.inner_text() == before
    fits(page)


def local(route, origin, tamper):
    url = route.request.url
    if not url.startswith(origin):
        route.abort()
    elif tamper and url.split("?")[0].endswith("/sleep-checkpoint-evidence.mjs"):
        route.fulfill(status=200, content_type="text/javascript", body=MODULE.replace("199175", "199174"))
    else:
        route.continue_()


with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=ROOT/"web")) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}/"
    try:
        with sync_playwright() as tool:
            browser = tool.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                           args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
            expect.set_options(timeout=120000)
            for width, tamper in ((1440, False), (390, False), (390, True)):
                page = browser.new_page(viewport={"width": width, "height": 920}, service_workers="block")
                page.set_default_timeout(120000)
                errors = []
                page.on("pageerror", lambda exc: errors.append(str(exc)))
                page.route("**/*", lambda route: local(route, origin, tamper))
                page.goto(origin+"app/#research-labs/sleep-validation")
                expect(page.locator("#telemetry-export")).to_be_enabled()
                if tamper:
                    expect(page.locator("#sleep-checkpoint")).to_contain_text("could not be verified")
                    expect(page.locator("#sleep-checkpoint-export")).to_have_count(0)
                    expect(page.locator("#sleep-checkpoint-file")).to_have_count(0)
                    expect(page.locator("#telemetry-results")).to_contain_text("39,835")
                else:
                    examine(page)
                assert not errors, errors
                page.close()
                print("Verified", width, "fallback" if tamper else "checkpoint receipt", flush=True)
            browser.close()
    finally:
        server.shutdown()
