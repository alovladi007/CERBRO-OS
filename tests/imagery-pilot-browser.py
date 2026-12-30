"""Inspect pilot counts independently of the full motor study, with every request fulfilled locally."""
import json
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT/"web"
PUBLIC = (ROOT/"docs/IMAGERY-PILOT-RESULTS.json").read_bytes()
MATCHED = json.loads(PUBLIC)["matched"]


def open_view(browser, width, altered=False):
    phone = width <= 500
    origin = "https://cerebro.invalid/" + ("CERBRO-OS/" if phone else "")
    page = browser.new_page(viewport={"width": width, "height": 950}, service_workers="block", offline=True,
                            color_scheme="dark" if phone else "light")
    page.set_default_timeout(60000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))

    def serve(route):
        req = route.request
        if req.method != "GET" or not req.url.startswith(origin):
            errors.append("unexpected request")
            return route.abort()
        rel = urlsplit(req.url[len(origin):]).path
        path = (WEB/rel).resolve()
        if path.is_dir():
            path = path/"index.html"
        if not path.is_relative_to(WEB) or not path.is_file():
            errors.append("missing asset "+rel)
            return route.abort()
        if altered and rel == "lib/imagery-pilot.mjs":
            # Preserve both overall count differences. Only the byte check detects this substitution.
            data = path.read_text()
            changed = data.replace('"improved": 13', '"improved": 14').replace('"lost": 25', '"lost": 26')
            assert changed != data
            return route.fulfill(content_type="text/javascript", body=changed)
        route.fulfill(path=path)

    page.route("**/*", serve)
    page.goto(origin+"app/#research-labs/motor-imagery")
    expect(page.locator("#mi-detail table")).to_be_visible()
    page.locator("#mi-pilot-jump").press("Enter")
    expect(page.locator("#mi-pilot-title")).to_be_focused()
    assert not page.evaluate("navigator.onLine")
    assert not errors, errors
    return page, errors


def check(browser, width):
    page, errors = open_view(browser, width)
    panel = page.locator("#mi-pilot")
    expect(panel).to_contain_text("two held-out people")
    expect(panel).to_contain_text("82 of 90")
    measure = panel.get_by_label("Pilot measure")
    measure.press("Home")
    measure.press("ArrowDown")
    expect(measure).to_have_value("left")
    expect(panel.locator("#mi-pilot-figure")).to_contain_text("17.78%")
    for name, side in (("left", 0), ("right", 1), ("balanced", None)):
        measure.select_option(name)
        for model in ("postCue", "preCue", "cueHistory"):
            entry = MATCHED[model]
            expected = entry["balancedAccuracy"] if side is None else entry["recall"][side]
            bar = panel.locator(f'[data-pilot-bar="{model}"]')
            value = bar.evaluate('el => parseFloat(el.getAttribute("width"))')
            assert abs(value/100-expected) < 1e-12
            expect(panel.locator("#mi-pilot-figure")).to_contain_text(f"{100*expected:.2f}%")
    for key, delta, cells in (("preCue", "−3.33", [12, 15, 41, 22]), ("cueHistory", "−13.33", [13, 25, 40, 12])):
        panel.get_by_label("Compare after-cue EEG with").select_option(key)
        pairs = page.locator("#mi-pilot-pairs")
        expect(pairs).to_contain_text(delta+" percentage points")
        assert [int(v) for v in pairs.locator(".metric strong").all_text_contents()] == cells
    panel.locator("#mi-pilot-matrices summary").press("Enter")
    expect(panel.locator("tbody tr")).to_have_count(6)
    expect(panel.get_by_role("region", name="Pilot confusion counts by cue and model")).to_have_attribute("tabindex", "0")
    panel.locator("#mi-pilot-method summary").press("Enter")
    expect(panel).to_contain_text("4,320 features")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    with page.expect_download() as request:
        page.locator("#mi-pilot-save").press("Enter")
    assert request.value.suggested_filename == "IMAGERY-PILOT-RESULTS.json"
    assert request.value.path().read_bytes() == PUBLIC
    page.locator("#mi-pilot-back").press("Enter")
    expect(page.locator("#mi-model")).to_be_focused()
    with page.expect_download() as request:
        page.locator("#mi-export").press("Enter")
    larger = json.loads(request.value.path().read_bytes())
    assert larger["files"] == 327 and larger["test"] == 43 and larger["testTrials"] == 1918
    assert "matched" not in larger
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        expect.set_options(timeout=60000)
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                     args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
        for width in (1440, 360):
            check(browser, width)
            print("Verified offline motor imagery pilot", width, flush=True)
        damaged, errors = open_view(browser, 360, True)
        expect(damaged.locator("#mi-pilot-body")).to_contain_text("could not be verified")
        expect(damaged.locator("#mi-pilot-save, #mi-pilot-figure, #mi-pilot-control")).to_have_count(0)
        expect(damaged.locator("#mi-export")).to_be_enabled()
        expect(damaged.locator("#mi-detail table")).to_be_visible()
        assert not errors, errors
        browser.close()
        print("Withheld modified pilot counts while preserving the larger study.")
