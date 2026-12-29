"""Generated compact backup, archive-only consent, and recovery from invalid stored rows."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright


WEB = Path(__file__).resolve().parents[1] / "web"
MARKER = "hidden-generated-workspace-text"


def page_for(browser, origin, width, errors):
    page = browser.new_page(viewport={"width": width, "height": 910},
                            service_workers="block", accept_downloads=True)
    page.set_default_timeout(60000)
    page.on("pageerror", lambda error: errors.append(str(error)))

    def guard(route):
        if route.request.method == "GET" and route.request.url.startswith((origin, "blob:" + origin)):
            route.continue_()
        else:
            errors.append("unexpected request")
            route.abort()

    page.route("**/*", guard)
    return page


def download(page, selector, prefix):
    with page.expect_download() as result:
        page.locator(selector).press("Enter")
    assert result.value.suggested_filename.startswith(prefix)
    return result.value.path().read_bytes()


def select_file(page, raw):
    page.locator("#restore").set_input_files({
        "name": "fixture.json", "mimeType": "application/json", "buffer": raw,
    })


def backup(page, origin):
    page.goto(origin + "app/#library")
    page.locator("#exp").wait_for()
    assert page.evaluate("""async note => {
      const {store, newProject}=await import('./js/store.mjs');
      return store.update((p,s)=>{
        p.runs=[{tool:'older',at:'2021-01-01'}];
        const other=newProject('Inactive project');
        other.notes=note+' Δ🔎';
        s.projects.push(other);
      });
    }""", MARKER)
    page.reload()
    legacy = download(page, "[data-dl]", "cerebro-legacy-run-1")
    assert json.loads(legacy) == {"tool": "older", "at": "2021-01-01"}
    good = download(page, "#exp", "cerebro-workspace-")
    assert b"\n" not in good and MARKER.encode() in good and len(json.loads(good)["projects"]) == 2
    assert page.evaluate("""async () => {
      const {store}=await import('./js/store.mjs');
      const {classifyWorkspaceExport}=await import('./js/workspace-preflight.mjs');
      const file=new Blob([store.exportJSON()]);
      return await classifyWorkspaceExport(file,file.size)==='backup' &&
        await classifyWorkspaceExport(file,file.size-1)==='oversize';
    }""")
    bad = json.loads(good)
    bad["projects"][1]["runs"].append(None)
    damaged = json.dumps(bad, ensure_ascii=False, indent=2).encode()
    select_file(page, damaged)
    expect(page.locator("#restore-status")).to_contain_text("analysis records in backup project 2")
    expect(page.locator("#dialog")).to_be_hidden()
    assert MARKER not in page.locator("body").inner_text()

    # In-memory corruption must leave the library usable and require consent.
    await_download = []
    page.on("download", lambda _: await_download.append("download"))
    page.evaluate("""async () => {
      const {store}=await import('./js/store.mjs');
      store.project.runs.push(null);
      const {render}=await import('./js/main.mjs');
      await render();
    }""")
    expect(page.locator("#main")).to_contain_text("needs recovery")
    page.locator("#exp").press("Enter")
    expect(page.locator("#dialog")).to_contain_text("Save archive only")
    assert MARKER not in page.locator("#dialog").inner_text()
    page.locator("#dialog [data-cancel]").press("Enter")
    expect(page.locator("#dialog")).to_be_hidden()
    assert not await_download
    page.locator("#exp").press("Enter")
    archived = download(page, "#dialog [data-ok]", "cerebro-archive-only-")
    assert json.loads(archived)["projects"][0]["runs"] == [json.loads(legacy), None]
    assert len(json.loads(archived)["projects"]) == 2 and MARKER.encode() in archived
    return good, damaged


def recover(page, origin, good, damaged):
    page.goto(origin + "robots.txt")
    page.evaluate("text=>localStorage.setItem('cerebro-workspace-v2',text)", damaged.decode())
    page.goto(origin + "app/#library")
    banner = page.locator("#workspace-recovery")
    expect(banner).to_contain_text("Original storage is protected")
    assert MARKER not in page.locator("body").inner_text()
    original = download(page, "#archive-original", "cerebro-archive-original")
    assert original == damaged
    tab = download(page, "#archive-tab", "cerebro-archive-tab")
    assert MARKER.encode() not in tab
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert page.evaluate("localStorage.getItem('cerebro-workspace-v2')").encode() == damaged

    select_file(page, good)
    page.locator("#dialog [data-ok]").press("Enter")
    expect(banner).to_have_count(0)
    page.locator("#overview-sleep").wait_for()
    page.reload()
    page.locator("#overview-sleep").wait_for()
    expect(banner).to_have_count(0)
    assert page.evaluate("""async raw=>{
      const {store}=await import('./js/store.mjs');
      const keys=Object.keys(localStorage).filter(k=>k.startsWith('cerebro-recovery-'));
      return keys.length===1 && localStorage.getItem(keys[0])===raw &&
        store.state.projects.length===2 && store.project.runs[0].tool==='older';
    }""", damaged.decode())


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=WEB)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        origin = f"http://127.0.0.1:{server.server_port}/"
        try:
            with sync_playwright() as tool:
                browser = tool.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                    args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
                expect.set_options(timeout=60000)
                for width in (1440, 390):
                    errors = []
                    source = page_for(browser, origin, width, errors)
                    good, damaged = backup(source, origin)
                    source.close()
                    target = page_for(browser, origin, width, errors)
                    recover(target, origin, good, damaged)
                    target.close()
                    assert not errors, errors
                    print(width, "verified", flush=True)
                browser.close()
        finally:
            server.shutdown()
