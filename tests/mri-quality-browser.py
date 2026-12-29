"""Exercise private MRI receipt review and study linking at two viewport widths."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")


def study_flow(page,origin):
    # Shape-only fixture. Numerical integration is tested separately on generated NIfTI volumes.
    from hashlib import sha256
    import json

    def encode(content):
        return json.dumps(content,sort_keys=True,separators=(",",":")).encode()

    def select(locator,content):
        locator.set_input_files({"name":"PRIVATE_ONLY.json","mimeType":"application/json",
                                 "buffer":encode(content)+b"\n"})

    token={"schema":"cerebro-mri-source-v1","commitment":sha256(b"local-test-only").hexdigest()}
    result=dict(schema="cerebro-mri-qc-v1",source=token["commitment"],verification=sha256(b"test-only").hexdigest(),
                counts=dict(inputFrames=56,sourceRejected=6,extraGuard=2,edge=2,unsupported=2,
                            retained=44,regions=3,adjacentPairs=43,columns=8,residualDf=36))
    result["sha256"]=sha256(encode(result)).hexdigest()
    url=origin+"app/#overview/plan"
    page.goto(url)
    page.locator('#sp-create a[href="#protocols/new"]').press("Enter")
    page.locator('#pf [name="title"]').fill("Local MRI check")
    page.locator('#pf [name="question"]').fill("How many frames pass all support rules?")
    page.locator("#pf button.primary").press("Enter")
    page.locator("#main [data-del]").first.wait_for()
    assert page.evaluate("async()=>{const {store}=await import('./js/store.mjs');return store.save();}")
    page.goto(url)
    page.locator("#sp-source").select_option("mri")
    page.locator("#sp-protocol").press("ArrowDown")
    select(page.locator("#sp-mri"),dict(token,key="PRIVATE_ANCHOR"))
    expect(page.locator("#sp-status")).to_contain_text("Source check failed")
    assert page.locator("#sp-freeze").is_disabled()
    select(page.locator("#sp-mri"),token)
    expect(page.locator("#sp-freeze")).to_be_enabled()
    expect(page.locator("#sp-source-summary")).to_contain_text(token["commitment"])
    page.locator("#sp-freeze").press("Enter")
    expect(page.locator("#sp-status")).to_have_text("Study plan saved locally.")
    assert not page.locator("#sp-reproduce").count()
    fits(page)
    page.locator('#sp-detail a[href="#research-labs/mri-review"]').press("Enter")
    inp=page.locator("#mq-file")
    select(inp,result)
    expect(page.locator("#mq-result")).to_contain_text("43 adjacent frame pairs")
    select(inp,dict(result,source="b"*64))
    expect(page.locator("#mq-status")).to_contain_text("Check failed")
    expect(page.locator("#mq-panel")).to_be_hidden()
    assert page.locator("#mq-save").is_disabled()
    select(inp,result)
    expect(page.locator("#mq-save")).to_be_enabled()
    page.locator("#mq-result summary").press("Enter")
    fits(page)
    page.locator("#mq-save").press("Enter")
    expect(page.locator("#mq-status")).to_contain_text("Quality run saved locally")
    page.goto(url)
    page.locator("#sp-run").press("ArrowDown")
    page.locator("#sp-attest").press("Space")
    page.locator("#sp-link").press("Enter")
    page.locator("#sp-note").wait_for()
    expect(page.locator("#sp-linked")).to_contain_text("mri-quality")
    page.reload()
    expect(page.locator("#sp-linked")).to_contain_text("Saved result SHA-256")
    assert page.evaluate("""async()=>{
      const {store}=await import('./js/store.mjs');
      const x=JSON.stringify(store.project);
      return !x.includes('PRIVATE_ONLY') && !x.includes('PRIVATE_ANCHOR') &&
        store.project.studyPlans.length===1 && store.project.runs.length===1;
    }""")
    fits(page)


with ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory=ROOT/"web")) as server:
    Thread(target=server.serve_forever,daemon=True).start()
    origin=f"http://127.0.0.1:{server.server_port}/"
    try:
        with sync_playwright() as tool:
            browser=tool.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                         args=["--no-sandbox","--disable-dev-shm-usage","--disable-gpu"])
            for width in (1440,390):
                page=browser.new_page(viewport={"width":width,"height":940},service_workers="block")
                page.set_default_timeout(120000)
                expect.set_options(timeout=120000)
                errors=[]
                page.on("pageerror",lambda exc:errors.append(str(exc)))
                page.route("**/*",lambda route:route.continue_() if route.request.url.startswith(origin) else route.abort())
                study_flow(page,origin)
                assert not errors,errors
                print(width,"verified",flush=True)
                page.close()
            browser.close()
    finally:
        server.shutdown()
