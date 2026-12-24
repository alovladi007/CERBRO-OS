"""Exercise the native movement study and aggregate comparison with external requests blocked."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import sys
from pathlib import Path
from threading import Thread

from browser_wait import until
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def check(browser, origin, width):
    page = browser.new_page(viewport={"width": width, "height": 960}, service_workers="block",
                            color_scheme="light" if width > 500 else "dark")
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(origin) else route.abort())
    if origin.startswith("file:"):
        page.goto(origin)
    else:
        page.goto(origin+"app/#research-labs")
        page.get_by_role("link", name="Compare motor tasks").click()
    page.locator("#ct-score svg").wait_for()
    for task in ("bilateral", "unilateral"):
        page.select_option("#ct-task", task)
        for mode in ("execution", "imagery"):
            page.select_option("#ct-mode", mode)
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
            assert page.locator("#ct-route").is_disabled()
            for effect in ("within", "interaction", "cross"):
                page.select_option("#ct-effect", effect)
                assert page.locator("#ct-transfer-result svg").count() == 1
                assert page.locator("#ct-transfer-test").input_value() == task+"-"+mode
                assert page.locator("#ct-transfer-result .table-wrap, #ct-transfer-result .transfer-plot").evaluate_all(
                    "items => items.every(item => item.scrollWidth <= item.clientWidth+1)")
                assert "1,000" in page.locator("#ct-transfer-result").inner_text()
                assert page.locator("#ct-transfer-result tbody tr").count() == (2 if effect == "interaction" else 4)
                assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
            assert page.locator("#ct-position-test").input_value() == task+"-"+mode
            grid = page.locator("#ct-position-grid")
            assert grid.locator("button").count() == 9
            for strategy in ("balanced", "change", "ordinary"):
                page.select_option("#ct-position-metric", strategy)
                summary = page.locator("#ct-position-summary")
                assert summary.locator("tbody tr").count() == (3 if strategy == "change" else 1)
                assert "1,000" in summary.inner_text()
                assert summary.locator(".table-wrap").evaluate("el=>el.scrollWidth<=el.clientWidth+1")
                grid.locator("button").first.press("End")
                assert grid.locator('[aria-pressed="true"]').get_attribute("data-index") == "8"
                grid.locator("button").last.press("ArrowUp")
                assert grid.locator('[aria-pressed="true"]').get_attribute("data-index") == "5"
                assert grid.evaluate("el=>el.scrollWidth<=el.clientWidth+1")
            if task == "bilateral" and mode == "imagery":
                assert "58.11%" in page.locator("#ct-position-summary").inner_text()
                grid.locator("button").last.click()
                assert "Omit run 13" in page.locator("#ct-position-detail").inner_text()
                assert "test run 14" in page.locator("#ct-position-detail").inner_text()
            assert page.locator("#ct-run option").count() == 4
            for index in ("1", "2", "3", "0"):
                page.select_option("#ct-run", index)
                assert page.locator("#ct-strata tbody tr").count() == 2
                assert "test trials" in page.locator("#ct-fit").inner_text()
            for key in ("order", "timing", "increment"):
                page.select_option("#ct-pair", key)
                for route in ("cross", "within"):
                    page.select_option("#ct-route", route)
                    assert page.locator("#ct-pairs tbody tr").count() == 2
            page.select_option("#ct-pair", "shift")
            if task == "bilateral" and mode == "imagery":
                assert "58.65%" in page.locator("#ct-transfer-result").inner_text()
                assert "439 draws" in page.locator("#ct-transfer-result").inner_text()
                page.locator("#ct-share").press("End")
                assert "-14.98 pp" in page.locator("#ct-mix").inner_text()
                assert "27.95%" in page.locator("#ct-mix").inner_text()
                page.locator("#ct-share").press("Home")
                assert "+5.81 pp" in page.locator("#ct-mix").inner_text()
            page.locator("#ct-rate").press("End")
            assert page.locator("#ct-value").inner_text() == "100%"
            page.click("#ct-observed")
            assert page.locator("#ct-value").inner_text() != "100%"
            page.click("#ct-equal")
            assert page.locator("#ct-value").inner_text() == "50%"
    assert "76.27%" in page.locator("#ct-history").inner_text()
    assert "50.00%" in page.locator("#ct-history").inner_text()
    assert "-0.63 pp" in page.locator("#ct-score").inner_text()
    assert "58.47%" in page.locator("#ct-fit").inner_text()
    for i, trials in enumerate(("1,918", "637", "640", "641")):
        page.select_option("#ct-run", str(i))
        assert trials+" test trials" in page.locator("#ct-fit").inner_text()
        for kind in ("first", "repeat", "switch"):
            page.select_option("#ct-stratum", kind)
            assert page.locator("#ct-strata tbody tr").count() == 2
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    assert "-5.26 pp" in page.locator("#ct-pca-result").inner_text()
    for key in ("pre", "spatialTiming", "pcaTiming", "post"):
        page.select_option("#ct-pca-pair", key)
        assert page.locator("#ct-pca-result tbody tr").count() == 2
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    with page.expect_download() as position:
        page.click("#ct-position-export")
    with page.expect_download() as transfer:
        page.click("#ct-transfer-export")
    with page.expect_download() as pca:
        page.click("#ct-pca-export")
    with page.expect_download() as comparison:
        page.click("#ct-fit-export")
    with page.expect_download() as download:
        page.click("#ct-export")
    path = download.value.path()
    data = json.loads(path.read_text())
    assert data["study"]["totals"]["files"] == 1526
    page.get_by_text("Methods and reproducibility", exact=True).click()
    page.set_input_files("#ct-file", position.value.path())
    page.get_by_text("Complete run study matches", exact=False).wait_for()
    runs = json.loads(position.value.path().read_text())
    assert runs["files"] == 1308
    for kind, report in (("Run study", runs["grid"]), ("Run refit bundle", runs["refits"]),
                         ("Fists/feet run refit", runs["refits"]["bilateral"])):
        page.set_input_files("#ct-file", dict(name="result.json", mimeType="application/json",
                                              buffer=json.dumps(report).encode()))
        page.get_by_text(kind+" matches", exact=False).wait_for()
    page.set_input_files("#ct-file", transfer.value.path())
    page.get_by_text("Paired refit report matches", exact=False).wait_for()
    page.set_input_files("#ct-file", pca.value.path())
    page.get_by_text("PCA study matches", exact=False).wait_for()
    page.set_input_files("#ct-file", comparison.value.path())
    page.get_by_text("Training comparison matches", exact=False).wait_for()
    page.set_input_files("#ct-file", path)
    page.get_by_text("Full study matches", exact=False).wait_for()
    for body, message in [(b'{"test":"<img>"}', "differs"), (b" "*131073, "Choose a valid")]:
        page.set_input_files("#ct-file", dict(name="report.json", mimeType="application/json", buffer=body))
        page.locator("#ct-status").get_by_text(message, exact=False).wait_for()
        assert page.locator("#ct-status img").count() == 0
    assert not errors, errors
    page.close()


def offline(browser, origin):
    context = browser.new_context(viewport={"width": 390, "height": 844})
    page = context.new_page()
    page.goto(origin+"app/#research-labs/cross-task")
    page.locator("#ct-run").wait_for()
    until(page, "!!navigator.serviceWorker.controller", timeout=60000)
    context.set_offline(True)
    page.reload(wait_until="domcontentloaded")
    page.select_option("#ct-run", "3")
    assert "59.93%" in page.locator("#ct-fit").inner_text()
    page.select_option("#ct-stratum", "repeat")
    assert page.locator("#ct-strata tbody tr").count() == 2
    page.select_option("#ct-pca-pair", "pcaTiming")
    assert "+1.88 pp" in page.locator("#ct-pca-result").inner_text()
    page.select_option("#ct-transfer-test", "bilateral-imagery")
    assert page.locator("#ct-task").input_value() == "bilateral"
    page.select_option("#ct-effect", "interaction")
    assert "+0.98 pp" in page.locator("#ct-transfer-result").inner_text()
    page.select_option("#ct-position-test", "unilateral-execution")
    assert page.locator("#ct-transfer-test").input_value() == "unilateral-execution"
    page.select_option("#ct-position-metric", "change")
    page.locator("#ct-position-grid button").last.click()
    assert "With refits" in page.locator("#ct-position-summary").inner_text()
    assert "Omit run 12" in page.locator("#ct-position-detail").inner_text()
    context.close()
    print("Passed offline reload")


web = Path(__file__).resolve().parents[1]/"web"
with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=web)) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}/"
    try:
        if len(sys.argv) > 1:
            for width in (390, 1440):
                with pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"), args=["--no-sandbox"]) as browser:
                    check(browser, Path(sys.argv[1]).resolve().as_uri(), width)
                    print(f"Passed standalone preview at {width} pixels")
        for width in (390, 1440, None):
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"), args=["--no-sandbox"])
            try:
                if width:
                    check(browser, origin, width)
                    print(f"Passed at {width} pixels")
                else:
                    offline(browser, origin)
            finally:
                browser.close()
    finally:
        server.shutdown()
