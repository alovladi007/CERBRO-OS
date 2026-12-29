"""Model storage and active inference are independent. Runs without downloading weights."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import hashlib
import json
import os

from browser_wait import until
from playwright.sync_api import expect, sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass


def full(page, context):
    page.locator('[data-load="biomedical-ner-all"]').press('Enter')
    page.locator("#ner-go").wait_for()
    page.locator('[data-installation="verified"]').wait_for()
    page.locator('#ner-go').click()
    page.locator('#ner-json').wait_for()
    entities = page.evaluate("async()=>(await import('./js/store.mjs')).store.project.runs[0].result.entities")
    assert entities>0
    with page.expect_download() as d:
        page.locator("[data-inventory]").click()
    record=json.loads(d.value.path().read_bytes())
    assert record["loaded"] and record["cache"]=="verified"
    assert all(f["status"]=="cached" for f in record["files"])
    assert not {"input","entities","text"}.intersection(record)
    context.set_offline(True)
    page.reload(wait_until="domcontentloaded")
    page.locator('[data-installation="verified"]').wait_for()
    assert page.locator("#ner-go").count()==0
    page.locator('[data-load="biomedical-ner-all"]').press("Enter")
    page.locator("#ner-go").click()
    page.locator("#ner-json").wait_for()
    assert entities==page.evaluate("async()=>(await import('./js/store.mjs')).store.project.runs[0].result.entities")
    print("Loaded the pinned model, compared entity counts after offline restart and checked the inventory",flush=True)


def review(browser,origin,web):
    context=browser.new_context(viewport={"width":1440,"height":910})
    page=context.new_page()
    errors=[]
    page.set_default_timeout(180000)
    page.on("pageerror",lambda e:errors.append(str(e)))
    context.route("https://**/*", lambda r:r.abort())
    page.goto(origin+"app/#models")
    until(page,"navigator.serviceWorker.controller !== null",timeout=240000)
    page.reload(wait_until="domcontentloaded")
    page.locator('[data-installation="empty"]').wait_for()
    page.locator("#clear-cache").click()
    expect(page.locator("#model-message")).to_contain_text("cleared")
    page.locator('[data-installation="empty"]').wait_for()
    model=json.loads((web/"models/registry.json").read_text())["models"][0]
    weights=next(f for f in model["files"] if f["name"]=="model.onnx")
    path=web/"models"/model["id"]/weights["name"]
    if path.exists():
        assert hashlib.sha256(path.read_bytes()).hexdigest()==weights["sha256"]
        full(page,context)
        context.set_offline(False)
    else:
        assert not os.environ.get("CEREBRO_REQUIRE_NER"),"Run the pinned model fetch first"
        page.locator('[data-load="biomedical-ner-all"]').press("Enter")
        page.locator("label[for=pick-biomedical-ner-all]").wait_for()
        print("Catalog-only installation verified. Full inference requires the pinned weights.",flush=True)
    page.set_viewport_size({"width":390,"height":844})
    await_corruption="""async(sha)=>{
      const c=await caches.open('cerebro-models-v1');
      await c.put('/__model-cache/'+sha,new Response(new Uint8Array([3,4,5])));
    }"""
    page.evaluate(await_corruption,weights["sha256"])
    page.reload(wait_until="domcontentloaded")
    page.locator('[data-installation="rejected"]').wait_for()
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    page.locator('[data-load="biomedical-ner-all"]').press("Enter")
    expect(page.locator("#model-message")).to_contain_text("verification")
    page.locator('[data-installation="rejected"]').wait_for()
    assert page.locator("#ner-go").count()==0
    page.locator("#clear-cache").press("Enter")
    expect(page.locator("#model-message")).to_contain_text("cleared")
    page.locator('[data-installation="empty"]').wait_for()
    assert not errors,errors
    context.close()
    print("Rejected corrupt local weights, cleared model files and retained the app shell",flush=True)


web=Path(__file__).resolve().parents[1]/"web"
with ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory=web)) as server:
    Thread(target=server.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as pw:
            expect.set_options(timeout=180000)
            browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                      args=["--no-sandbox","--disable-dev-shm-usage","--disable-gpu"])
            review(browser,f"http://127.0.0.1:{server.server_port}/",web)
            browser.close()
    finally:
        server.shutdown()
