"""Manual screening, delayed generated abstracts and same-ID restore across two widths."""
import csv
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import io
import json
import os
from pathlib import Path
from threading import Thread

from browser_wait import until
from playwright.sync_api import expect, sync_playwright


WEB = Path(__file__).resolve().parents[1] / "web"
SETUP = """async () => {
  const {store,newProject}=await import('./js/store.mjs');
  const paper=(key,title,abstract)=>({key,title,url:'https://example.org/'+key,
    ...(abstract ? {abstract}:{pmid:'1001'}),sources:['Generated']});
  const first=paper('a','First title'), second=paper('b','Second title','Second abstract');
  const other=newProject('Other project');
  other.papers=[paper('a','Other title','Other abstract'),paper('b','Staged title','Staged abstract')];
  other.screening.b={decision:'exclude',stage:'full-text',reason:'Full text unavailable',
    at:'2026-01-02T00:00:00.000Z',prior:{decision:'include',reason:null,at:'2026-01-01T00:00:00.000Z'}};
  if (!await store.update((p,state)=>{ p.name='Original project'; p.papers=[first,second]; state.projects.push(other); }))
    throw Error('Fixture needs persistent storage');
  return other.id;
}"""
# Stub the connector before the app installs its guard. No remote requests.
SOURCE = """() => {
  const raw=window.fetch.bind(window);
  let first=true;
  window.fetch=async (input,init) => {
    if(!String(input).startsWith('https://www.ebi.ac.uk/europepmc/webservices/rest/search?'))
      return raw(input,init);
    if(first) {
      first=false;
      await new Promise(resolve=>{window.finishFirst=resolve;});
    }
    return {ok:true,json:async()=>({resultList:{result:[{abstractText:'First abstract'}]}})};
  };
}"""


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def exercise(page, origin):
    errors = []

    def guard(route):
        if route.request.method == "GET" and route.request.url.startswith((origin, "blob:" + origin)):
            route.continue_()
        else:
            errors.append("nonlocal request")
            route.abort()

    page.route("**/*", guard)
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.add_init_script("(" + SOURCE + ")()")
    page.goto(origin + "app/#overview")
    page.locator("#overview-sleep").wait_for()
    other_id = page.evaluate(SETUP)
    page.goto(origin + "app/#screening")
    title = page.locator(".screen-card h2")
    undo = page.locator("#undo")
    expect(title).to_have_text("First title")
    until(page, "typeof window.finishFirst === 'function'", timeout=60000)
    page.keyboard.press("j")
    expect(title).to_have_text("Second title")
    page.evaluate("""async () => {
        window.finishFirst();
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    }""")
    expect(page.locator("#abs")).to_have_text("Second abstract")
    page.keyboard.press("k")
    expect(page.locator("#abs")).to_have_text("First abstract")
    page.keyboard.press("i")
    expect(title).to_have_text("Second title")
    page.keyboard.press("7")
    page.keyboard.press("e")
    expect(title).to_have_count(0)
    expect(undo).to_be_enabled()
    page.keyboard.press("u")
    expect(title).to_have_text("Second title")
    assert page.evaluate("""async () => {
      const {store}=await import('./js/store.mjs');
      return !store.project.papers[0].abstract && store.project.screening.a.decision==='include' &&
        !store.project.screening.b && await store.save();
    }""")
    if page.locator("#open-nav").is_visible():
        page.locator("#open-nav").click()
    page.locator("#project-select").select_option(other_id)
    expect(title).to_have_text("Other title")
    expect(undo).to_be_disabled()
    page.locator('[data-d="maybe"]').click()
    expect(undo).to_be_enabled()
    # Restore a same-ID, same-key workspace without reloading the document.
    assert page.evaluate("""async () => {
      const {store}=await import('./js/store.mjs');
      const {preflightWorkspaceBackup}=await import('./js/workspace-preflight.mjs');
      const {render}=await import('./js/main.mjs');
      if (!await store.save()) return false;
      const check=await preflightWorkspaceBackup(new Blob([store.exportJSON()]),store);
      if (!await check.apply()) return false;
      await render();
      return true;
    }""")
    expect(undo).to_be_disabled()
    page.locator("#filter").select_option("all")
    page.locator("#next").click()
    expect(title).to_have_text("Staged title")
    expect(page.locator("#screening-stage")).to_contain_text("Full text")
    expect(page.locator("[data-d]")).to_have_count(0)
    for key in ("i", "e", "m", "u"):
        page.keyboard.press(key)
    with page.expect_download() as event:
        page.locator("#export-decisions").click()
    rows = list(csv.DictReader(io.StringIO(event.value.path().read_text(encoding="utf-8"))))
    assert rows[0]["decision"] == "maybe"
    assert rows[1]["stage"] == "full-text" and rows[1]["decision"] == "exclude"
    assert rows[1]["priorDecision"] == "include" and rows[1]["reason"] == "Full text unavailable"
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    page.locator('[data-mode="prisma"]').click()
    with page.expect_download() as event:
        page.locator("#prisma-json").click()
    counts = json.loads(event.value.path().read_text(encoding="utf-8"))
    assert counts["stages"]["fullText"]["exclude"] == counts["stages"]["titleAbstract"]["include"] == 1
    assert counts["stages"]["titleAbstract"]["maybe"] == 1
    assert not errors, errors


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=WEB)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as tool:
                browser = tool.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                    args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
                expect.set_options(timeout=60000)
                for width in (1440, 390):
                    page = browser.new_page(viewport={"width": width, "height": 920}, service_workers="block")
                    page.set_default_timeout(60000)
                    exercise(page, f"http://127.0.0.1:{server.server_port}/")
                    page.close()
                    print(width, "verified", flush=True)
                browser.close()
        finally:
            server.shutdown()
