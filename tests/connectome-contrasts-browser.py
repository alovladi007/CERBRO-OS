"""Local-only route, controls, accessible tables and aggregate exports at phone and desktop widths."""
import csv
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright, expect


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert page.locator("main").evaluate("el => el.scrollWidth <= el.clientWidth+1")


def check_calibration(page):
    raw = (Path(__file__).resolve().parents[1]/"docs/CONNECTOME-CALIBRATION-RESULTS.json").read_bytes()
    report = json.loads(raw)
    panel = page.locator("#ccal-review")
    panel.locator("#ccal-gain").wait_for()
    page.locator("#cc-calibration").press("Enter")
    expect(panel).to_be_focused()
    expect(panel).to_have_accessible_name("Local EEG calibration")
    scope, comparator = panel.locator("#ccal-scope"), panel.locator("#ccal-comparator")
    expect(scope).to_have_accessible_name("Calibration population")
    expect(comparator).to_have_accessible_name("Compare calibration with")
    reproduce = panel.locator("#ccal-reproduce")
    prefix = "#research-labs/reproduce/paired/centerCalibration/"
    expect(reproduce).to_have_attribute("href", prefix+"mean")
    expect(reproduce).to_have_accessible_name("Reproduce this gain")
    expect(panel.locator("#ccal-gain")).to_have_text("−4.424%")
    expect(panel.locator("#ccal-ci")).to_contain_text("−5.811% to −3.037%")
    expect(panel.locator("#ccal-counts")).to_contain_text("8,777,580 ordered comparisons")
    expect(panel.locator("#ccal-screen")).to_contain_text("Calibration failed the primary test")
    expect(panel.locator("#ccal-screen b")).to_have_text(["Failed", "Met", "Met"])
    panel.locator("#ccal-anatomy summary").press("Enter")
    expect(panel.locator("#ccal-breakdown")).to_contain_text("0.00030885")
    panel.locator("#ccal-errors summary").press("Enter")
    page.keyboard.press("Tab")
    region = panel.locator("#ccal-table [role=region]")
    expect(region).to_be_focused()
    expect(region.locator("tbody tr")).to_have_count(6)
    expect(panel.locator("#ccal-chart [data-ccal-row]")).to_have_count(6)
    fits(page)
    comparator.press("ArrowDown")
    expect(comparator).to_be_focused()
    expect(comparator).to_have_value("original")
    expect(reproduce).to_have_attribute("href", prefix+"original")
    expect(panel.locator("#ccal-gain")).to_have_text("+8.710%")
    expect(panel.locator("#ccal-ci")).to_contain_text("+5.316% to +12.103%")
    comparator.press("End")
    expect(reproduce).to_have_attribute("href", prefix+"mismatch")
    expect(panel.locator("#ccal-ci")).to_contain_text("−0.805% to +1.545%")
    scope.press("ArrowDown")
    expect(scope).to_be_focused()
    expect(scope).to_have_value("equalPerson")
    expect(panel.locator("#ccal-gain")).to_have_text("+0.585%")
    expect(panel.locator("#ccal-ci")).to_contain_text("Point estimate only")
    for key, option in (("calibratedMismatch", "peopleMismatch"), ("trainingMean", "peopleMean"),
                        ("original", "peopleOriginal")):
        comparator.select_option(key)
        expect(reproduce).to_have_attribute("href", prefix+option)
        expect(reproduce).to_have_accessible_name("Reproduce this gain")
    for name, record in report["centers"].items():
        scope.select_option(name)
        expect(panel.locator("#ccal-chart [aria-current=true]")).to_have_attribute("data-ccal-row", name)
        expect(panel.locator("#ccal-counts")).to_contain_text(f"{record['people']} people")
        expect(panel.locator("#ccal-counts")).to_contain_text(f"{record['orderedComparisons']:,} ordered comparisons")
        expect(panel.locator("#ccal-breakdown")).to_contain_text(f"{record['terms']['panelVariance']:.8f}")
        for key, option in (("trainingMean", "mean"), ("original", "original"), ("calibratedMismatch", "mismatch")):
            comparator.select_option(key)
            expect(reproduce).to_have_attribute("href", prefix+option)
            expect(reproduce).to_have_accessible_name("Reproduce equal-center gain")
            expect(panel.locator("#ccal-summary")).to_contain_text("across all four groups")
            text = f"{record['effects'][key+'Gain']:+.3%}".replace("-", "−")
            expect(panel.locator("#ccal-gain")).to_have_text(text)
            expect(panel.locator("#ccal-status")).to_contain_text(text)
            expect(panel.locator("#ccal-ci")).to_contain_text("Point estimate only")
        fits(page)
    panel.locator("#ccal-methods summary").press("Enter")
    expect(panel.locator("#ccal-methods")).to_contain_text(sha256(raw).hexdigest())
    expect(panel.locator('a[href$="/CONNECTOME-CALIBRATION-RESULTS.md"]')).to_have_count(1)
    expect(page.locator("#cc-atlas")).to_have_value("destrieux")
    expect(page.locator("#sd-gain")).to_have_text("−1.801%")
    fits(page)
    with page.expect_download() as output:
        panel.locator("#ccal-export").press("Enter")
    assert output.value.suggested_filename == "CONNECTOME-CALIBRATION-RESULTS.json"
    assert output.value.path().read_bytes() == raw
    panel.locator("#ccal-reset").press("Enter")
    expect(scope).to_be_focused()
    expect(scope).to_have_value("equalCenter")
    expect(comparator).to_have_value("trainingMean")
    expect(panel.locator("#ccal-gain")).to_have_text("−4.424%")
    expect(reproduce).to_have_attribute("href", prefix+"mean")
    expect(reproduce).to_have_accessible_name("Reproduce this gain")


def check_distance(page):
    raw = (Path(__file__).resolve().parents[1]/"docs/SESSION-DISTANCE-RESULTS.json").read_bytes()
    panel = page.locator("#sd-review")
    panel.locator("#sd-gain").wait_for()
    page.locator("#cc-distance").press("Enter")
    assert page.locator("#sd-review:focus").count() == 1
    expect(panel).to_have_accessible_name("Predicting relative scan distances")
    measure, baseline = panel.locator("#sd-measure"), panel.locator("#sd-baseline")
    expect(measure).to_have_accessible_name("Distance measure")
    expect(baseline).to_have_accessible_name("Compare position plus EEG with")
    assert "−2.484%" == panel.locator("#sd-gain").inner_text()
    assert "−14.729% to +2.884%" in panel.locator("#sd-summary").inner_text()
    assert "7,938 of 19,999" in panel.inner_text()
    assert "0.39695" in panel.locator("#sd-screen").inner_text()
    assert panel.locator("#sd-screen").inner_text().count("Did not pass") == 2
    panel.locator("#sd-ranking summary").press("Enter")
    assert "8 of 23" in panel.locator("#sd-pairs").inner_text()
    assert "7.67 / 23" in panel.locator("#sd-pairs").inner_text()
    baseline.press("End")
    assert page.locator("#sd-baseline:focus").count() == 1
    assert panel.locator("#sd-gain").inner_text() == "+1.196%"
    assert "Point estimate only" in panel.locator("#sd-summary").inner_text()
    assert "0.021435309" in panel.locator("#sd-errors").inner_text()
    assert panel.locator("#sd-errors svg").count() == 3
    fits(page)
    measure.press("End")
    assert page.locator("#sd-measure:focus").count() == 1
    assert panel.locator("#sd-gain").inner_text() == "+10.653%"
    assert "7 of 23" in panel.locator("#sd-pairs").inner_text()
    baseline.press("Home")
    assert panel.locator("#sd-gain").inner_text() == "−1.801%"
    assert "−16.135% to +4.612%" in panel.locator("#sd-summary").inner_text()
    assert "0.016320064" in panel.locator("#sd-errors").inner_text()
    assert "0.39695" in panel.locator("#sd-screen").inner_text()
    assert page.locator("#cc-atlas").input_value() == "destrieux"
    panel.locator("#sd-methods summary").press("Enter")
    assert sha256(raw).hexdigest() in panel.locator("#sd-methods").inner_text()
    assert panel.locator('a[href$="SESSION-DISTANCE-RESULTS.md"]').count() == 1
    fits(page)
    with page.expect_download() as output:
        panel.locator("#sd-export").press("Enter")
    assert output.value.suggested_filename == "Cerebro-Session-Distance.json"
    assert output.value.path().read_bytes() == raw


def check(page, origin):
    page.goto(origin+"app/#research-labs/connectome-contrasts")
    page.locator("#cc-gain").wait_for()
    assert page.locator("main h1").inner_text() == "EEG and fMRI differences"
    assert page.locator("#cc-gain").inner_text() == "−0.003273%"
    summary = page.locator("#cc-summary").inner_text()
    assert "691 pairs" in summary and "−0.015862% to +0.001641%" in summary
    assert "11,583 of 19,999" in page.locator("#cc-identity").inner_text()
    assert "−0.001884%" in page.locator("#cc-within").inner_text()
    assert page.locator("#cc-centers [data-center]").count() == 4
    assert page.locator("#cc-centers [aria-current=true]").get_attribute("data-center") == "64Ch3T"
    assert "325 pairs" in page.locator("#cc-detail").inner_text()
    assert page.locator("main a[href$='CONNECTOME-CONTRASTS-PLAN.md']").count() == 1
    assert page.locator("main a[href$='CONNECTOME-CONTRASTS-RESULTS.md']").count() == 1
    assert page.locator("main a[href='#research-labs/state-replay']").count() == 1
    fits(page)

    page.locator("#cc-comparator").press("End")
    assert page.locator("#cc-comparator").input_value() == "mismatch"
    assert page.locator("#cc-gain").inner_text() == "−0.002420%"
    assert "Both target people are excluded" in page.locator("#cc-summary").inner_text()
    page.select_option("#cc-center", "64Ch7T")
    assert "36 pairs" in page.locator("#cc-detail").inner_text()
    assert "63 people" in page.locator("#cc-detail").inner_text()
    assert page.locator("#cc-centers [aria-current=true]").get_attribute("data-center") == "64Ch7T"
    page.select_option("#cc-atlas", "destrieux")
    assert "10,878" in page.locator("#cc-summary").inner_text()
    assert "+0.000051%" in page.locator("#cc-within").inner_text()
    page.select_option("#cc-scenario", "raw")
    assert page.locator("#cc-gain").inner_text() == "−0.002218%"
    page.select_option("#cc-scenario", "firstSession")
    assert page.locator("#cc-gain").inner_text() == "−0.000625%"
    assert "72 sessions" in page.locator("#cc-summary").inner_text()
    assert "Point estimate only" in page.locator("#cc-summary").inner_text()
    assert "75 sessions" in page.locator("#cc-within").inner_text()
    page.locator("#cc-errors summary").press("Enter")
    page.keyboard.press("Tab")
    assert page.locator("#cc-table .table-wrap:focus").count() == 1
    assert page.locator("#cc-table tbody tr").count() == 5
    assert "Kernel MSE" not in page.locator("#cc-table").inner_text()
    page.locator("#cc-methods summary").press("Enter")
    assert "10,000 bootstrap" in page.locator("#cc-methods").inner_text()
    fits(page)

    with page.expect_download() as output:
        page.click("#cc-export")
    report = json.loads(output.value.path().read_text(encoding="utf-8"))
    assert report["selection"] == dict(atlas="destrieux", scenario="firstSession",
                                       comparator="mismatch", center="64Ch7T")
    assert report["report"]["coverage"]["totals"] == dict(people=72, sessions=121,
                                                           personPairs=691, sessionPairs=72)
    assert set(report["report"]["results"]) == {"desikan", "destrieux"}
    with page.expect_download() as output:
        page.click("#cc-csv")
    with output.value.path().open(encoding="utf-8", newline="") as stream:
        rows = list(csv.DictReader(stream))
    assert len(rows) == 5 and rows[-1]["people"] == "72" and rows[-1]["sessions_used"] == "72"
    assert rows[-1]["gain_vs_zero_p025"] == "" and rows[-1]["kernel_mse"] == ""
    assert float(rows[-1]["gain_vs_mismatch"]) == report["report"]["results"]["destrieux"][
        "firstSession"]["pooled"]["gainVsMismatch"]

    check_distance(page)
    check_calibration(page)
    page.locator("#cc-reset").press("Enter")
    assert page.locator("#cc-atlas:focus").count() == 1
    assert page.locator("#cc-gain").inner_text() == "−0.003273%"
    assert "Kernel MSE" in page.locator("#cc-table").inner_text()
    assert page.locator("#cc-center").input_value() == "64Ch3T"
    assert page.locator("#sd-gain").inner_text() == "−1.801%"
    fits(page)
    page.locator('main a[href="#research-labs/connectome"]').click()
    page.locator("#fc-contrasts").wait_for()
    page.locator("#fc-contrasts").press("Enter")
    page.locator("#cc-gain").wait_for()
    assert page.locator("#cc-gain").inner_text() == "−0.003273%"


def run():
    web = Path(__file__).resolve().parents[1] / "web"
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=web)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        origin = f"http://127.0.0.1:{server.server_port}/"
        try:
            with sync_playwright() as api:
                browser = api.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                    args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--renderer-process-limit=1"])
                for width in (1440, 360):
                    page = browser.new_page(viewport=dict(width=width, height=940), service_workers="block")
                    errors = []
                    page.on("pageerror", lambda exc: errors.append(str(exc)))

                    def guard(route):
                        if route.request.method == "GET" and route.request.url.startswith(origin):
                            route.continue_()
                        else:
                            errors.append("Unexpected request")
                            route.abort()

                    page.route("**/*", guard)
                    page.set_default_timeout(45000)
                    check(page, origin)
                    assert not errors, errors
                    page.close()
                    print(width, "verified", flush=True)
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    run()
