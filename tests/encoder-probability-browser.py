"""Generated matching and mismatched local probability receipts. No private inputs."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from math import isclose
import os
from pathlib import Path
import subprocess
from threading import Thread

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
STUDY = "app/#research-labs/study-inventory"
REPORT = "EEG-PROBABILITY-LOCAL.json"
PROTOCOL = "fc59f93d1fe91f8423ac973f97b6f16d49661796"
NAMES = dict(post="After cue", pre="Before cue", band="Band power", neutral="Neutral")


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def local_only(route, origin, errors):
    url = route.request.url
    if not url.startswith(origin) or route.request.method != "GET":
        errors.append("Unexpected request")
        route.abort()
    else:
        route.continue_()


def choose(page, field, data):
    page.locator("#eprob-" + field).set_input_files(dict(
        name="generated-" + field + ".json", mimeType="application/json", buffer=data))


def signed(x):
    return ("+" if x > 0 else "") + f"{x or 0:.8f}".replace("-", "−")


def interval(pair, formatter=signed):
    return " to ".join(map(formatter, pair))


def cells(region):
    return region.locator("tbody tr").evaluate_all(
        "rows => rows.map(row => Array.from(row.cells, c => c.textContent.trim()))")


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    for selector in ("main", "#eprob-panel", "#eprob-results", "#eprob-comparison", "#eprob-plot", "#eprob-ensemble"):
        width, content = page.locator(selector).evaluate("x => [x.clientWidth, x.scrollWidth]")
        assert width > 0 and content <= width + 1, (selector, width, content)


def scrollable(page, region):
    expect(region).to_be_focused()
    if page.viewport_size["width"] == 360:
        assert region.evaluate("el => el.scrollWidth > el.clientWidth")
        region.press("ArrowRight")
        expect(region).not_to_have_js_property("scrollLeft", 0)
        assert region.evaluate("el => el.scrollLeft > 0")


def comparisons(page, report):
    reference = page.locator("#eprob-reference")
    expect(reference).to_have_accessible_name("Compare after-cue EEG with")
    region = page.get_by_role("region", name="Brier scores and paired differences")
    reference.focus()
    page.keyboard.press("Tab")
    scrollable(page, region)
    rows = cells(region)
    assert len(rows) == 4
    for row, key in zip(rows, ("post", "band", "pre", "neutral"), strict=True):
        model = report["models"].get(key)
        score = model["brier"] if model else report["neutral"]
        limits = interval(model["interval"], lambda x: f"{x:.8f}") if model else "Fixed"
        assert row[:3] == [NAMES[key], f"{score:.8f}", limits]
        if key == "post":
            assert row[3:] == ["Reference", "—"]
            continue
        if key != "band":
            reference.press("ArrowDown")
            expect(reference).to_be_focused()
        expect(reference).to_have_value(key)
        effect = report["effects"][key]
        assert abs((score - report["models"]["post"]["brier"]) - effect["gain"]) <= 1e-12
        gain, bounds = signed(effect["gain"]), interval(effect["interval"])
        assert row[3:] == [gain, bounds]
        expect(page.locator("#eprob-gain")).to_have_text(gain)
        expect(page.locator("#eprob-interval")).to_have_text(bounds)
        expect(page.locator("#eprob-announcement")).to_contain_text(bounds)
        lo, hi = effect["interval"]
        meaning = "Inconclusive" if lo <= 0 <= hi else (
            "favors the after-cue encoder" if lo > 0 else "favors the comparator")
        expect(page.locator("#eprob-conclusion")).to_contain_text(meaning)
        if key == "band":
            expect(page.locator("#eprob-primary")).to_contain_text(meaning)
            expect(page.locator("#eprob-primary")).to_be_hidden()
        else:
            expect(page.locator("#eprob-primary")).to_be_visible()
        label = "Primary comparison" if key == "band" else "Secondary comparison"
        expect(page.locator("#eprob-comparison")).to_contain_text(label)
        assert sum(effect[k] for k in ("lower", "tied", "higher")) == report["participants"]
        expect(page.locator("#eprob-counts")).to_have_text(
            "The after-cue score was lower for {lower} people, tied for {tied} and higher for {higher}.".format(**effect))
        fits(page)


def published_bins(slots):
    """Walk verified spans independently. Padding cannot supply a second row."""
    assert len(slots) == 10
    bins = []
    start = 0
    while start < 10:
        row = slots[start]
        end = row["end"]
        assert row["start"] == start and start < end <= (5 if start < 5 else 10)
        if row["trials"]:
            assert 5 <= row["contributors"] <= row["trials"]
        else:
            assert row["contributors"] == 0
        for extra in slots[start + 1:end]:
            assert (extra["start"], extra["end"]) == (start, end)
            assert extra["trials"] == extra["contributors"] == extra["totalWeight"] == 0
            assert extra["meanProbability"] is extra["observedRate"] is None
        bins.append(row)
        start = end
    return bins


def generated_pooling(page):
    """Exercise merged ranges and an empty bin off-screen, without replacing the verifier."""
    result = page.evaluate("""async () => {
        const { probabilityBins } = await import('/app/js/views/encoder-probability.mjs');
        const slots = Array.from({length:10}, (_, i) => ({
          start:i < 4 ? 0 : i === 4 ? 4 : 5, end:i < 4 ? 4 : i === 4 ? 5 : 10,
          contributors:0, trials:0, totalWeight:0, meanProbability:null, observedRate:null
        }));
        for (const i of [0,5]) Object.assign(slots[i], {contributors:5, trials:8, totalWeight:.5,
          meanProbability:i ? .85 : .18, observedRate:i ? .75 : .25});
        const v = probabilityBins(slots, 'post', 3);
        const el = document.createElement('div');
        el.innerHTML = '<select>' + v.choices + '</select>' + v.plot + v.readout + v.table;
        return [
          el.querySelector('select').value, [...el.querySelectorAll('option')].map(o => o.value),
          [...el.querySelectorAll('tbody th')].map(cell => cell.textContent),
          [...el.querySelectorAll('[data-eprob-point]')].map(p => p.dataset.eprobPoint),
          el.querySelectorAll('[data-eprob-bar]').length, el.querySelector('h3').textContent
        ];
    }""")
    assert result == ["0", ["0", "4", "5"], ["[0.0, 0.4)", "[0.4, 0.5)", "[0.5, 1.0]"],
                      ["0", "5"], 3, "Probability bin [0.0, 0.4)"]


def check_plot(page, bins):
    svg = page.locator("#eprob-plot svg")
    # Read coordinates directly to catch a swapped axis, a dot at zero for an
    # empty bin, or trial count substituted for a participant-weighted mean.
    geometry = svg.evaluate("""s => ({
        points:Object.fromEntries(Array.from(s.querySelectorAll('[data-eprob-point]'),
          p => [p.dataset.eprobPoint, [p.cx.baseVal.value, p.cy.baseVal.value]])),
        bars:Array.from(s.querySelectorAll('[data-eprob-bar]'), p => p.height.baseVal.value),
        counts:Array.from(s.querySelectorAll('[data-eprob-count]'), p => Number(p.textContent)),
        targets:Array.from(s.querySelectorAll('[data-eprob-pick]'),
          p => [Number(p.dataset.eprobPick), p.x.baseVal.value, p.width.baseVal.value]),
        identity:Array.from(['x', 'y', 'width', 'height'], k => s.querySelector('path.marker').getBBox()[k])
    })""")
    trials = [b["trials"] for b in bins]
    assert geometry["counts"] == trials
    assert set(geometry["points"]) == {str(b["start"]) for b in bins if b["trials"]}
    left, top, width, height = geometry["identity"]
    assert width == height > 0
    bars = geometry["bars"]
    assert len(bars) == len(bins) and max(bars) > 0
    for i, (b, target) in enumerate(zip(bins, geometry["targets"], strict=True)):
        start, x0, span = target
        assert start == b["start"]
        assert isclose((x0 - left) / width, start / 10, abs_tol=1e-6)
        assert isclose(span / width, (b["end"] - start) / 10, abs_tol=1e-6)
        assert isclose(bars[i] / max(bars), trials[i] / max(trials), abs_tol=1e-6)
        if trials[i]:
            x, y = geometry["points"][str(start)]
            assert isclose((x - left) / width, b["meanProbability"], abs_tol=1e-6)
            assert isclose(1 - (y - top) / height, b["observedRate"], abs_tol=1e-6)


def reliability(page, report):
    model = page.locator("#eprob-model")
    bucket = page.locator("#eprob-bin")
    expect(model).to_have_accessible_name("Probability model")
    expect(bucket).to_have_accessible_name("Inspect probability bin")
    expect(bucket).to_have_value("5")
    page.locator("#eprob-bin-table summary").press("Enter")
    page.keyboard.press("Tab")
    scrollable(page, page.get_by_role("region", name="Probability bins for After cue"))
    selected = 5
    for key in ("post", "band", "pre"):
        if key != "post":
            model.press("ArrowDown")
            expect(model).to_be_focused()
        expect(model).to_have_value(key)
        bins = published_bins(report["models"][key]["bins"])
        containing = next(b for b in bins if b["start"] <= selected < b["end"])
        expect(bucket).to_have_value(str(containing["start"]))
        assert sum(b["trials"] for b in bins) == report["trials"]
        assert abs(sum(b["totalWeight"] for b in bins) - 1) < 1e-12
        rows = cells(page.get_by_role("region", name="Probability bins for " + NAMES[key]))
        assert len(rows) == len(bins) == bucket.locator("option").count()
        for row, b in zip(rows, bins, strict=True):
            label = f'[{b["start"] / 10:.1f}, {b["end"] / 10:.1f}' + ("]" if b["end"] == 10 else ")")
            assert row[:3] == [label, str(b["trials"]), str(b["contributors"])]
            assert float(row[3]) == b["totalWeight"]
            if b["trials"]:
                assert list(map(float, row[4:])) == [b["meanProbability"], b["observedRate"]]
            else:
                assert row[4:] == ["Undefined", "Undefined"]
        check_plot(page, bins)
        for i, b in enumerate(bins):
            bucket.press("ArrowDown" if i else "Home")
            expect(bucket).to_have_value(str(b["start"]))
            expect(bucket).to_be_focused()
            readout = page.locator("#eprob-selected")
            expect(readout).to_contain_text(rows[i][0])
            if b["trials"]:
                expect(readout).to_contain_text(f'From {b["contributors"]} people')
                expect(readout.locator(".metric strong")).to_have_text([
                    f'{b["meanProbability"]:.8f}', f'{b["observedRate"]:.8f}', f'{b["trials"]:,}',
                    f'{100 * b["totalWeight"]:.3f}%'])
            else:
                expect(readout).to_contain_text("No trials")
                expect(readout.locator(".metric")).to_have_count(0)
        selected = next(b["start"] for b in bins if b["start"] <= 2 < b["end"])
        page.locator(f'[data-eprob-pick="{selected}"]').click()
        expect(bucket).to_have_value(str(selected))
        expect(page.locator("#eprob-reference")).to_have_value("neutral")
        fits(page)
    return selected


def sizes(page, report, selected):
    control = page.locator("#eprob-size")
    expect(control).to_have_accessible_name("Starts per window")
    expect(control).to_have_value("10")
    expected = report["ensemble"]["expected"]
    for key in ("pre", "post"):
        assert abs(expected[key][-1] - report["models"][key]["brier"]) <= 1e-12
    for i, (k, n) in enumerate(((1, 10), (2, 45), (5, 252), (10, 1))):
        control.press("ArrowDown" if i else "Home")
        expect(control).to_be_focused()
        expect(control).to_have_value(str(k))
        readout = page.locator("#eprob-size-result")
        expect(readout).to_contain_text(f"{5 * k} fits per window")
        expect(readout).to_contain_text(f"{n} possible subset")
        expect(readout.locator(".metric strong")).to_have_text(
            [f"{expected[key][i]:.8f}" for key in ("post", "pre")])
        expect(readout.locator(".metric small")).to_have_text(
            [signed(expected[key][i] - expected[key][-1]) + " vs all fits" for key in ("post", "pre")])
        region = page.get_by_role("region", name="Expected Brier scores by ensemble size")
        rows = cells(region)
        assert len(rows) == 4
        assert rows[i] == [f"{k} Selected", str(5 * k), str(n),
                           f'{expected["post"][i]:.8f}', f'{expected["pre"][i]:.8f}']
        expect(page.locator("#eprob-bin")).to_have_value(str(selected))
        expect(page.locator("#eprob-model")).to_have_value("pre")
        expect(page.locator("#eprob-reference")).to_have_value("neutral")
    page.keyboard.press("Tab")
    scrollable(page, region)
    fits(page)


def exercise(page, raw):
    report = json.loads(raw)
    assert report["protocol"] == PROTOCOL
    assert (report["participants"], report["trials"], report["developmentPeople"],
            report["developmentTrials"]) == (43, 1918, 60, 2692)
    expect(page.locator("#eprob-status")).to_contain_text("two local reports match")
    expect(page.locator("#eprob-support")).to_contain_text("43 held-out people contributed 1,918")
    comparisons(page, report)
    selected = reliability(page, report)
    sizes(page, report, selected)
    page.locator("#eprob-methods summary").press("Enter")
    methods = page.locator("#eprob-methods")
    for text in (sha256(raw).hexdigest(), report["methodSha256"], report["developmentReportSha256"],
                 report["sourceReportSha256"], "2,692 trials from 60", "10,000 draws of 43"):
        expect(methods).to_contain_text(text)
    expect(methods.locator(f'a[href*="{PROTOCOL}/docs/EEG-PROBABILITY-PLAN.md"]')).to_have_count(1)
    expect(methods.locator('a[href="https://doi.org/10.13026/C28G6P"]')).to_have_count(1)
    fits(page)
    page.locator("#eprob-size").press("Home")
    with page.expect_download() as saved:
        page.locator("#eprob-export").press("Enter")
    assert saved.value.suggested_filename == REPORT
    assert saved.value.path().read_bytes() == raw
    page.locator("#eprob-reset").press("Enter")
    expect(page.locator("#eprob-reference")).to_be_focused()
    for key, value in (("reference", "band"), ("model", "post"), ("bin", "5"), ("size", "10")):
        expect(page.locator("#eprob-" + key)).to_have_value(value)
    page.locator("#eprob-summary").press("Enter")
    expect(page.locator("#eprob-results")).to_be_hidden()
    page.locator("#eprob-summary").press("Enter")
    expect(page.locator("#eprob-export")).to_be_visible()
    expect(page.locator("#eprob-export")).to_have_count(1)


def run():
    raw = subprocess.check_output(["node", "tests/encoder-probability.test.mjs", "--fixture"], cwd=ROOT)
    assert json.loads(raw)["schema"] == "cerebro-eeg-probability-v1" and len(raw) <= 32768
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=WEB)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        origin = f"http://127.0.0.1:{server.server_port}/"
        try:
            with sync_playwright() as api:
                browser = api.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                    args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--renderer-process-limit=1"])
                expect.set_options(timeout=30000)
                for width in (360, 1440):
                    page = browser.new_page(viewport={"width": width, "height": 930}, service_workers="block")
                    page.set_default_timeout(90000)
                    errors = []
                    page.on("pageerror", lambda error: errors.append(str(error)))
                    page.route("**/*", lambda route: local_only(route, origin, errors))
                    page.goto(origin + STUDY)
                    panel = page.locator("#eprob-panel")
                    expect(panel).to_be_visible()
                    expect(panel).to_have_accessible_name("How accurate are the probabilities of a right cue?")
                    expect(page.locator("#eprob-details")).not_to_have_attribute("open", "")
                    expect(page.locator("#eprob-results")).to_be_empty()
                    expect(page.locator("#eprob-export")).to_have_count(0)
                    before = page.locator("#encoder-published").inner_text()
                    page.locator("#eprob-summary").press("Enter")
                    check = page.locator("#eprob-check")
                    expect(check).to_be_disabled()
                    expect(panel).to_contain_text("cannot prove independent execution")
                    choose(page, "first", raw)
                    expect(check).to_be_disabled()
                    choose(page, "second", raw)
                    expect(check).to_be_enabled()
                    expect(page.locator("#eprob-results")).to_be_empty()
                    check.press("Enter")
                    exercise(page, raw)
                    if width == 360:
                        generated_pooling(page)
                        # Extra whitespace leaves parsed values unchanged, but the two files must match exactly.
                        choose(page, "second", raw + b" ")
                        expect(page.locator("#eprob-results")).to_be_empty()
                        check.press("Enter")
                        expect(page.locator("#eprob-status")).to_contain_text("could not be verified")
                        expect(page.locator("#eprob-results")).to_be_empty()
                        expect(panel.locator("select, table, svg, #eprob-export")).to_have_count(0)
                        for field in ("first", "second"):
                            choose(page, field, b'{"schema":"bad"}')
                        check.press("Enter")
                        expect(page.locator("#eprob-status")).to_contain_text("could not be verified")
                        expect(page.locator("#eprob-results")).to_be_empty()
                        with page.expect_download() as previous:
                            page.locator("#encoder-compare-export").press("Enter")
                        prior = json.loads(previous.value.path().read_bytes())
                        assert prior["schema"] == "cerbro-encoder-comparison-v1"
                        assert set(prior["runs"]) == {"main", "workbench"}
                        assert set(prior["cohorts"]) == {"source", "graz", "cho"}
                    page.locator("#eprob-clear").press("Enter")
                    expect(page.locator("#eprob-first")).to_be_focused()
                    expect(check).to_be_disabled()
                    expect(page.locator("#eprob-results")).to_be_empty()
                    expect(page.locator("#eprob-export")).to_have_count(0)
                    for field in ("first", "second"):
                        expect(page.locator("#eprob-" + field)).to_have_value("")
                    expect(page.locator("#encoder-export")).to_be_enabled()
                    assert page.locator("#encoder-published").inner_text() == before
                    assert not errors, errors
                    page.close()
                    print(width, "generated local probability review verified", flush=True)
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    run()
