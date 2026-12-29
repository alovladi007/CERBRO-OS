"""Synthetic local bench review, replay in a fresh context, and private-state invalidation."""
from copy import deepcopy
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def synthetic():
    def utc(seconds):
        return f"2024-01-01T10:00:{seconds:02d}.000Z"

    equipment = dict(
        device=dict(model="hidden-D", serial="hidden-serial", firmware="hidden-1"),
        reference=dict(model="hidden-R", serial="hidden-reference", firmware="hidden-2",
                       certificate="hidden-cert", calibratedAt=utc(0), expiresAt=utc(59)),
        settings=dict(sampleHz=10, referenceUnit="uV", measuredUnit="uV", gain=1,
                      filters="hidden-filter", montage="hidden-montage"))
    plan = dict(origin="synthetic", equipment=equipment, approvedAt=utc(1),
                limitSource="hidden-source", minSamples=10,
                timingLimits=dict(maxStepErrorMs=.02, maxPairSkewMs=1, maxClockPpm=100,
                                  maxTriggerDelayMs=.5, maxTriggerResidualMs=.1, minMarkerCoverage=.8),
                channels=[dict(reference="hidden-ref", measured="hidden-signal", peakUv=.25, rmsUv=.24,
                               trendUvPerSecond=.2, minCalibrationSpanUv=10, minSpanFraction=.45,
                               gainRange=[1.8, 2.2], maxOffsetUv=.8)])

    def session(index):
        x = [(i-5)*(2 if index == 1 else 1) for i in range(11)]
        y = [2*v+.5+(index-1)*.01 for v in x]
        if index >= 3:
            y[5] += .4
        if index == 4:
            y[6] += .4
        return dict(session=f"hidden-session-{index}", operator="hidden-B" if index == 4 else "hidden-A",
                    startedAt=utc(index*10), sourceSha256=sha256(f"test-{index}".encode()).hexdigest(),
                    equipment=deepcopy(equipment),
                    markers=[[f"hidden-event-{t}", t, t+.125] for t in (50, 500, 950)],
                    reference=dict(unit="µV", channels=["hidden-ref"],
                                   rows=[[i*100, v] for i, v in enumerate(x)]),
                    measured=dict(unit="uV", channels=["hidden-signal"],
                                  rows=[[i*100+.125, v] for i, v in enumerate(y)]))

    return dict(schema="cerebro-bench-private-v1", plan=plan, calibration=session(1),
                validation=session(2), frozenAt=utc(23)), [session(3), session(4)]


def upload(page, field, data):
    raw = data if isinstance(data, bytes) else json.dumps(data).encode("utf-8")
    page.set_input_files("#dq-"+field, dict(name=field+".json", mimeType="application/json", buffer=raw))


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert page.locator("main").evaluate("e => e.scrollWidth <= e.clientWidth + 1")


def storage_guard(page):
    assert not page.evaluate("""() => [localStorage,sessionStorage].some(store=>
        Object.keys(store).some(k=>/hidden-|cerebro-bench-private/.test(k+store.getItem(k))))""")


def visit(browser, origin, width, errors):
    page = browser.new_page(viewport=dict(width=width, height=950), service_workers="block")
    page.on("pageerror", lambda error: errors.append(str(error)))

    def guard(route):
        if route.request.method == "GET" and route.request.url.startswith(origin):
            route.continue_()
        else:
            errors.append("Unexpected request")
            route.abort()

    page.route("**/*", guard)
    page.set_default_timeout(45000)
    page.goto(origin+"app/#device-qualification")
    page.locator("#dq-registration").wait_for()
    assert page.locator("#dq-status").inner_text() == "Choose a registration to begin."
    for name in ("freeze", "score", "export", "verify"):
        assert page.locator("#dq-"+name).is_disabled()
    assert page.locator("#dq-results").is_hidden()
    fits(page)
    return page


def review(browser, origin, width):
    registration, runs = synthetic()
    errors = []
    page = visit(browser, origin, width, errors)
    with page.expect_download() as blank:
        page.click("#dq-registration-template")
    outline = json.loads(blank.value.path().read_text())
    assert outline["plan"]["origin"] == "" and outline["plan"]["channels"][0]["peakUv"] is None
    assert outline["calibration"]["sourceSha256"] == ""
    page.locator("#dq-registration-edit summary").press("Enter")
    page.fill("#dq-registration-json", '{"hidden-unclosed":')
    page.click("#dq-freeze")
    page.locator("#dq-status").filter(has_text="Invalid JSON").wait_for()
    assert "hidden-" not in page.locator("#dq-status").inner_text()
    upload(page, "registration", registration)
    assert page.locator("#dq-registration-json").input_value() == ""
    page.click("#dq-freeze")
    page.get_by_text("Registration frozen in this tab", exact=True).wait_for()
    assert page.locator("#dq-score").is_disabled()
    page.locator("#dq-fit summary").press("Enter")
    page.keyboard.press("Tab")
    assert page.locator("#dq-fit .table-wrap:focus").count() == 1
    fits(page)
    page.locator("#dq-fit summary").press("Enter")
    upload(page, "runs", runs)
    page.click("#dq-score")
    page.locator("#dq-outcome").wait_for()
    assert page.locator("#dq-outcome").inner_text() == "Outside declared limits"
    body = page.locator("#dq-results").inner_text()
    assert "A limit was exceeded in both sessions" in body
    assert "Different operator declared" in body and "Synthetic inputs" in body
    assert "hidden-" not in page.locator("main").inner_text()
    page.locator("#dq-recurrence summary").press("Enter")
    page.locator("#dq-clock summary").press("Enter")
    assert "50%" in page.locator("#dq-recurrence").inner_text()
    fits(page)
    storage_guard(page)
    with page.expect_download() as saved:
        page.click("#dq-export")
    text = saved.value.path().read_text(encoding="utf-8")
    assert "hidden-" not in text and "2024-01-01" not in text and '"rows"' not in text
    assert all(item["sourceSha256"] not in text for item in [*runs, registration["calibration"],
                                                             registration["validation"]])
    receipt = json.loads(text)
    assert not receipt["qualificationClaim"] and receipt["comparison"]["shared"] == ["channel-1/peak"]

    # A source change discards the previous decision and retains the timing failure.
    bad = deepcopy(runs)
    bad[0]["measured"]["rows"].pop(5)
    upload(page, "runs", bad)
    assert page.locator("#dq-export").is_disabled() and page.locator("#dq-results").is_hidden()
    page.click("#dq-score")
    page.get_by_text("Signal scoring withheld.", exact=False).wait_for()
    assert page.locator("#dq-recurrence").count() == 0
    page.locator("#dq-registration-edit summary").press("Enter")
    page.fill("#dq-registration-json", "{}")
    assert page.locator("#dq-score").is_disabled() and page.locator("#dq-export").is_disabled()
    assert page.locator("#dq-preview").is_hidden()
    page.locator("#dq-clear").press("Enter")
    assert page.locator("#dq-registration:focus").count() == 1
    assert page.locator("#dq-registration-json").input_value() == ""
    assert page.locator("#dq-runs").input_value() == ""
    page.close()

    reviewer = visit(browser, origin, width, errors)
    upload(reviewer, "registration", registration)
    reviewer.locator("#dq-runs-edit summary").press("Enter")
    reviewer.fill("#dq-runs-json", json.dumps(runs))
    upload(reviewer, "receipt", receipt)
    reviewer.click("#dq-verify")
    reviewer.locator("#dq-verification").filter(has_text="Receipt reproduced").wait_for()
    assert reviewer.locator("#dq-outcome").inner_text() == "Outside declared limits"
    assert reviewer.locator("#dq-score").is_disabled()
    receipt["results"][0]["channels"][0]["peakUv"] = 0
    upload(reviewer, "receipt", receipt)
    reviewer.click("#dq-verify")
    reviewer.locator("#dq-verification").filter(has_text="differ from the receipt").wait_for()
    assert reviewer.locator("#dq-export").is_disabled() and reviewer.locator("#dq-results").is_hidden()
    storage_guard(reviewer)
    reviewer.click("#dq-finish")
    assert reviewer.locator("#dq-receipt").input_value() == ""
    assert reviewer.locator("#dq-runs-json").input_value() == ""
    fits(reviewer)
    reviewer.close()
    assert not errors, errors


def run():
    web = Path(__file__).resolve().parents[1]/"web"
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=web)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        origin = f"http://127.0.0.1:{server.server_port}/"
        try:
            with sync_playwright() as api:
                browser = api.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                    args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--renderer-process-limit=1"])
                for width in (1440, 360):
                    review(browser, origin, width)
                    print(width, "verified", flush=True)
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    run()
