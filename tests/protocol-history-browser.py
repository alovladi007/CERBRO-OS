"""Save, compare, preview, export and restore local protocol text at two widths."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
import hashlib
import json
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
    page.goto(origin+"app/#protocols/new")
    page.locator("#tpl").select_option("review")
    form=page.locator("#pf")
    form.locator('[name="title"]').fill("Sleep review <img src=x>")
    form.locator('[name="question"]').fill("What is the review workload?")
    form.locator('[name="selection"]').fill("First selection <script>abc</script>")
    page.locator("#protocol-reason").fill("Only for this project")
    form.locator("button.primary").press("Enter")
    page.locator("#main [data-history]").wait_for()
    page.get_by_role("link",name="Continue editing").press("Enter")
    form.locator('[name="question"]').fill("What changes at stage boundaries?")
    page.locator("#protocol-reason").fill("Revised endpoint")
    page.locator("#tpl").select_option("observational")
    expect(page.locator("#protocol-reason")).to_have_value("Revised endpoint")
    form.locator('[name="bias"]').fill("People stay together")
    form.locator("button.primary").press("Enter")
    page.locator("#main [data-history]").press("Enter")
    expect(page.locator("#ph-select option")).to_have_count(2)
    expect(page.locator("#ph-diff")).to_contain_text("First selection <script>abc</script>")
    expect(page.locator("#ph-diff")).to_contain_text("People stay together")
    expect(page.locator("#ph-overview")).to_contain_text("Only for this project")
    assert page.locator("#ph-diff script,#main img[src=x]").count()==0
    page.locator("#ph-text summary").press("Enter")
    fits(page)
    with page.expect_download() as download:
        page.locator("#ph-export").press("Enter")
    raw=download.value.path().read_text()
    data=json.loads(raw)
    assert set(data)=={"schema","protocol","protocolSha256"}
    assert data["protocol"]["version"]==1 and "Only for this project" not in raw
    encoded=json.dumps(data["protocol"],separators=(",",":"),ensure_ascii=False,sort_keys=True).encode()
    assert data["protocolSha256"]==hashlib.sha256(encoded).hexdigest()==page.locator("#ph-sha").inner_text()
    page.locator("#ph-restore").press("Enter")
    page.locator("[data-cancel]").press("Enter")
    expect(page.locator("#ph-select option")).to_have_count(2)
    page.locator("#ph-reason").fill("Restoring wording and template")
    page.locator("#ph-restore").press("Enter")
    page.locator("[data-ok]").press("Enter")
    expect(page.locator("#ph-select option")).to_have_count(3)
    page.reload()
    expect(page.locator("#ph-select option")).to_have_count(3)
    page.locator("#ph-select").select_option("2")
    expect(page.locator("#ph-overview")).to_contain_text("Restoring wording and template")
    assert not page.locator("#ph-restore").is_visible()
    page.locator("#ph-select").select_option("0")
    expect(page.locator("#ph-overview")).to_contain_text("0 changed sections")
    fits(page)
    page.get_by_role("link",name="Edit current draft").press("Enter")
    expect(page.locator("#tpl")).to_have_value("review")
    expect(form.locator('[name="selection"]')).to_have_value("First selection <script>abc</script>")
    assert await_state(page)
    page.get_by_role("link",name="All protocols").press("Enter")
    page.locator("[data-del]").wait_for()
    page.evaluate("""async()=>{const {store}=await import('./js/store.mjs');
        await store.update(p=>{
          p.protocols[0].linkedRuns=['remote-private-link','local-1'];
          p.runs=['One','Two'].map((tool,i)=>({id:'local-'+(i+1),tool,at:'2026-01-01T00:00:00.000Z',
            methodVersion:'1.0',inputSha256:(i?'a':'b').repeat(64)}))
        })}""")
    page.get_by_role("link",name="Continue editing").press("Enter")
    expect(form.locator('[value="remote-private-link"]')).to_be_checked()
    form.locator('[value="local-1"]').uncheck()
    form.locator('[value="local-2"]').check()
    page.locator("#protocol-reason").fill("Private attachment note")
    page.emulate_media(media="print")
    expect(page.locator("#protocol-reason")).to_be_hidden()
    expect(form.locator('[value="local-1"]')).to_be_hidden()
    expect(form.locator('[value="local-2"]')).to_be_visible()
    page.emulate_media(media="screen")
    with page.expect_download() as md:
        page.locator("#md").press("Enter")
    exported=md.value.path().read_text()
    assert "Two —" in exported and "One —" not in exported and "1 linked" in exported
    assert "remote-private-link" not in exported and "Private attachment note" not in exported
    form.locator("button.primary").press("Enter")
    page.locator("[data-del]").wait_for()
    assert page.evaluate("""async()=>{const {store}=await import('./js/store.mjs');
        return store.project.protocols[0].linkedRuns}""")==["remote-private-link","local-2"]
    page.locator("[data-del]").press("Enter")
    page.locator("[data-ok]").press("Enter")
    expect(page.locator("#main [data-history]")).to_have_count(0)
    page.reload()
    page.locator("#main h1").wait_for()
    assert page.evaluate("""async()=>{const {store}=await import('./js/store.mjs');
        return store.project.protocols.length===0 && store.project.protocolHistory.length===0}""")


def await_state(page):
    return page.evaluate("""async()=>{const {store}=await import('./js/store.mjs');
      const {projectForSync}=await import('./js/sync-project.mjs');
      const copy=projectForSync(store.project), text=JSON.stringify(copy);
      return copy.protocols[0].version===3 && !('protocolHistory' in copy)
        && !text.includes('Revised endpoint') && !text.includes('People stay together');
    }""")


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
