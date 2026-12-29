"""Local CAMRI evidence panel, keyboard control, exact downloads and missing-integrity handling."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ROUTE = "app/#research-labs/camri-validation"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def assert_width(page):
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")


def check_export(page, button, hashes, name):
    raw = (ROOT/"docs"/name).read_bytes()
    page.locator(hashes+" summary").press("Enter")
    expect(page.locator(hashes)).to_contain_text(sha256(raw).hexdigest())
    assert_width(page)
    with page.expect_download() as saved:
        page.locator(button).press("Enter")
    assert saved.value.suggested_filename == name
    assert saved.value.path().read_bytes() == raw


def review(page, origin):
    page.goto(origin+ROUTE)
    root = page.locator("#camri-review")
    expect(root).to_contain_text("66 files in each pass")
    expect(root).to_contain_text("32 compressed images and 34 metadata files")
    expect(root).to_contain_text("BIDS 1.0.1")
    expect(root).to_contain_text("schema 2.0.1")
    expect(root).to_contain_text("BIDS 1.11.2")
    expect(root).to_contain_text("Both human EEG candidates remain on hold.")
    expect(root).to_contain_text("23,343,133 bytes")
    selector = page.locator("#camri-inspect")
    expect(selector).to_have_accessible_name("Validation process")
    result = page.locator("#camri-finding")
    expect(result).to_have_attribute("role", "status")
    for key, value, text, elapsed in [
        ("Home", "first", "First pass", "4.662 s"),
        ("ArrowDown", "second", "Second pass", "2.427 s"),
        ("ArrowDown", "damaged", "Damaged header rejected as expected", "2.300 s")
    ]:
        selector.press(key)
        expect(selector).to_be_focused()
        expect(selector).to_have_value(value)
        expect(result).to_contain_text(text)
        expect(result).to_contain_text(elapsed)
        if value == "damaged":
            expect(result).to_contain_text("NIFTI_HEADER_UNREADABLE")
            expect(result).to_contain_text("16")
            expect(result).not_to_contain_text("644")
            expect(result).to_contain_text("no release images")
        else:
            expect(result).to_contain_text("0 errors")
            expect(result).to_contain_text("644 warning instances")
        assert_width(page)
    warnings = page.locator("#camri-warnings")
    expect(warnings).to_contain_text("2 warnings")
    table = warnings.get_by_role("region", name="Release warning categories")
    expect(table).to_have_attribute("tabindex", "0")
    expect(table.locator("tbody tr")).to_have_count(3)
    for i, count in enumerate(("640", "3", "1")):
        expect(table.locator("tbody td.num").nth(i)).to_have_text(count)
    tools = page.locator("#camri-tools")
    expect(tools).to_contain_text("opened no MRI files")
    expect(tools).to_contain_text("53")
    expect(tools).to_contain_text("Only this spelling was normalized.")
    check_export(page, "#camri-export", "#camri-release-hashes", "CAMRI-VALIDATION.json")
    check_export(page, "#camri-tool-export", "#camri-tool-hashes", "BIDS-TOOLCHAIN.json")


def local(route, origin, altered):
    url = route.request.url
    if not url.startswith(origin):
        route.abort()
    elif altered and urlsplit(url).path.endswith("/camri-validation-evidence.mjs"):
        # Local fixture simulates a stale aggregate. It never changes the file on disk.
        source = (ROOT/"web/lib/camri-validation-evidence.mjs").read_text()
        stale = source.replace('"decimalSpellingsNormalized": 1', '"decimalSpellingsNormalized": 0', 1)
        assert source != stale
        route.fulfill(status=200, content_type="text/javascript", body=stale)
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
            for width, altered in ((1440, False), (375, False), (375, True)):
                page = browser.new_page(viewport={"width":width, "height":920}, service_workers="block")
                page.set_default_timeout(120000)
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.route("**/*", lambda route: local(route, origin, altered))
                if altered:
                    page.goto(origin+ROUTE)
                    expect(page.locator("#main")).to_contain_text("The two CAMRI reports could not be verified.")
                    expect(page.locator("#camri-export, #camri-tool-export")).to_have_count(0)
                else:
                    review(page, origin)
                assert not errors, errors
                page.close()
                print(width, "stale report blocked" if altered else "verified", flush=True)
            browser.close()
    finally:
        server.shutdown()
