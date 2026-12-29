"""Exercise a private two-measure workflow using generated local visits and disposable profiles."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from math import isclose
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
HEADER = "person,partition,visit,day,imaging,cognition"
ROUTE = "app/#research-labs/paired-followup"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def generated(n=35):
    lines = [HEADER]
    for i in range(40):
        x, z = (1 if i % 2 else -1), (1 if i % 4 >= 2 else -1)
        lines.extend([f"PRIVATE_D{i},development,0,0,{5+2*x},{8+z}",
                      f"PRIVATE_D{i},development,1,90,{6+2.5*x+.75*z},{9+z}"])
    for i in range(n):
        lines.extend([f"PRIVATE_E{i},evaluation,0,0,5,8", f"PRIVATE_E{i},evaluation,1,90,7,9"])
        if i >= 4:
            target = "9" if i >= 10 else ""
            lines.append(f"PRIVATE_E{i},evaluation,2,180,{target},10")
    return ("\n".join(lines)+"\n").encode()


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert page.locator("main").evaluate("el => el.scrollWidth <= el.clientWidth+1")


def review(page, origin):
    page.goto(origin+ROUTE)
    get = lambda name: page.locator("#followup-"+name)
    expect(page.locator("main h1")).to_have_text("Paired follow-up forecasts")
    expect(get("run")).to_be_disabled()
    expect(get("export")).to_be_disabled()
    page.locator("#followup-guide summary").press("Enter")
    expect(get("guide")).to_contain_text(HEADER)
    expect(get("windows").locator("tbody tr")).to_have_count(3)
    with page.expect_download() as template:
        get("template").press("Enter")
    assert template.value.path().read_text() == HEADER+"\n"
    fits(page)

    def file(data):
        get("file").set_input_files({"name":"PRIVATE_VISITS.csv", "mimeType":"text/csv", "buffer":data})

    file(generated())
    get("run").press("Enter")
    expect(get("status")).to_contain_text("lower and higher limit")
    expect(get("export")).to_be_disabled()
    for measure in ("imaging","cognition"):
        get(measure+"-min").fill("0")
        get(measure+"-max").fill("20")
    get("run").press("Enter")
    expect(get("status")).to_contain_text("Scored 2 of 2")
    expect(get("file")).to_have_value("")
    expect(get("run")).to_be_disabled()
    expect(get("export")).to_be_enabled()
    expect(get("coverage")).to_contain_text("25 eligible evaluation participants had both outcomes")
    expect(get("contrast")).to_contain_text("10 missing outcomes")
    assert isclose(float(get("delta").inner_text()), -.6)
    assert get("bounds").inner_text() == "-0.60000 to -0.25714"
    assert " to " in get("ci").inner_text()
    page.locator("#followup-all summary").press("Enter")
    page.keyboard.press("Tab")
    expect(get("rules").get_by_role("region")).to_be_focused()
    expect(get("rules").locator("tbody tr")).to_have_count(5)
    get("outcome").press("End")
    expect(get("outcome")).to_have_value("cognition")
    expect(get("contrast")).to_contain_text("4 missing outcomes")
    expect(get("contrast")).to_contain_text("full declared range")
    get("comparison").select_option("3")
    expect(get("contrast")).to_contain_text("Personal slope")
    fits(page)
    with page.expect_download() as saved:
        get("export").press("Enter")
    assert saved.value.suggested_filename == "cerebro-paired-followup.json"
    raw = saved.value.path().read_text()
    assert "PRIVATE" not in raw and ".csv" not in raw and "PRIVATE" not in get("review").inner_text()
    aggregate = json.loads(raw)
    assert aggregate["schema"] == "cerebro-paired-followup-v1"
    assert aggregate["evaluation"]["eligible"] == 35
    imaging = aggregate["outcomes"]["imaging"]
    assert (imaging["absentVisit"], imaging["blankMeasurement"]) == (4, 6)
    assert isclose(imaging["contrasts"][0]["delta"], -.6)
    assert aggregate["outcomes"]["cognition"]["bounds"] == "conservative-range"

    get("imaging-max").fill("19")
    expect(get("export")).to_be_disabled()
    expect(get("results")).to_be_hidden()
    file(generated()+b"PRIVATE_D0,evaluation,2,180,1,2\n")
    get("run").press("Enter")
    expect(get("status")).to_contain_text("one code")
    expect(get("status")).not_to_contain_text("PRIVATE")
    expect(get("export")).to_be_disabled()
    file(generated(20))
    get("run").press("Enter")
    expect(get("status")).to_contain_text("Coverage only")
    expect(get("outcome")).to_have_count(0)
    expect(get("export")).to_be_enabled()
    fits(page)
    file(generated())
    page.evaluate('''() => {
      document.querySelector("#followup-run").click()
      document.querySelector("#followup-clear").click()
    }''')
    expect(get("status")).to_contain_text("Cleared")
    expect(get("results")).to_be_hidden()
    expect(get("export")).to_be_disabled()
    expect(get("imaging-max")).to_have_value("")
    expect(get("file")).to_have_value("")
    fits(page)


with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=ROOT/"web")) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}/"
    try:
        with sync_playwright() as tool:
            browser = tool.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                           args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
            expect.set_options(timeout=120000)
            for width in (1440,375):
                page = browser.new_page(viewport={"width":width,"height":920}, service_workers="block")
                page.set_default_timeout(120000)
                errors, writes = [], []
                page.on("pageerror", lambda error: errors.append(str(error)))

                def local(route):
                    request = route.request
                    if request.method != "GET" or "PRIVATE" in request.url:
                        writes.append(True)
                        route.abort()
                    elif not request.url.startswith(origin):
                        route.abort()
                    else:
                        route.continue_()

                page.route("**/*", local)
                review(page, origin)
                assert not writes and not errors
                page.close()
                print(width, "paired forecast review passed", flush=True)
            browser.close()
    finally:
        server.shutdown()
