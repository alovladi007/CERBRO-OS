"""Verify local table replay in separate profiles, including a local history reload."""
import json
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import expect, sync_playwright

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass

source=b"""restricted_code,reaction_1,reaction_2
unique-alpha,1,5
unique-beta,3,3
unique-gamma,2,6
unique-delta,5,7
unique-epsilon,7,2
unique-zeta,8,9
unique-eta,4,4
unique-theta,9,18
unique-iota,1,2
unique-kappa,3,8
unique-lambda,5,10
unique-mu,8,5
"""

def attach(page,data,table=False):
    page.locator("#tr-file" if table else "#tr-verify").set_input_files(dict(
        name="local.csv" if table else "private.json",
        mimeType="text/csv" if table else "application/json",buffer=data))

def export(page,selector):
    with page.expect_download() as evt:
        page.locator(selector).click()
    raw=evt.value.path().read_bytes()
    assert all(word not in raw for word in (b'unique-',b'reaction_',b'restricted_',b'local.csv'))
    return raw

def check(browser,origin):
    errors=[]
    def profile(width):
        page=browser.new_page(viewport={"width":width,"height":910},service_workers="block")
        page.set_default_timeout(120000)
        page.route("**/*",lambda r:r.continue_() if r.request.url.startswith(origin) else r.abort())
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.on("request",lambda r:errors.append("unexpected submission") if r.post_data else None)
        page.goto(origin+"app/#lab/recipes")
        page.locator("#tr-file").wait_for()
        return page

    page=profile(1440)
    attach(page,source,True)
    expect(page.locator("#tr-size")).to_contain_text("12 records")
    assert page.locator("#tr-run").is_disabled()
    page.locator("#tr-freeze").click()
    recipe=export(page,"#tr-recipe")
    page.locator("#tr-run").click()
    expect(page.locator("#tr-metrics")).to_contain_text("1.91667")
    report=export(page,"#tr-export")
    assert json.loads(report)["recipe"]==json.loads(recipe)
    page.locator("#tr-save").click()
    expect(page.locator("#tr-status")).to_contain_text("Saved locally")
    stored=page.evaluate("async()=>(await import('./js/store.mjs')).store.project.runs[0]")
    assert stored["fullResultSha256"]==json.loads(report)["sha256"]
    assert "unique-" not in json.dumps(stored)
    page.locator("#tr-method").select_option("welch")
    assert page.locator("#tr-run").is_disabled() and page.locator("#tr-result").is_hidden()
    page.reload()
    attach(page,source,True)
    page.locator("#tr-previous").select_option("0")
    expect(page.locator("#tr-status")).to_contain_text("Verified.")
    assert export(page,"#tr-export")==report
    page.locator("#tr-clear").click()
    assert page.locator("#tr-design").is_hidden() and page.locator("#tr-result").is_hidden()
    assert "reaction_" not in page.locator("#tr-root").inner_html()
    page.close()
    reviewer=profile(390)
    attach(reviewer,source,True)
    reviewer.locator("#tr-verify").wait_for()
    attach(reviewer,recipe)
    expect(reviewer.locator("#tr-status")).to_contain_text("Source and recipe verified")
    assert export(reviewer,"#tr-export")==report
    attach(reviewer,report)
    expect(reviewer.locator("#tr-status")).to_contain_text("Verified.")
    assert reviewer.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    edited=json.loads(report)
    edited["result"]["counts"]["used"]=14
    attach(reviewer,json.dumps(edited,separators=(",",":")).encode())
    expect(reviewer.locator("#tr-status")).to_contain_text("does not reproduce")
    assert reviewer.locator("#tr-result").is_hidden()
    attach(reviewer,source.replace(b",1,5",b",2,5"),True)
    reviewer.locator("#tr-verify").wait_for()
    attach(reviewer,report)
    expect(reviewer.locator("#tr-status")).to_contain_text("Source bytes have changed")
    assert reviewer.evaluate("async()=>(await import('./js/store.mjs')).store.project.runs.length")==0
    assert not errors,errors
    print("Replayed table from history and a second profile. Edited input and result rejected.")

web=Path(__file__).resolve().parents[1]/"web"
with ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory=web)) as server:
    Thread(target=server.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as pw:
            expect.set_options(timeout=90000)
            browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                      args=["--no-sandbox","--disable-dev-shm-usage","--disable-gpu"])
            check(browser,f"http://127.0.0.1:{server.server_port}/")
            browser.close()
    finally:
        server.shutdown()
