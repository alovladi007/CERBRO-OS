"""Keyboard, narrow layout, exports and local-only provenance for participant validation."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def source(missing=False):
    lines = ["owner,label,x,y,clone,shifted,session_id"]
    for i in range(36):
        for j in range(2+i % 3):
            key = 940000001+i
            owner = "" if missing and i == j == 0 else key
            lines.append(f"{owner},{i%2},{(i*17+j)%11},{(i+j)%5},{key:012d},{610000001+i*7},{i*10+j}")
    return dict(name="private-940000001.csv", mimeType="text/csv", buffer="\n".join(lines).encode())


def export(page, control):
    with page.expect_download() as download:
        page.locator(control).click()
    text = download.value.path().read_text()
    assert all(x not in text for x in ("private-940", "940000001", "940000024", "610000001", "610000162"))
    return text if control == "#dl-tripod" else json.loads(text)


def check(browser, origin, width):
    errors = []
    page = browser.new_page(viewport={"width": width, "height": 910}, service_workers="block")
    page.set_default_timeout(90000)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda req: errors.append("Unexpected submission") if req.post_data else None)
    page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(origin) else route.abort())
    page.goto(origin+"app/#lab/ml")
    page.locator("#csv-file").set_input_files(source())
    key = page.locator("#participant")
    expect(key).to_have_value("")
    expect(page.locator("#participant-help")).to_contain_text("splits rows")
    key.focus()
    key.press("ArrowDown")
    expect(key).to_have_value("0")
    expect(key).to_be_focused()
    page.locator("#model").select_option("tree")
    page.locator("#x-all").click()
    assert page.locator("[data-x]").evaluate_all("els=>els.map(el=>el.dataset.x)") == ["2", "3"]
    page.locator("#folds").select_option("3")
    page.locator("#repeats").select_option("2")
    page.locator("#tune").check()
    page.locator("#imp").uncheck()
    page.locator("#go").press("Enter")
    result = page.locator("#participant-summary")
    expect(result).to_contain_text("36 participants · 108 rows")
    expect(result).to_contain_text("Row-weighted accuracy")
    expect(result).to_contain_text("Participant-weighted accuracy")
    expect(page.locator("#out")).not_to_contain_text("DeLong")
    expect(page.locator("#optim")).to_have_count(0)
    page.locator("#participant-audit summary").press("Enter")
    expect(page.locator("#participant-audit tbody tr")).to_have_count(6)
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    card = export(page, "#dl-card")
    assert card["data"]["participants"] == 36 and card["data"]["name"] is None
    assert card["predictors"] == ["x", "y"]
    model = export(page, "#dl-model")
    assert model["trainedOn"]["participants"] == 36
    assert [f["name"] for f in model["features"]] == ["x", "y"]
    run = export(page, "#dl-run")
    assert run["methodVersion"] == "ml-participant-report-v1"
    assert run["input"]["participant"] == "owner"
    assert run["result"]["grouping"] == card["validation"]["participants"]
    for fold in run["result"]["perFold"]:
        assert fold["people"] + fold["trainingPeople"] == 36
        assert len(fold["inner"]) == 3
        assert all(b["people"]+b["trainingPeople"] == fold["trainingPeople"] for b in fold["inner"])
    draft = export(page, "#dl-tripod")
    assert "36 participants analysed" in draft and "DeLong" not in draft
    saved = page.evaluate("async()=>(await import('./js/store.mjs')).store.project.runs[0]")
    assert saved["resultSha256"] == run["resultSha256"] and "940000001" not in json.dumps(saved)
    key.press("Home")
    expect(key).to_have_value("")
    expect(result).to_have_count(0)
    expect(page.locator("#participant-help")).to_contain_text("splits rows")
    page.locator("#csv-file").set_input_files(source(missing=True))
    # Wait for the new dataset to replace the old training form.
    expect(page.locator("#model")).to_have_value("logit_enet")
    key.select_option("0")
    page.locator("#go").press("Enter")
    expect(page.locator("#err")).to_contain_text("participant key is missing")
    assert page.evaluate("async()=>(await import('./js/store.mjs')).store.project.runs.length") == 1
    assert not errors, errors
    page.close()


web = Path(__file__).resolve().parents[1] / "web"
with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=web)) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            expect.set_options(timeout=90000)
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                         args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
            for viewport in (1440, 390):
                check(browser, f"http://127.0.0.1:{server.server_port}/", viewport)
            browser.close()
    finally:
        server.shutdown()
print("Participant validation, keyboard, local records and four exports verified at 1440 and 390.")
