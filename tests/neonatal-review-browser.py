"""Exercise the public review budget at two widths, including a modified aggregate."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
BYTES=(ROOT/"docs/NEONATAL-REVIEW-RESULTS.json").read_bytes()
REPORT=json.loads(BYTES)
EVIDENCE="/lib/neonatal-review-evidence.mjs"
URL="app/#research-labs/neonatal-agreement"
REPRODUCE="#research-labs/reproduce/neonatal/readerBudget/"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*_):
        pass


def local(route, origin, tamper):
    url=route.request.url
    if not url.startswith(origin):
        route.abort()
    elif tamper and url.split("?")[0].endswith(EVIDENCE):
        text=(ROOT/"web"/EVIDENCE[1:]).read_text()
        changed=text.replace('"dissent": 34583','"dissent": 34582')
        assert changed!=text
        route.fulfill(status=200,content_type="text/javascript",body=changed)
    else:
        route.continue_()


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    for selector in ("#nr-review","#nr-comparison","#nr-budget","#nr-method","#nr-reproduce"):
        assert page.locator(selector).evaluate("x=>x.getBoundingClientRect().right<=innerWidth+1")


def check(page):
    jump=page.locator("#nr-jump")
    expect(jump).to_be_visible()
    expect(jump).to_be_enabled()
    jump.press("Enter")
    expect(page.locator("#nr-title")).to_be_focused()
    body=page.locator("#nr-review")
    expect(body).to_have_accessible_name("When two readers agree, where would a third differ?")
    method=page.locator("#nr-method")
    budget=page.locator("#nr-budget")
    reproduce=body.locator("#nr-reproduce")
    expect(reproduce).to_have_attribute("href",REPRODUCE+"matched10")
    expect(method).to_have_value("matched")
    expect(budget).to_have_value("10")
    expect(page.locator("#nr-gain")).to_have_text("+4.24 pp")
    expect(page.locator("#nr-missed")).to_contain_text("71.72%")
    expect(page.locator("#nr-coverage-note")).to_contain_text("8.58%")
    for row in REPORT["budgets"]:
        budget.select_option(str(row["percent"]))
        for key,delta in (("matched","gainOverMatched"),("reverse","gainOverReverse"),("uniform","gainOverUniform")):
            method.select_option(key)
            panel=page.locator("#nr-comparison")
            expect(reproduce).to_have_attribute("href",REPRODUCE+key+str(row["percent"]))
            expected=row["recording"][delta]
            expect(page.locator("#nr-gain")).to_have_text(f"{expected['mean']*100:+.2f} pp")
            for k in (key,"proximity"):
                expect(panel).to_contain_text(f"{row['pooledCoverage'][k]*100:.2f}%")
                expect(panel).to_contain_text(f"{row['recording'][k]['mean']*100:.2f}%")
            for edge in expected["interval"]:
                expect(panel).to_contain_text(f"{edge*100:+.2f} pp")
            fits(page)
    body.locator("summary").press("Enter")
    expect(page.locator("#nr-labels")).to_contain_text("1,010,179")
    expect(page.locator("#nr-labels")).to_contain_text("129,130")
    expect(body).to_contain_text("237 reader pairs")
    fits(page)
    with page.expect_download() as download:
        page.locator("#nr-export").press("Enter")
    assert download.value.path().read_bytes()==BYTES
    page.locator("#nr-reset").press("Enter")
    expect(budget).to_be_focused()
    expect(method).to_have_value("matched")
    expect(budget).to_have_value("10")
    expect(page.locator("#nr-gain")).to_have_text("+4.24 pp")
    page.locator("#na-pair").select_option("AC")
    expect(page.locator("#nr-gain")).to_have_text("+4.24 pp")
    expect(reproduce).to_have_attribute("href",REPRODUCE+"matched10")
    budget.select_option("20")
    method.select_option("reverse")
    reproduce.press("Enter")
    expect(page.locator("#pc-method")).to_have_value("readerBudget")
    expect(page.locator("#pc-condition")).to_have_value("reverse20")
    expect(page.locator("#pc-results")).to_contain_text("2.884179")
    expect(page.locator("#pc-save")).to_be_enabled()


with ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory=ROOT/"web")) as server:
    Thread(target=server.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                args=["--disable-gpu","--disable-dev-shm-usage","--no-sandbox"])
            origin=f"http://127.0.0.1:{server.server_port}/"
            for width,tamper in ((1440,False),(360,False),(390,True)):
                page=browser.new_page(viewport={"width":width,"height":940},service_workers="block")
                errors=[]
                page.on("pageerror",lambda e:errors.append(str(e)))
                page.set_default_timeout(100000)
                expect.set_options(timeout=90000)
                page.route("**/*",lambda route:local(route,origin,tamper))
                page.goto(origin+URL)
                if tamper:
                    expect(page.locator("#nr-panel")).to_contain_text("failed verification")
                    expect(page.locator("#nr-export")).to_have_count(0)
                    expect(page.locator("#nr-reproduce")).to_have_count(0)
                    expect(page.locator("#nr-jump")).to_have_count(0)
                    expect(page.get_by_role("button",name="Compare review budgets")).to_have_count(0)
                    expect(page.locator("#na-export")).to_be_enabled()
                    expect(page.locator("#na-interval-export")).to_be_enabled()
                else:
                    check(page)
                assert not errors,errors
                page.close()
                print(width,"tamper" if tamper else "review and download","verified",flush=True)
            browser.close()
    finally:
        server.shutdown()
