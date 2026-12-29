"""Generated public training indices. No model files, training data or fitting."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import sys
from threading import Thread

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import eeg_development_progress as progress


def fixture():
    # Four finished folds and one checkpoint awaiting finalization. Simulate
    # missing timing for only the last 40 epochs, never a measured run.
    lock = json.JSONDecoder().raw_decode((ROOT/"web/lib/encoder-cohort-lock.mjs").read_text()
                                         .split("export const developmentLock = ", 1)[1])[0]
    rows = []
    for i in range(1, 6):
        order = progress.slots(i)
        final = i < 5
        count = 20 if final else 19
        last = dict(fits=count, pairs=count//2, completedEpochs=count*40, checkpointEpochs=0,
                    missingFits=20-count)
        receipts = [dict(fold=i, prior=progress.ZERO, current=last, newEpochs=count*40,
                         complete=final, elapsedMillis=1000, processCpuMillis=900, peakKiB=1024)]
        rows.append(progress.describe(i, set(order[:count]), {} if final else {order[-1]:40}, receipts))
    return progress.encode(progress.report(rows, lock, progress.block.digest(Path(progress.__file__))))


def synthetic_receipt(raw):
    doc = json.loads(raw)
    record = dict(schema="cerebro-eeg-rebuild-restore-v2",
        operatorSha256=sha256((ROOT/"scripts/eeg_rebuild_restore.py").read_bytes()).hexdigest(),
        inspectorSha256=doc["inspectorSha256"], progressFileSha256=sha256(raw).hexdigest(),
        plan=doc["binding"]["plan"], protocol=doc["protocol"], scope="five development folds",
        completedFits=99, completePairs=49, partialFits=1, absentFits=0, completedEpochs=4000,
        epochsWithoutTiming=40, filesCompared=110, receiptsCompared=5, bindingsCompared=5,
        encryptedReadback=True, recomputedInventoryMatches=True, sourceStable=True, copyStable=True,
        observerIndependent=None, crossHost=False, durableBackup=False, trainingCacheIncluded=False,
        verifiedLosses=False, scoredPeople=0, trainingEpochsAdded=0, scratchRemoved=True, peakKiB=1024,
        elapsedMicros=dict(source=200, seal=2, readback=12, recheck=14, finalChecks=5, total=233))
    return json.dumps(record, sort_keys=True, indent=2).encode()+b"\n"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def check(page, origin, expect):
    failures = []

    def guard(route):
        request = route.request
        if request.method == "GET" and request.url.startswith(origin) and "/api/" not in request.url:
            route.continue_()
        else:
            failures.append("unexpected request")
            route.abort()

    page.on("pageerror", lambda _: failures.append("page error"))
    page.route("**/*", guard)
    page.set_default_timeout(60000)
    page.goto(origin+"app/#research-labs/study-inventory")
    page.locator("#ep-panel").wait_for()
    page.context.set_offline(True)
    status = page.locator("#ep-status")
    work = page.locator("#ep-work")
    choose = page.locator("#ep-file")
    save = page.locator("#ep-export")
    expect(work.locator("tbody tr")).to_have_count(10)
    expect(work).to_contain_text("Plan only")
    expect(work).to_contain_text("Uninspected")
    expect(save).to_be_disabled()
    page.locator("#ep-fold").select_option("5")
    raw = fixture()
    choose.set_input_files({"name": "generated.json", "mimeType": "application/json", "buffer": raw})
    page.locator("#ep-check").press("Enter")
    expect(status).to_contain_text("Snapshot accounting is consistent")
    expect(page.locator("#ep-out")).to_contain_text("99 / 100")
    expect(page.locator("#ep-out")).to_contain_text("40 saved epochs without timing")
    expect(page.locator("#ep-next")).to_contain_text("unfinished windows")
    expect(work.locator("tbody tr").last).to_contain_text("post-6149")
    expect(work.locator("tbody tr").last).to_contain_text("Needs finalization")
    expect(work.locator('[role="region"]')).to_have_attribute("tabindex", "0")
    page.locator("#ep-timings summary").press("Enter")
    expect(page.locator("#ep-timings")).to_contain_text(json.loads(raw)["sha256"])
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    page.locator("#ep-fold").select_option("1")
    expect(work).to_contain_text("10 pairs finalized")
    expect(work.locator("tbody tr").first).to_contain_text("pre-6100")
    with page.expect_download() as action:
        save.press("Enter")
    exported = json.loads(action.value.path().read_bytes())
    assert exported["schema"] == "cerebro-development-worklist-v1"
    assert exported["folds"][4]["remainingPairs"] == [6149]
    assert exported["totals"]["remainingEpochs"] == 0 and not exported["totals"]["candidateForJoin"]
    assert exported["snapshotSha256"] == json.loads(raw)["sha256"]
    expect(page.locator("#ec-check")).to_be_disabled()
    page.locator("#ep-drill summary").press("Enter")
    receipt = synthetic_receipt(raw)
    field = page.locator("#ep-drill-file")
    field.set_input_files({"name":"drill.json", "mimeType":"application/json", "buffer":receipt})
    expect(save).to_be_disabled()
    expect(page.locator("#ep-check")).to_be_disabled()
    page.locator("#ep-after").set_input_files({"name":"after.json", "mimeType":"application/json", "buffer":raw})
    page.locator("#ep-check").press("Enter")
    expect(status).to_contain_text("agrees with both")
    expect(page.locator("#ep-match")).to_contain_text("110 files")
    page.locator("#ep-match summary").press("Enter")
    expect(page.locator("#ep-match")).to_contain_text(sha256(raw).hexdigest())
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    field.set_input_files({"name":"bad.json", "mimeType":"application/json", "buffer":receipt.rstrip()})
    expect(page.locator("#ep-match")).to_have_count(0)
    page.locator("#ep-check").press("Enter")
    expect(status).to_contain_text("Cannot verify recovery")
    expect(save).to_be_disabled()
    page.locator("#ep-detach").press("Enter")
    expect(field).to_have_value("")
    expect(page.locator("#ep-after")).to_have_value("")
    expect(page.locator("#ep-check")).to_be_enabled()
    choose.set_input_files({"name": "invalid.json", "mimeType": "application/json", "buffer": raw.rstrip()})
    expect(save).to_be_disabled()
    expect(page.locator("#ep-out")).to_have_text("")
    expect(work).to_contain_text("Plan only")
    page.locator("#ep-check").press("Enter")
    expect(status).to_contain_text("Cannot verify")
    page.locator("#ep-clear").press("Enter")
    expect(choose).to_have_value("")
    expect(choose).to_be_focused()
    expect(page.locator("#ep-check")).to_be_disabled()
    assert not failures, failures


def run():
    from playwright.sync_api import sync_playwright, expect
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=ROOT/"web")) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as tool:
                browser = tool.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                    args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--renderer-process-limit=1"])
                try:
                    expect.set_options(timeout=60000)
                    for width in (1280, 390):
                        page = browser.new_page(viewport={"width":width, "height":900},
                                                service_workers="block", accept_downloads=True)
                        check(page, f"http://127.0.0.1:{server.server_port}/", expect)
                        page.close()
                finally:
                    browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    run()
