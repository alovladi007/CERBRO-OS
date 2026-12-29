"""Keyboard and mobile checks of the Dallas follow-up sensitivities. Aggregate files only."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
RAW = (ROOT / "docs/DALLAS-COMPLETE-CASE-RESULTS.json").read_bytes()
DATA = json.loads(RAW)
PRIMARY = json.loads((ROOT / "docs/DALLAS-FORECAST-RESULTS.json").read_bytes())
TIMING = (ROOT / "docs/DALLAS-TIMING-RESULTS.json").read_bytes()


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def signed(number, places):
    return (("+" if number > 0 else "") + f"{number:.{places}f}").replace("-", "−")


def interval(values, places=2):
    return " to ".join(signed(value, places) for value in values)


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    for selector in ("main", "#dcc-review", "#dcc-results", "#dt-review", "#dt-results"):
        width, content = page.locator(selector).evaluate("el => [el.clientWidth, el.scrollWidth]")
        assert content <= width + 1, (selector, width, content)


def scenario(page, key, position):
    row = DATA["outcomes"][key]
    original = next(pair for pair in PRIMARY["outcomes"][key]["contrasts"]
                    if pair["left"] == "bothMeasures" and pair["right"] == "persistence")
    average = original["delta"] * row["observed"] / DATA["issued"]
    if position == 0:
        overall, assumption = average, 0
    else:
        index = 0 if position < 0 else 1
        overall = original["fullGroupBounds"][index]
        assumption = row["tipping"]["missingEnvelope"][index]
    unit = "words" if key == "C" else "MRI units"
    value = signed(assumption, 4) + " " + unit
    slider = page.locator("#dcc-assumption")
    expect(slider).to_have_value(str(position))
    expect(slider).to_have_attribute("aria-valuetext", value)
    readout = page.locator("#dcc-scenario")
    expect(readout).to_have_attribute("role", "status")
    expect(readout).to_contain_text("Assumed difference " + value)
    expect(readout).to_contain_text("Across all 108 people")
    expect(readout).to_contain_text(signed(overall, 5) + " " + unit)
    expect(readout).to_contain_text("Persistence would" if overall > 0 else "fitted model would")
    fits(page)


def timing(page):
    data = json.loads(TIMING)
    panel = page.locator("#dt-review")
    target = page.locator("#dt-outcome")
    comparison = page.locator("#dt-contrast")
    expect(target).to_have_accessible_name("Timing outcome")
    expect(comparison).to_have_accessible_name("Compare follow-up intervals")
    reproduce = panel.locator("#dt-reproduce")
    prefix = "#research-labs/reproduce/dallas/visitTiming/"
    expect(reproduce).to_have_accessible_name("Reproduce this comparison")
    expect(reproduce).to_have_attribute("href", prefix+"Hmatch")
    expect(panel).to_contain_text("Only the 4.5-year horizon was available at issue")
    expect(panel).to_contain_text("Both outcomes were available for 67 people")
    expect(comparison).to_have_value("ownMinusMismatched")
    expect(page.locator("#dt-results")).to_contain_text("Primary timing question")
    page.locator("#dt-tables summary").press("Enter")
    page.keyboard.press("Tab")
    regions = page.locator("#dt-tables [role=region]")
    expect(regions.first).to_be_focused()
    page.keyboard.press("Tab")
    expect(regions.last).to_be_focused()
    for key in ("H", "C"):
        row = data["outcomes"][key]
        if key == "C":
            target.press("End")
            expect(target).to_be_focused()
            comparison.press("Home")
        expect(target).to_have_value(key)
        support = page.locator("#dt-support")
        expect(support).to_contain_text(f"{row['observed']} of 108 people")
        expect(support).to_contain_text(f"{row['missing']} missing outcomes")
        expect(support).to_contain_text(f"{row['orderedAssignments']:,} ordered pairs")
        expect(support).to_contain_text(f"{row['publishedMedianYears']} years")
        for i, choice in enumerate(("ownMinusMismatched", "mismatchedMinusIssued", "ownMinusIssued")):
            if i:
                comparison.press("ArrowDown")
                expect(comparison).to_be_focused()
            expect(comparison).to_have_value(choice)
            expect(reproduce).to_have_attribute("href", prefix+key+("match", "distribution", "total")[i])
            expect(panel).to_contain_text("six-decimal errors can change the last digit")
            entry = row["contrasts"][choice]
            value = signed(entry["difference"], 6)
            limits = interval(entry["ci95"], 6)
            expect(page.locator("#dt-estimate")).to_have_text(value)
            expect(page.locator("#dt-ci")).to_have_text(limits)
            expect(page.locator("#dt-status")).to_contain_text(value + " " + row["unit"])
            expect(page.locator("#dt-status")).to_contain_text(limits)
            expect(regions.first).to_be_visible()
            expect(regions.last.locator("tbody tr").nth(i)).to_contain_text(limits)
            for arm in row["lossMinusPersistence"].values():
                expect(regions.first).to_contain_text(signed(arm, 6))
            readout = "above zero" if entry["ci95"][0] > 0 else "spans zero"
            expect(page.locator("#dt-results")).to_contain_text(readout)
            expect(page.locator("#dallas-contrast")).to_have_value("personal")
            expect(page.locator("#dcc-outcome")).to_have_value("H")
            expect(page.locator("#dcc-assumption")).to_have_value("0")
            fits(page)
    page.locator("#dt-methods summary").press("Enter")
    expect(page.locator("#dt-methods")).to_contain_text("5,000 draws")
    expect(page.locator("#dt-methods")).to_contain_text(sha256(TIMING).hexdigest())
    expect(panel.locator('a[href$="/DALLAS-TIMING-RESULTS.md"]')).to_have_count(1)
    fits(page)
    with page.expect_download() as result:
        page.locator("#dt-export").press("Enter")
    assert result.value.suggested_filename == "DALLAS-TIMING-RESULTS.json"
    assert result.value.path().read_bytes() == TIMING
    page.locator("#dt-reset").press("Enter")
    expect(target).to_be_focused()
    expect(target).to_have_value("H")
    expect(comparison).to_have_value("ownMinusMismatched")
    expect(reproduce).to_have_attribute("href", prefix+"Hmatch")
    expect(page.locator("#dt-results")).to_contain_text("Primary timing question")


def check(page, origin):
    page.goto(origin + "app/#research-labs/dallas-forecast")
    panel = page.locator("#dcc-review")
    expect(panel).to_be_visible()
    expect(panel).to_contain_text("age, recall and MRI with persistence")
    common = DATA["common"]
    assert common == PRIMARY["coverage"]["evaluationEligibleW3"]["bothUsable"] == 67
    heading = f"What changes when the same {common} people supply both outcomes?"
    expect(panel.locator("#dcc-title")).to_have_text(heading)
    expect(panel).to_have_accessible_name(heading)
    target = page.locator("#dcc-outcome")
    slider = page.locator("#dcc-assumption")
    expect(target).to_have_accessible_name("Outcome for this sensitivity analysis")
    primary = page.locator("#dallas-estimate")
    initial = primary.inner_text()
    for key in ("C", "H"):
        if key == "H":
            target.press("End")
            expect(target).to_be_focused()
        expect(target).to_have_value(key)
        row = DATA["outcomes"][key]
        expect(page.locator("#dcc-results")).to_contain_text(f"Same {common} people with both measurements")
        expect(panel).to_contain_text(f"{row['observed']} observed outcomes")
        expect(panel).to_contain_text(f"{row['missing']} missing outcomes")
        expect(panel).to_contain_text(f"bins of {row['grid']:.2f}")
        for control, name in (("common", "commonRange"), ("interval", "commonCI95"),
                              ("shift", "shiftRange"), ("shift-interval", "shiftCI95")):
            expect(page.locator("#dcc-" + control)).to_have_text(interval(row[name]))
        expect(page.locator("#dcc-tie")).to_have_text(signed(row["tipping"]["averageAtTie"], 4))
        expect(page.locator("#dcc-bounds")).to_have_text(interval(row["publishedBounds"], 5))
        expect(slider).to_have_accessible_name("Assumed mean error difference for the missing group")
        scenario(page, key, 0)
        slider.press("Home")
        scenario(page, key, -100)
        slider.press("End")
        scenario(page, key, 100)
        expect(slider).to_be_focused()
        expect(primary).to_have_text(initial)
    page.locator("#dallas-contrast").select_option("personal")
    scenario(page, "H", 100)
    page.locator("#dcc-methods summary").press("Enter")
    expect(page.locator("#dcc-methods")).to_contain_text("5,000 draws")
    expect(page.locator("#dcc-methods")).to_contain_text(sha256(RAW).hexdigest())
    expect(panel.locator('a[href*="2f63fa693e0e43ff8e03b0f192b864b368c40437"]')).to_have_count(3)
    fits(page)
    with page.expect_download() as result:
        page.locator("#dcc-export").press("Enter")
    assert result.value.suggested_filename == "DALLAS-COMPLETE-CASE-RESULTS.json"
    assert result.value.path().read_bytes() == RAW
    page.locator("#dcc-reset").press("Enter")
    expect(slider).to_be_focused()
    scenario(page, "H", 0)
    timing(page)
    page.reload()
    expect(target).to_have_value("C")
    scenario(page, "C", 0)


def run():
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=ROOT / "web")) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        origin = f"http://127.0.0.1:{server.server_port}/"
        try:
            with sync_playwright() as tool:
                browser = tool.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                    args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
                expect.set_options(timeout=90000)
                for width in (1440, 360):
                    errors = []
                    page = browser.new_page(viewport={"width": width, "height": 940}, service_workers="block")
                    page.set_default_timeout(90000)
                    page.on("pageerror", lambda error: errors.append(str(error)))

                    def only_local(route):
                        if route.request.method == "GET" and route.request.url.startswith((origin, "blob:" + origin)):
                            route.continue_()
                        else:
                            errors.append("Unexpected request")
                            route.abort()

                    page.route("**/*", only_local)
                    check(page, origin)
                    assert not errors, errors
                    page.close()
                    print(width, "verified", flush=True)
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    run()
