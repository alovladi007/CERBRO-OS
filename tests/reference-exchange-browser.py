"""Exercise explicit CSL-JSON import and citation-only export using generated bibliography entries."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

WEB = Path(__file__).resolve().parents[1] / "web"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def attach(page, payload):
    page.locator("#ref-file").set_input_files(dict(
        name="private-filename.json", mimeType="application/json", buffer=payload))


def current(page):
    return page.evaluate("async()=>(await import('./js/store.mjs')).store.project")


def layout(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")


def exercise(page, origin):
    page.goto(origin + "app/#library/exchange")
    expect(page.locator("#ref-exchange")).to_be_visible()
    expect(page.locator("#ref-file")).to_have_accessible_name("CSL-JSON file")
    expect(page.locator("#ref-export")).to_be_disabled()
    baseline = current(page)
    attach(page, b'[{"title":"A","title":"B"}]')
    expect(page.locator("#ref-error")).to_contain_text("unique keys")
    expect(page.locator("#ref-preview")).to_be_hidden()
    rows = [dict(id=f"private-source-{i}", title=f"Generated study on neuron cultures number {i}",
                 type="article-journal", DOI=f"10.5555/generation.{i}",
                 issued={"date-parts": [[2024, 2, 29]]}, author=[dict(family="Ng", given="E.")],
                 note="private-note") for i in range(1, 22)]
    rows.extend([rows[0], dict(type="motion_picture"), dict(rows[0], title="<img onerror=bad()>")])
    payload = json.dumps(rows, indent=2).encode()
    sha = sha256(payload).hexdigest()
    attach(page, payload)
    expect(page.locator("#ref-status")).to_contain_text("24 records checked")
    expect(page.locator("#ref-origin")).to_contain_text(sha)
    expect(page.locator("#ref-list li")).to_have_count(20)
    expect(page.locator("#ref-import")).to_be_disabled()
    page.locator("#ref-all").press("Enter")
    expect(page.locator("#ref-selected")).to_contain_text("21 of 21")
    page.locator("#ref-next").press("Enter")
    expect(page.locator("#ref-list li")).to_have_count(4)
    expect(page.locator("#ref-list input")).to_be_checked()
    expect(page.locator("#ref-list img")).to_have_count(0)
    page.locator("#ref-none").press("Enter")
    page.locator("#ref-filter").select_option("invalid")
    expect(page.locator("#ref-list li")).to_have_count(1)
    expect(page.locator("#ref-list input")).to_have_count(0)
    page.locator("#ref-clear").press("Enter")
    expect(page.locator("#ref-file")).to_be_focused()
    assert current(page) == baseline

    attach(page, payload)
    first = page.locator('#ref-list input[data-ref="1"]')
    expect(first).to_have_accessible_name("Reference 1 · " + rows[0]["title"])
    first.press("Space")
    page.locator("#ref-filter").select_option("duplicate")
    expect(page.locator("#ref-list")).to_contain_text("Repeated in file")
    expect(page.locator("#ref-selected")).to_contain_text("1 of 21")
    assert current(page) == baseline
    layout(page)
    page.locator("#ref-import").press("Enter")
    expect(page.locator("#ref-status")).to_contain_text("1 citation added")
    expect(page.locator("#ref-preview")).to_be_hidden()
    saved = current(page)
    assert len(saved["papers"]) == 1 and saved["papers"][0]["title"] == rows[0]["title"]
    assert saved["referenceImports"][0]["fileSha256"] == sha
    assert "private-" not in json.dumps(saved)
    page.reload()
    page.locator("#ref-receipts summary").press("Enter")
    expect(page.locator("#ref-receipts code")).to_contain_text(sha)
    expect(page.locator("#ref-export-description")).to_contain_text("1 of 1 records available")
    layout(page)
    with page.expect_download() as event:
        page.locator("#ref-export").press("Enter")
    assert event.value.suggested_filename == "Cerebro-References.json"
    exported = event.value.path().read_bytes()
    citation = {key: value for key, value in rows[0].items() if key not in ("note", "id")}
    assert json.loads(exported) == [dict(citation, id="ref-1", URL="https://doi.org/" + citation["DOI"])]
    attach(page, exported)
    expect(page.locator("#ref-list")).to_contain_text("Already saved")
    expect(page.locator("#ref-import")).to_be_disabled()
    assert current(page) == saved
    page.get_by_role("link", name="Back to library").press("Enter")
    expect(page.locator("#lib-list")).to_contain_text(rows[0]["title"])


with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=WEB)) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}/"
    try:
        with sync_playwright() as tool:
            browser = tool.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                           args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
            expect.set_options(timeout=90000)
            for width in (1440, 390):
                page = browser.new_page(viewport={"width": width, "height": 920}, service_workers="block")
                page.set_default_timeout(90000)
                errors = []
                page.on("pageerror", lambda err: errors.append(str(err)))
                page.on("request", lambda req: errors.append("Unexpected request") if
                        req.post_data or not req.url.startswith((origin, "data:", "blob:")) else None)
                page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(origin)
                           else route.abort())
                exercise(page, origin)
                assert not errors, errors
                page.close()
                print(width, "verified", flush=True)
            browser.close()
    finally:
        server.shutdown()
