"""Generated operator inputs test the offline review boundary. No real users, jobs or charges."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread
from uuid import uuid4

from playwright.sync_api import sync_playwright, expect

WEB = Path(__file__).resolve().parents[1] / "web"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fit(page):
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")


def fixture(month, method):
    start = f"2025-{month:02}-01T00:00:00.000Z"
    end = f"2025-{month:02}-20T00:00:00.000Z"
    identifier = str(uuid4())
    receipt = dict(schema="cerebro-team-replay-v1", id=identifier, projectHash="3"*64, revision=1,
                   method=method, attempts=1, result=dict(wallMillis=1000, cpuMillis=200, python="3.12.1",
                                                        peakKiB=1024, fingerprint=method["expected"]),
                   created=start, updated=start, review=None, state="verified", failure=None)
    commitment = sha256(json.dumps([identifier]).encode()).hexdigest()
    return dict(schema="cerebro-pilot-window-v1", start=start, end=end, submitted=1,
                receipts=[receipt], submissionsSha256=commitment, setups=None, resumes=None,
                access=dict(start=start, end=end, evidenceSha256="9"*64, coverage="complete", exceptions=month),
                cost=None)


def file(data):
    return dict(name="private-records.json", mimeType="application/json", buffer=json.dumps(data).encode())


def check(page, origin):
    page.goto(origin+"app/#overview")
    page.locator("#overview-operations").press("Enter")
    page.locator("#pr-published").wait_for()
    assert page.locator("#pr-read").is_disabled()
    expect(page.locator("#pr-published")).to_contain_text("27 / 27")
    expect(page.locator("#pr-published")).to_contain_text("25 / 25")
    expect(page.locator("#pr-published")).to_contain_text("24 / 25")
    expect(page.locator("#pr-two-attempts")).to_contain_text("CAMRI validation failed")
    page.locator("#pr-published summary").press("Enter")
    rows = page.locator("#pr-published tbody tr")
    assert rows.count() == 5 + 27
    drills = page.locator("#pr-drills")
    expect(drills.locator("#dr-coverage")).to_contain_text("6 of 7 methods")
    choose = drills.locator("#dr-method")
    detail = drills.locator("#dr-result")
    expect(detail).to_contain_text("245.313 s")
    expect(detail.locator("tbody tr")).to_have_count(8)
    choose.select_option("eeg-archive")
    expect(detail).to_contain_text("No verified receipt")
    assert not detail.locator("table").count()
    choose.select_option("epi-motion")
    expect(detail.locator("tbody tr")).to_have_count(1)
    expect(detail).to_contain_text("After 250 ms")
    expect(detail).to_contain_text("136 ms")
    expect(detail).to_contain_text("67,129 ms")
    expect(detail).to_contain_text("617 ms")
    expect(detail).to_contain_text("83.63 ms")
    expect(detail).to_contain_text("42.008 s")
    choose.press("Home")
    expect(detail).to_contain_text("245.313 s")
    choose.select_option("chb-annotations")
    expect(detail.locator("tbody tr")).to_have_count(2)
    expect(detail).to_contain_text("504 ms")
    expect(detail).to_contain_text("68.17 ms")
    drills.locator("summary").press("Enter")
    fit(page)
    with page.expect_download() as receipt_file:
        drills.locator("#dr-download").press("Enter")
    assert receipt_file.value.path().read_bytes() == (WEB.parent/"docs/TEAM-REPLAY-RECEIPTS.json").read_bytes()
    with page.expect_download() as audit_file:
        drills.locator("#dr-report").press("Enter")
    drill_audit = json.loads(audit_file.value.path().read_bytes())
    assert drill_audit["reports"] == 8 and drill_audit["attempts"] == 15
    assert drill_audit["methodsWithoutVerifiedReport"] == drill_audit["missingRetryEvidence"] == ["eeg-archive"]
    assert drill_audit["methodsWithVerifiedReport"] == 6
    assert drill_audit["humanReviews"] == drill_audit["freshExecutions"] == 0
    assert drill_audit["billedCost"] is None
    drills.locator("summary").press("Enter")
    clock = page.locator("#pr-clock")
    expect(clock).to_contain_text("102 s")
    limits = clock.locator("#pr-limit")
    groups = clock.locator("#pr-boundary")
    gaps = clock.locator("#pr-gaps")
    expect(gaps).to_contain_text("5 / 8")
    limits.select_option("300")
    expect(gaps).to_contain_text("7 / 8")
    groups.select_option("stop-request")
    expect(gaps).to_contain_text("1 / 2")
    groups.select_option("budget")
    expect(gaps).to_contain_text("6 / 6")
    clock.locator("#pr-clock-detail summary").press("Enter")
    expect(clock.locator("tbody tr")).to_have_count(17)
    fit(page)
    with page.expect_download() as clock_file:
        clock.locator("#pr-clock-export").press("Enter")
    assert sha256(clock_file.value.path().read_bytes()).hexdigest() == "1c9c6bb2429884eabdbf6c30b8485a17442a3b4f2e0761dc66c4f446801e9f4b"

    camri = rows.filter(has_text="camri validation")
    assert camri.count() == 1
    expect(camri.locator("td").nth(2)).to_contain_text("failed")
    expect(camri.locator("td").nth(3)).to_contain_text("passed")
    expect(camri.locator("td").nth(4)).to_contain_text("passed")
    donor = rows.filter(has_text="state donors")
    expect(donor.locator("td").nth(3)).to_contain_text("Outside selection")
    expect(donor.locator("td").nth(4)).to_contain_text("passed")
    fit(page)
    method = page.evaluate("async()=>(await import('../lib/pilot-release.mjs')).pilotRelease.methods[0]")
    current, prior = fixture(2, method), fixture(1, method)
    now, earlier = page.locator("#pr-current"), page.locator("#pr-earlier")
    load, export = page.locator("#pr-read"), page.locator("#pr-save")
    result = page.locator("#pr-results")
    page.context.set_offline(True)
    now.set_input_files(file(current["receipts"][0]))
    load.press("Enter")
    expect(result).to_contain_text("Sample only", timeout=60000)
    fit(page)
    now.set_input_files(file(current))
    assert export.is_disabled() and result.inner_text() == ""
    earlier.set_input_files(file(current))
    load.press("Enter")
    expect(page.locator("#pr-status")).to_contain_text("Review unavailable", timeout=60000)
    assert export.is_disabled()
    earlier.set_input_files(file(prior))
    load.press("Enter")
    expect(result).to_contain_text("100.0%", timeout=60000)
    expect(result).to_contain_text("Current period minus earlier period")
    fit(page)
    with page.expect_download() as event:
        export.press("Enter")
    text = event.value.path().read_text()
    summary = json.loads(text)
    assert summary["changes"]["accessChange"] == 1 and not summary["sample"]
    for marker in (current["start"], prior["receipts"][0]["id"], method["pin"], "private-records"):
        assert marker not in text
    page.locator("#pr-clear").press("Enter")
    assert result.inner_text() == "" and load.is_disabled() and export.is_disabled()
    assert not now.evaluate("x=>x.files.length") and not earlier.evaluate("x=>x.files.length")


with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=WEB)) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                         args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"])
            origin = f"http://127.0.0.1:{server.server_port}/"
            for width in (1440, 390):
                page = browser.new_page(viewport=dict(width=width, height=940), service_workers="block")
                errors = []
                page.set_default_timeout(100000)
                page.on("pageerror", lambda exc: errors.append(str(exc)))
                page.route("**/*", lambda r: r.continue_() if r.request.method == "GET" and
                           r.request.url.startswith(origin) else r.abort())
                check(page, origin)
                assert not errors, errors
                page.close()
                print(width, "offline, comparison, export and reset checked", flush=True)
            browser.close()
    finally:
        server.shutdown()
