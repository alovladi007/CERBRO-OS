"""Two local signing profiles and a separate verifier. No external traffic."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import re
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def run(browser, origin):
    a = browser.new_context(viewport={"width": 1360, "height": 920}, service_workers="block")
    b = browser.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
    errors = []
    network = []
    downloads = []

    def open_page(context, route="protocols/review/signoff"):
        page = context.new_page()
        page.set_default_timeout(90000)
        page.on("pageerror", lambda problem: errors.append(str(problem)))
        page.on("request", lambda req: network.append(req.method) if req.method != "GET" else None)
        page.on("download", lambda item: downloads.append(item.suggested_filename))
        page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin) else r.abort())
        page.goto(origin + "app/#" + route)
        return page

    def own(page):
        page.locator("#ps-key").press("Enter")
        expect(page.locator("#ps-own")).to_have_text(re.compile(r"^[0-9a-f]{64}$"), timeout=90000)
        return page.locator("#ps-own").inner_text()

    def fits(page):
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")

    def prompt(page, kind):
        go = page.locator("#ps-go")
        expect(go).to_be_enabled()
        go.press("Enter")
        # Only the open sign-off prompt can authorize this download.
        dialog = page.locator("#dialog[open]")
        expect(dialog).to_be_visible()
        expect(dialog.locator("[data-ok]")).to_have_text("Sign and save")
        text = "Save a signed request for this reviewer?" if kind == "request" else "Sign this decision?"
        expect(dialog).to_contain_text(text)
        expect(go).to_be_disabled()
        return dialog

    def sign(page, kind):
        dialog = prompt(page, kind)
        with page.expect_download() as result:
            dialog.locator("[data-ok]").press("Enter")
            expect(dialog).to_have_count(0)
            # The handler re-enables the button only after signing finishes.
            # Catch a canceled or failed request here instead of waiting for a download.
            expect(page.locator("#ps-go")).to_be_enabled()
            status = page.locator("#ps-status").inner_text()
            assert status.startswith(kind.title() + " prepared."), status
        assert result.value.suggested_filename == f"protocol-{kind}-v1.json"
        assert result.value.failure() is None
        return result.value.path().read_bytes()

    def select(page, data):
        page.locator("#ps-file").set_input_files({"name": "review.json",
                                                  "mimeType": "application/json",
                                                  "buffer": data})

    reader = open_page(b)
    reviewer = own(reader)
    reader.close()
    page = open_page(a, "protocols/new")
    page.locator('[name=title]').fill("Reading <img src=x>")
    page.locator('[name=question]').fill("Which phase of sleep?")
    page.locator("#protocol-reason").fill("Private change note")
    page.locator("#pf button.primary").press("Enter")
    page.locator("[data-signoff]").press("Enter")
    author = own(page)
    assert author != reviewer
    page.locator("#ps-doc").wait_for()
    fits(page)
    page.locator("#ps-reader").fill(reviewer)
    original_hash = page.locator("#ps-sha").inner_text()
    dialog = prompt(page, "request")
    dialog.locator("[data-cancel]").press("Enter")
    expect(dialog).to_have_count(0)
    expect(page.locator("#ps-go")).to_be_enabled()
    expect(page.locator("#ps-status")).to_be_empty()
    expect(page.locator("#ps-reader")).to_have_value(reviewer)
    expect(page.locator("#ps-sha")).to_have_text(original_hash)
    assert not downloads
    request = sign(page, "request")
    assert downloads == ["protocol-request-v1.json"]
    assert b'Private change note' not in request
    assert len(json.loads(request)["body"]["protocol"]["sections"]) == 9
    expect(page.locator("#ps-sha")).to_have_text(original_hash)
    page.close()

    reader = open_page(b)
    assert own(reader) == reviewer
    reader.locator("#ps-review").press("Enter")
    select(reader, request)
    expect(reader.locator("#ps-sha")).to_have_text(original_hash)
    assert reader.locator("#ps-doc img").count() == 0
    reader.locator("#ps-author").fill(author)
    reader.locator("#ps-verdict").select_option("revise")
    reader.locator("#ps-reason").fill("Set a time window. <b>Review again.</b>")
    fits(reader)
    response = sign(reader, "decision")
    reader.close()
    b.close()

    def verify(page, data, current=False):
        page.locator("#ps-verify").press("Enter")
        select(page, data)
        page.locator("#ps-author").fill(author)
        page.locator("#ps-reader").fill(reviewer)
        if current:
            page.locator("#ps-draft").select_option("0")
        page.locator("#ps-go").press("Enter")

    page = open_page(a)
    verify(page, response, True)
    expect(page.locator("#ps-result")).to_have_text("Request revisions")
    expect(page.locator("#ps-match")).to_contain_text("selected current draft")
    expect(page.locator("#ps-sha")).to_have_text(original_hash)
    assert page.locator("#ps-preview b").count() == 0
    page.get_by_role("link", name="All protocols").press("Enter")
    page.get_by_role("link", name="Continue editing").press("Enter")
    page.locator('[name=question]').fill("Updated time window?")
    page.locator("#pf button.primary").press("Enter")
    page.locator("[data-signoff]").press("Enter")
    verify(page, response, True)
    expect(page.locator("#ps-match")).to_contain_text("earlier version")
    fits(page)
    a.close()

    c = browser.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
    page = open_page(c)
    verify(page, response)
    expect(page.locator("#ps-match")).to_contain_text("No comparison")
    fits(page)
    changed = json.loads(response)
    changed["decision"]["body"]["verdict"] = "endorse"
    select(page, json.dumps(changed).encode())
    expect(page.locator("#ps-result")).to_have_count(0)
    page.locator("#ps-go").press("Enter")
    expect(page.locator("#ps-status")).to_contain_text("signature does not match")
    expect(page.locator("#ps-result")).to_have_count(0)
    assert downloads == ["protocol-request-v1.json", "protocol-decision-v1.json"]
    assert not errors and not network, (errors, network)
    c.close()
    print("Protocol request, decision, external verification and version comparison passed", flush=True)


if __name__ == "__main__":
    handler = partial(Quiet, directory=ROOT / "web")
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                expect.set_options(timeout=90000)
                browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"),
                                             args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
                run(browser, f"http://127.0.0.1:{server.server_port}/")
                browser.close()
        finally:
            server.shutdown()
