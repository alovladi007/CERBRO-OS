"""Exercise the actual EEG comparison shell with offline local assets and no listening server."""
from hashlib import sha256
import json
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT/"web"
RECEIPT = (ROOT/"docs/EEG-COHORT-AUDIT.json").read_bytes()
REPORT = json.loads(RECEIPT)


def open_panel(browser, width, prefix, altered=False):
    page = browser.new_page(viewport={"width": width, "height": 900}, service_workers="block",
                            color_scheme="dark" if width < 500 else "light", offline=True)
    page.set_default_timeout(45000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    origin = "https://cerebro.invalid/"+prefix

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
        if altered and rel == "lib/encoder-cohort-audit.mjs":
            original = path.read_text()
            modified = original.replace(sha256(RECEIPT).hexdigest(), "0"*64)
            assert original != modified
            return route.fulfill(content_type="text/javascript", body=modified)
        route.fulfill(path=path)

    page.route("**/*", serve)
    page.goto(origin+"app/#research-labs/study-inventory/rebuild")
    expect(page.locator("#er-title")).to_be_focused()
    expect(page.locator("#er-status")).to_contain_text("one of three")
    assert not page.evaluate("navigator.onLine")
    assert not errors, errors
    return page, errors


def check(browser, width, prefix):
    page, errors = open_panel(browser, width, prefix)
    selection = page.get_by_label("Cohort and runs")
    window = page.get_by_label("EEG window")
    result = page.locator("#er-bound-result")
    expect(result).to_contain_text("at least 58")
    selection.press("Home")
    selection.press("Tab")
    expect(window).to_be_focused()
    window.press("End")
    expect(result).to_contain_text("at least 129")
    for choice in ("source", "graz", "cho", "sourceRepeat", "sourceThreeRuns"):
        selection.select_option(choice)
        data = REPORT["historical"]["cohorts"].get(choice) or REPORT[choice]
        for key in ("pre", "post"):
            window.select_option(key)
            row = data[key]
            for label in ("left", "right", "all"):
                counts = row if label == "all" else row[label]
                n = row["left"]["trials"]+row["right"]["trials"] if label == "all" else counts["trials"]
                lo, hi = counts["disagreements"]
                expect(result).to_contain_text(f"{lo:,} to {hi:,} of {n:,}")
                bar = result.locator(f'[data-range="{label}"]')
                a, b = bar.evaluate("el => ['x1','x2'].map(k => parseFloat(el.getAttribute(k)))")
                assert abs(a/100-lo/n) < 1e-10 and abs(b/100-hi/n) < 1e-10
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    page.locator("#er-bounds summary").press("Enter")
    expect(page.locator("#er-bounds details")).to_contain_text("fewest trials")
    with page.expect_download() as download:
        page.locator("#er-save-audit").press("Enter")
    assert download.value.suggested_filename == "EEG-COHORT-AUDIT.json"
    assert download.value.path().read_bytes() == RECEIPT
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                     args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
        expect.set_options(timeout=45000)
        for width, prefix in ((1440, ""), (360, "CERBRO-OS/")):
            check(browser, width, prefix)
            print("Verified offline EEG audit", width, flush=True)
        damaged, errors = open_panel(browser, 360, "", altered=True)
        expect(damaged.locator("#er-bounds")).to_contain_text("could not be verified")
        expect(damaged.locator("#er-save-audit, #er-bound-result")).to_have_count(0)
        expect(damaged.locator("#er-save-score")).to_be_enabled()
        assert not errors, errors
        browser.close()
        print("Withheld a damaged cross-run comparison while retaining the verified source report.")
