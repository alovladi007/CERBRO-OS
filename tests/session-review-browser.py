"""Local-only repeatability review at phone and desktop sizes, using generated scan files."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from math import cos, sin
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HEADER = "person,session,site,scanner,file,sha256,recordingSha256,atlasSha256,processingSha256,censorSha256,trMs,physiology"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def digest(text):
    return sha256(text.encode()).hexdigest()


def study(n=5, changed=False):
    lines = [HEADER]
    files = []
    for i in range(n):
        for s in range(2):
            rows = ["roi_front,roi_back,roi_side,confound_physio_respiration,keep"]
            for j in range(74):
                a = cos((i+.9)*.11*j+s*.15)
                b = sin((i+2)*.07*j+s)
                c = sin(j*.61+s*.7)
                keep = int((j+s) % (6+i % 4) != 0)
                values = [a+b*.1, b+a*.2, c+(-.85 if s else .85)*a, cos(.31*j), keep]
                rows.append(",".join(map(str, values)))
            name, data = f"private_{i}_{s}.csv", "\n".join(rows)
            files.append({"name": name, "mimeType": "text/csv", "buffer": data.encode()})
            label = "changed" if changed and i == 1 and s == 1 else "atlas"
            lines.append(",".join([f"volunteer_{i}", f"visit_{s}", "sitea", "scannera", name, digest(data),
                                   digest("source"+name), digest(label), digest("prep"), digest("censor"),
                                   "2100", "columns"]))
    manifest = {"name": "manifest.csv", "mimeType": "text/csv", "buffer": ("\n".join(lines)+"\n").encode()}
    return manifest, files


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert page.locator("main").evaluate("el => el.scrollWidth <= el.clientWidth+1")


def check(page, origin):
    page.goto(origin+"app/#research-labs/session-review")
    page.locator("#session-manifest").wait_for()
    assert page.locator("main h1").inner_text() == "Repeat scans"
    manifest = page.locator("#session-manifest")
    files = page.locator("#session-files")
    run = page.locator("#session-run")
    save = page.locator("#session-export")
    clear = page.locator("#session-clear")
    assert save.is_disabled() and run.is_disabled()
    page.locator("#session-format summary").press("Enter")
    with page.expect_download() as template:
        page.locator("#session-template").press("Enter")
    assert template.value.path().read_text().strip() == HEADER
    fits(page)
    page.locator("#session-format summary").press("Enter")
    study_file, scans = study()
    manifest.set_input_files(study_file)
    assert run.is_disabled()
    files.set_input_files(scans[::-1])
    run.press("Enter")
    page.locator("#session-estimate").wait_for()
    assert save.is_enabled()
    assert "10 scans from 5 people" in page.locator("#session-status").inner_text()
    assert "larger than between-person" in page.locator("#session-estimate").inner_text()
    page.locator("#session-group").press("End")
    assert page.locator("#session-group:focus").count() == 1
    assert "5 within-person scan pairs" in page.locator("#session-comparison").inner_text()
    assert "40" in page.locator("#session-comparison").inner_text()
    page.locator("#session-coverage summary").press("Enter")
    page.keyboard.press("Tab")
    assert page.locator("#session-coverage [role='region']:focus").count() == 1
    fits(page)
    with page.expect_download() as download:
        save.press("Enter")
    text = download.value.path().read_text()
    obj = json.loads(text)
    assert obj["analyzedPeople"] == 5 and obj["analyzedScans"] == 10 and obj["eligibleGroups"] == 1
    assert obj["pooled"]["allRetained"]["contrast"] < 0
    for forbidden in ["private_", "sitea", "scannera", "volunteer_", "visit_", "respiration", "roi_front",
                      digest("atlas"), digest("prep"), digest("censor"), ".csv"]:
        assert forbidden not in text
    manifest.set_input_files(study(changed=True)[0])
    assert save.is_disabled() and not page.locator("#session-results").is_visible()
    run.press("Enter")
    expect(page.locator("#session-status")).to_contain_text("must agree")
    assert save.is_disabled()
    small, few = study(n=3)
    manifest.set_input_files(small)
    files.set_input_files(few)
    run.press("Enter")
    expect(page.locator("#session-status")).to_contain_text("Coverage only")
    assert page.locator("#session-group").count() == 0
    assert save.is_enabled()
    clear.press("Enter")
    assert run.is_disabled() and save.is_disabled() and not page.locator("#session-results").is_visible()
    assert manifest.input_value() == files.input_value() == ""
    manifest.set_input_files(study_file)
    files.set_input_files(scans)
    page.evaluate("""() => {
        document.querySelector('#session-run').click();
        document.querySelector('#session-clear').click();
    }""")
    assert run.is_disabled() and save.is_disabled()
    assert "Cleared" in page.locator("#session-status").inner_text()
    fits(page)


def run():
    handler = partial(Quiet, directory=ROOT / "web")
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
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
