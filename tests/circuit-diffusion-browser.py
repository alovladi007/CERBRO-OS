"""Check group walks, paired distances and independent failures of the two reports."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import os
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

WEB = Path(__file__).resolve().parents[1] / "web"
ROUTE = "app/#research-labs/circuit-diffusion"
PROTOCOL = "11e57790d7db917c3b0b80608a7c07319777afd9"
PAIRED_PROTOCOL = "71c2fa82178a7a2873b876f4a23be8463b3af06d"
PAIRED_LABELS = {
    "equalGroup": "Equal group weights", "equalPerson": "Equal person weights",
    "64Ch1_5T": "1.5 T · 64 channels", "64Ch3T": "3 T · 64 channels",
    "64Ch7T": "7 T · 64 channels", "256Ch3T": "3 T · 256 channels",
}
ATLASES = {
    "desikan": (68, "ed282f3c45ea8ccf43de8b9a5ad1ea9dcc6b7990788e45938dc95726755eee03"),
    "destrieux": (148, "9a06383b333e70f1328a38a96fa71d3c9d6b229b649e48cc8a08bd5f1a2f578c"),
}


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert page.locator("main").evaluate("el => el.scrollWidth <= el.clientWidth + 1")


def signed(value):
    if value == 0:
        return "0.00000000"
    if abs(value) < 1e-8:
        string = f"{value:+.2e}".replace("e-0", "e-")
    else:
        string = ("+" if value > 0 else "") + f"{value:.8f}"
    return string.replace("-", "−", 1)


def paired_display(page, report, time, scope):
    item = next(row for row in report["times"] if row["time"] == time)
    rows = [(key, report, item[key]) for key in ("equalGroup", "equalPerson")]
    rows += [(group["site"], group, group["means"]) for group in item["groups"]]
    actual = page.locator("#cp-results tbody tr").evaluate_all(
        "rows => rows.map(row => Array.from(row.cells, cell => cell.textContent.trim()))")
    assert len(actual) == len(rows) == 6
    for cells, (key, counts, means) in zip(actual, rows, strict=True):
        assert cells == [PAIRED_LABELS[key] + (" Selected" if scope == key else ""),
                         str(counts["people"]), f'{counts["orderedMismatches"]:,}',
                         *[f'{means[name]:.8f}' for name in ("paired", "mismatched", "template")],
                         signed(means["primary"]), signed(means["secondary"])], (time, key, cells)
    _, counts, means = next(row for row in rows if row[0] == scope)
    expect(page.locator("#cp-counts")).to_contain_text(
        f'{counts["people"]} people · {counts["orderedMismatches"]:,} ordered mismatches')
    expect(page.locator("#cp-results .metric strong")).to_have_text(
        [f'{means[name]:.8f}' for name in ("paired", "mismatched", "template")])
    for kind in ("primary", "secondary"):
        result = page.locator("#cp-" + kind)
        value = signed(means[kind])
        expect(page.locator("#cp-" + kind + "-value")).to_have_text(value)
        expect(page.locator("#cp-status")).to_contain_text(value)
        estimate = page.locator("#cp-" + kind + "-interval")
        if time == 1 and scope == "equalGroup":
            low, high = report["jackknife"][kind]["interval"]
            expect(estimate).to_contain_text(f"{signed(low)} to {signed(high)}")
            expected = "Inconclusive" if low <= 0 <= high else ("above zero" if low > 0 else "below zero")
            expect(result).to_contain_text(expected)
        else:
            expect(estimate).to_have_text("No interval for this selection.")
        expect(result.locator("[data-cp-interval]")).to_have_count(int(scope == "equalGroup"))
        expect(result.locator("[data-cp-time]")).to_have_count(5)
        expect(result.locator(f"[data-cp-time='{time}'] rect")).to_have_count(1)
    for selector in ("#cp-review", "#cp-results", "#cp-primary", "#cp-secondary"):
        width, content = page.locator(selector).evaluate("el => [el.clientWidth, el.scrollWidth]")
        assert content <= width + 1, (selector, width, content)
    fits(page)


def paired_plot(page, report, kind):
    # Calibrate each plot from its zero and final dot. A shared plot scale would
    # almost erase the primary effect next to the larger template difference.
    values = [entry["equalGroup"][kind] for entry in report["times"]]
    locations, bounds = page.locator(f"#cp-{kind} svg").evaluate("""svg => {
        const xs = Array.from(svg.querySelectorAll('circle'), c => c.cx.baseVal.value);
        const whisker = svg.querySelector('[data-cp-interval]').getBBox();
        return [xs, [whisker.x, whisker.x + whisker.width]];
    }""")
    scale = (locations[-1] - locations[0]) / values[-1]
    assert scale > 0 and abs(locations[2] - locations[0]) > 15
    for x, value in zip(locations, values, strict=True):
        assert abs((x - locations[0]) - scale * value) < .005
    for x, value in zip(bounds, report["jackknife"][kind]["interval"], strict=True):
        assert abs((x - locations[0]) - scale * value) < .005


def exercise_pairing(page):
    raw = (WEB.parent / "docs/CIRCUIT-PAIRING-RESULTS.json").read_bytes()
    report = json.loads(raw)
    assert report["protocol"] == PAIRED_PROTOCOL
    assert (report["people"], report["sessions"], report["orderedMismatches"]) == (72, 121, 1382)
    jump = page.locator("#cp-jump")
    expect(jump).to_be_enabled()
    jump.press("Enter")
    expect(page.locator("#cp-title")).to_be_focused()
    panel = page.locator("#cp-review")
    expect(panel).to_have_accessible_name("Is a person’s EEG closer to their fMRI than a peer’s EEG?")
    expect(panel).to_contain_text("includes returns to the start")
    expect(panel).to_contain_text("72 people contributed 121 simultaneous")
    low, high = report["jackknife"]["primary"]["interval"]
    assert low < 0 < high and report["jackknife"]["secondary"]["interval"][1] < 0
    expect(page.locator("#cp-overview")).to_contain_text("planned comparison was inconclusive")
    expect(page.locator("#cp-overview")).to_contain_text("peer fMRI template was closer")
    time, scope = page.locator("#cp-time"), page.locator("#cp-scope")
    expect(time).to_have_accessible_name("Paired model time")
    expect(scope).to_have_accessible_name("Weighting or acquisition group")
    expect(time).to_have_value("1")
    expect(scope).to_have_value("equalGroup")
    paired_display(page, report, 1, "equalGroup")
    paired_plot(page, report, "primary")
    paired_plot(page, report, "secondary")
    scope.focus()
    page.keyboard.press("Tab")
    region = panel.get_by_role("region", name="Distances and differences at time 1")
    expect(region).to_be_focused()
    if page.viewport_size["width"] == 360:
        assert region.evaluate("el => el.scrollWidth > el.clientWidth")
        region.press("ArrowRight")
        expect(region).not_to_have_js_property("scrollLeft", 0)
        assert region.evaluate("el => el.scrollLeft > 0")
    for key in list(PAIRED_LABELS)[1:]:
        scope.press("ArrowDown")
        expect(scope).to_be_focused()
        expect(scope).to_have_value(key)
        paired_display(page, report, 1, key)
    scope.press("Home")
    for index, t in enumerate((0, 0.25, 1, 4, 16)):
        time.press("ArrowDown" if index else "Home")
        expect(time).to_be_focused()
        expect(time).to_have_value(str(t))
        paired_display(page, report, t, "equalGroup")
    expect(page.locator("#diffusion-source")).to_have_value("0")
    expect(page.locator("#diffusion-time [aria-pressed=true]")).to_have_text("1")
    page.locator("#diffusion-time [data-time='0']").press("Enter")
    expect(time).to_have_value("16")
    page.locator("#cp-method summary").press("Enter")
    expect(panel).to_contain_text("72 leave-one-person-out calculations")
    expect(panel).to_contain_text(sha256(raw).hexdigest())
    expect(panel.locator(f"a[href*='{PAIRED_PROTOCOL}/docs/CIRCUIT-PAIRING-PLAN.md']")).to_have_count(1)
    fits(page)
    with page.expect_download() as saved:
        page.locator("#cp-export").press("Enter")
    assert saved.value.suggested_filename == "CIRCUIT-PAIRING-RESULTS.json"
    assert saved.value.path().read_bytes() == raw
    scope.press("End")
    page.locator("#cp-reset").press("Enter")
    expect(time).to_be_focused()
    expect(time).to_have_value("1")
    expect(scope).to_have_value("equalGroup")
    expect(page.locator("#diffusion-time [aria-pressed=true]")).to_have_text("0")


def check_record(page, name, source, time):
    with page.expect_download() as saved:
        page.locator("#diffusion-export").press("Enter")
    assert saved.value.suggested_filename == "circuit-diffusion.json"
    data = json.loads(saved.value.path().read_text(encoding="utf-8"))
    assert data["schema"] == "cerebro-circuit-diffusion-v1"
    assert data["protocol"] == PROTOCOL and PROTOCOL in data["plan"]
    assert data["data"]["doi"] == "10.5281/zenodo.3905103"
    assert data["data"]["license"] == "CC BY 4.0"
    assert "Wirsich" in data["data"]["attribution"]
    n, pin = ATLASES[name]
    atlas, row = data["atlas"], data["trace"]
    assert (atlas["name"], atlas["pin"], atlas["n"], atlas["indexBase"]) == (name, pin, n, 0)
    assert len(set(atlas["labels"])) == n
    inspected = int(page.locator("#diffusion-inspect").input_value())
    assert 0 <= inspected < n and inspected != source
    assert data["selection"] == dict(source=source, inspected=inspected, t=time)
    assert row["source"] == source and row["t"] == time
    assert data["model"]["times"] == [0, 0.25, 1, 4, 16]
    assert data["model"]["poissonTerms"] == [0, 96]
    assert data["model"]["finalRescaling"] is False
    expect(page.locator("#diffusion-parcels svg")).to_have_count(2)
    expect(page.locator("#diffusion-parcels [data-parcel]")).to_have_count(n - 1)
    expect(page.locator("#diffusion-parcels [data-start]")).to_have_attribute("data-start", str(source))
    expect(page.locator("#diffusion-parcels [data-marker][opacity='1']")).to_have_count(1)
    expect(page.locator(f"#diffusion-parcels [data-parcel='{inspected}'] [data-marker]")).to_have_attribute("opacity", "1")
    expect(page.locator("#diffusion-table tbody tr")).to_have_count(n)
    table = page.locator("#diffusion-table tbody tr").nth(source)
    expect(table).to_contain_text(atlas["labels"][source])
    expect(table).to_contain_text("Start")
    series = []
    for key in ("alpha", "fmri"):
        probabilities = row[key]
        assert len(probabilities) == n
        assert all(math.isfinite(v) and v >= 0 for v in probabilities)
        assert abs(math.fsum(probabilities) - 1) < 1e-10
        assert row[key+"Self"] == probabilities[source]
        ranked = sorted((i for i in range(n) if i != source and probabilities[i] > 0),
                        key=lambda i: (-probabilities[i], i))[:5]
        visible = page.locator(f"[data-ranking='{key}'] button").evaluate_all(
            "buttons => buttons.map(b => Number(b.dataset.destination))")
        assert visible == ranked
        if time == 0:
            assert not ranked and probabilities[source] == 1
        else:
            outside = [v for i, v in enumerate(probabilities) if i != source]
            mass = math.fsum(outside)
            series.append([v / mass for v in outside])
    if time == 0:
        assert row["tv"] is None
        expect(page.locator("#diffusion-metrics")).to_contain_text("Undefined")
        expect(page.locator("#diffusion-guide")).to_contain_text("All probability")
    else:
        distance = math.fsum(abs(a-b) for a, b in zip(*series)) / 2
        assert abs(distance - row["tv"]) < 1e-10
        expect(page.locator("#diffusion-metrics")).to_contain_text(f"{distance:.4f}")
    fits(page)


def exercise(page):
    atlas = page.locator("#diffusion-atlas")
    source = page.locator("#diffusion-source")
    inspect = page.locator("#diffusion-inspect")
    expect(atlas).to_have_accessible_name("Cortical atlas")
    expect(source).to_have_accessible_name("Starting parcel")
    expect(inspect).to_have_accessible_name("Inspect destination")
    expect(page.locator("#diffusion-view")).to_be_visible()
    expect(page.locator("#diffusion-time button")).to_have_count(5)
    expect(page.locator("#diffusion-time [aria-pressed=true]")).to_have_text("1")
    expect(page.locator("#diffusion-method")).to_contain_text("72 people")
    expect(page.locator("#diffusion-method a[href$='CIRCUIT-DIFFUSION-PLAN.md']")).to_have_count(1)
    expect(page.locator("#diffusion-source option")).to_have_count(68)
    check_record(page, "desikan", 0, 1)
    page.locator("#diffusion-parcels [data-parcel='3'] rect[fill=transparent]").click()
    expect(inspect).to_have_value("3")
    selected = page.locator("[data-ranking='fmri'] button").last
    selected.press("Enter")
    expect(selected).to_have_attribute("aria-pressed", "true")
    expect(inspect).to_have_value(selected.get_attribute("data-destination"))
    source.press("End")
    expect(source).to_have_value("67")
    page.locator("#diffusion-time [data-time='0']").press("Enter")
    check_record(page, "desikan", 67, 0)
    inspect.press("Home")
    page.locator("#diffusion-advance").press("Enter")
    expect(source).to_be_focused()
    expect(source).to_have_value("0")
    page.locator("#diffusion-time [data-time='0.25']").press("Enter")
    check_record(page, "desikan", 0, 0.25)

    atlas.press("End")
    expect(page.locator("#diffusion-source option")).to_have_count(148)
    expect(source).to_have_value("0")
    source.press("End")
    page.locator("#diffusion-time [data-time='4']").press("Enter")
    check_record(page, "destrieux", 147, 4)
    page.locator("#diffusion-time [data-time='16']").press("Enter")
    page.locator("#diffusion-summary").press("Enter")
    page.keyboard.press("Tab")
    region = page.get_by_role("region", name="Probabilities by parcel")
    expect(region).to_be_focused()
    expect(region.locator("tbody tr")).to_have_count(148)
    page.locator("#diffusion-math summary").press("Enter")
    expect(page.locator("#diffusion-math")).to_contain_text(ATLASES["destrieux"][1])
    check_record(page, "destrieux", 147, 16)
    page.locator("#diffusion-reset").press("Enter")
    expect(atlas).to_be_focused()
    expect(atlas).to_have_value("desikan")
    expect(page.locator("#diffusion-source option")).to_have_count(68)
    expect(source).to_have_value("0")
    expect(page.locator("#diffusion-time [aria-pressed=true]")).to_have_text("1")
    expect(page.locator("#diffusion-table")).to_be_hidden()
    fits(page)


def handle(route, origin, stale, errors):
    url = route.request.url
    if not url.startswith(origin) or route.request.method != "GET":
        errors.append("Unexpected request")
        route.abort()
    elif stale == "pairing" and urlsplit(url).path.endswith("/lib/circuit-pairing-evidence.mjs"):
        source = (WEB / "lib/circuit-pairing-evidence.mjs").read_text(encoding="utf-8")
        changed = source.replace('"cerbro-circuit-pairing-v1"', '"changed-circuit-pairing-v1"', 1)
        assert changed != source
        route.fulfill(status=200, content_type="text/javascript", body=changed)
    elif stale == "atlas" and urlsplit(url).path.endswith("/lib/connectome-evidence.mjs"):
        # Alter the second atlas only, in this disposable response.
        source = (WEB / "lib/connectome-evidence.mjs").read_text(encoding="utf-8")
        changed = source.replace('"lG_and_S_frontomargin"', '"lG_and_S_changed"', 1)
        assert source != changed
        route.fulfill(status=200, content_type="text/javascript", body=changed)
    else:
        route.continue_()


def run():
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=WEB)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        origin = f"http://127.0.0.1:{server.server_port}/"
        try:
            with sync_playwright() as api:
                browser = api.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                    args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--renderer-process-limit=1"])
                expect.set_options(timeout=120000)
                for width, stale in ((1440, None), (360, None), (360, "atlas"), (360, "pairing")):
                    page = browser.new_page(viewport={"width":width, "height":910}, service_workers="block")
                    page.set_default_timeout(120000)
                    errors = []
                    page.on("pageerror", lambda error: errors.append(str(error)))
                    page.route("**/*", lambda route: handle(route, origin, stale, errors))
                    page.goto(origin + ROUTE)
                    if stale == "pairing":
                        expect(page.locator("#cp-review")).to_contain_text("could not be verified")
                        expect(page.locator("#cp-time, #cp-export, #cp-jump")).to_have_count(0)
                        expect(page.locator("#diffusion-export")).to_be_enabled()
                        page.locator("#diffusion-source").press("End")
                        check_record(page, "desikan", 67, 1)
                    elif stale == "atlas":
                        expect(page.locator("#diffusion-export")).to_be_enabled()
                        page.locator("#diffusion-atlas").select_option("destrieux")
                        expect(page.locator("#diffusion-status")).to_contain_text("could not be verified")
                        expect(page.locator("#diffusion-view")).to_be_hidden()
                        expect(page.locator("#diffusion-export")).to_be_disabled()
                        expect(page.locator("#cp-export")).to_be_enabled()
                        page.locator("#diffusion-reset").press("Enter")
                        expect(page.locator("#diffusion-view")).to_be_visible()
                    else:
                        exercise(page)
                        exercise_pairing(page)
                    assert not errors, errors
                    page.close()
                    print(width, f"stale {stale} blocked" if stale else "group and paired controls verified", flush=True)
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    run()
