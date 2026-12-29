"""Recreate an installed aggregate, bind it to a study and check the export in a different profile."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright, expect

WEB = Path(__file__).resolve().parents[1] / "web"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fit(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")


def check(browser, origin, width):
    errors = []

    def profile():
        page = browser.new_page(viewport={"width": width, "height": 950}, service_workers="block")
        page.set_default_timeout(100000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin) else r.abort())
        return page

    main = profile()
    base = origin + "app/"
    main.goto(base + "#protocols/new")
    main.locator('#pf [name="title"]').fill("Replay a published comparison")
    main.locator('#pf [name="question"]').fill("How many swaps were recovered?")
    main.locator("#pf button.primary").press("Enter")
    main.locator("#main [data-del]").first.wait_for()
    main.goto(base + "#research-labs")
    main.locator('.page-head a[href="#research-labs/reproduce"]').press("Enter")
    main.locator("#pc-save").wait_for()
    methods = main.locator("#pc-method")
    assert methods.locator("option").count() >= 8
    viewed = 0
    for key in methods.locator("option").evaluate_all("items=>items.map(x=>x.value)"):
        methods.select_option(key)
        choices = main.locator("#pc-condition")
        for value in choices.locator("option").evaluate_all("items=>items.map(x=>x.value)"):
            choices.select_option(value)
            main.locator("#pc-save").wait_for()
            assert main.locator("#pc-results tbody tr").count() == 2
            main.locator("#pc-results summary").press("Enter")
            assert len(main.locator("#pc-results code").inner_text()) == 64
            fit(main)
            viewed += 1
    assert viewed >= 20
    main.goto(base + "#research-labs/reproduce/brainvision")
    main.get_by_text("This source has no supported calculation", exact=False).wait_for()
    assert main.locator("#pc-save").count() == 0
    main.goto(base + "#research-labs/reproduce/imagery")
    main.locator("#pc-save").wait_for()
    methods.select_option("routing")
    assert main.locator("#pc-condition option").count() == 2
    main.locator("#pc-condition").select_option("imagery")
    main.get_by_text("45.87156 percentage points").wait_for()
    main.locator("#pc-save").press("Enter")
    expect(main.locator("#pc-status")).to_contain_text("Calculation saved", timeout=90000)
    assert main.locator("#pc-save").is_disabled()
    main.locator('#pc-next a[href="#library/bundle"]').press("Enter")
    main.locator("#pb-protocol").select_option("0")
    main.locator("#pb-doi").fill("10.13026/C28G6P")
    main.locator('[name="pb-run"]').check()
    for key, value in dict(limitations="Aggregate evidence only.", failures="No failed calculations.",
                           edits="Initial review.", exclusions="Other conditions were excluded.",
                           instructions="Recompute the paired change.").items():
        main.locator("#pb-" + key).fill(value)
    main.locator("#pb-preview").press("Enter")
    main.locator("#pb-consent").check()
    with main.expect_download() as saved:
        main.locator("#pb-export").press("Enter")
    raw = saved.value.path().read_bytes()
    parsed = json.loads(raw)
    assert parsed["payload"]["runs"][0]["source"]["inventoryId"] == "imagery"
    assert len(parsed["payload"]["runs"]) == 1
    main.close()
    fresh = profile()
    fresh.goto(base + "#library/bundle")
    fresh.locator("#pb-expected").fill(parsed["sha256"])
    fresh.locator("#pb-file").set_input_files(dict(name="review.json", mimeType="application/json", buffer=raw))
    expect(fresh.locator("#pb-verify-status")).to_contain_text("selected calculations reproduced", timeout=90000)
    assert fresh.evaluate("async()=>(await import('./js/store.mjs')).store.project.runs.length") == 0
    fit(fresh)
    fresh.close()
    assert not errors, errors
    print(width, viewed, "conditions checked, independent profile replayed the saved run", flush=True)


with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=WEB)) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                         args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
            for width in (1440, 390):
                check(browser, f"http://127.0.0.1:{server.server_port}/", width)
            browser.close()
    finally:
        server.shutdown()
