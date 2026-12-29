"""Local browser fixture with generated records, no external requests or real project inputs."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert page.locator("main").evaluate("el => el.scrollWidth <= el.clientWidth + 1")


def review(page, base):
    page.goto(base+"app/#library")
    page.locator("#lib-q").wait_for()
    assert page.evaluate("""async () => {
      const {store}=await import('./js/store.mjs');
      const {createRun}=await import('./js/provenance.mjs');
      const run=await createRun('generated-test',{private:'RAW_SENTINEL'},{message:'RESULT_SENTINEL'});
      return store.update(p=>{
        p.protocols=[{id:'nb-protocol',title:'Protocol <img src=x>',version:2,question:'Can it repeat?'}];
        p.runs=[run];
      });
    }""")
    page.goto(base+"app/#library/notebook")
    page.locator("#notebook-title").wait_for()
    expect(page.locator("main h1")).to_have_text("Research notebook")
    expect(page.locator("#notebook-status")).to_contain_text("0 experiments")
    page.locator("#notebook-title").fill("Local <img src=x> " + "x"*90)
    page.locator("#notebook-date").fill("2026-02-12")
    page.locator("#notebook-observations").fill("Checked controls.\n![image](https://invalid.test/file)")
    page.locator("#notebook-protocol").select_option("nb-protocol")
    page.locator("[name=notebook-run]").press("Space")
    page.locator("#notebook-artifacts summary").press("Enter")
    page.locator("#notebook-data-label").fill("Private data alias")
    sample = dict(name="SENSITIVE_NAME.bin",mimeType="application/octet-stream",buffer=b"LOCAL_FILE_SENTINEL")
    page.locator("#notebook-file-data").set_input_files(sample)
    expected = sha256(sample["buffer"]).hexdigest()
    expect(page.locator("#notebook-data-sha256")).to_have_value(expected)
    fits(page)
    page.locator("#notebook-save").press("Enter")
    expect(page.locator("#notebook-heading")).to_be_focused()
    expect(page.locator("#notebook-links .tag")).to_have_text(["Matches saved source"]*2)
    assert page.locator('#notebook-links a[href="#protocols/nb-protocol"]').count() == 1
    assert not page.locator("#notebook-root img").count()
    match = page.locator("#notebook-verify-data-status")
    page.locator("#notebook-verify-data").set_input_files(sample)
    expect(match).to_have_text("File fingerprint matches.")
    page.locator("#notebook-verify-data").set_input_files({**sample,"buffer":b"different bytes"})
    expect(match).to_have_text("Different file fingerprint.")
    export = page.locator("#notebook-export")
    preview = page.locator("#notebook-preview")
    assert export.is_disabled() and "Checked controls" not in preview.inner_text()
    page.locator('[name=notebook-include][value="observations"]').press("Space")
    approve = page.locator("#notebook-approve")
    approve.press("Space")
    assert export.is_enabled()
    page.locator('[name=notebook-include][value="date"]').press("Space")
    assert not approve.is_checked() and export.is_disabled()
    approve.press("Space")
    with page.expect_download() as captured:
        export.press("Enter")
    contents = captured.value.path().read_text()
    assert captured.value.suggested_filename == "experiment-note.md"
    assert contents == preview.text_content()
    assert "Checked controls" in contents and "2026" in contents
    for item in ("<img", "https:", "![", "SENTINEL", "Private data", expected):
        assert item not in contents
    fits(page)
    page.locator("#notebook-amend").press("Enter")
    page.locator("#notebook-observations").fill("Revised observations")
    page.locator("#notebook-reason").fill("The first entry omitted a second check.")
    page.locator("#notebook-save").press("Enter")
    revision = page.locator("#notebook-revision")
    expect(revision).to_have_value("2")
    expect(page.locator("#notebook-detail")).to_contain_text("Changed fields · Observations")
    revision.select_option("1")
    expect(page.locator("#notebook-detail")).to_contain_text("Checked controls")
    expect(page.locator("#notebook-amend")).to_have_count(0)
    page.locator("#notebook-current").press("Enter")
    expect(page.locator("#notebook-detail")).to_contain_text("Revised observations")
    page.locator("#notebook-filter").fill("no match")
    expect(page.locator("#notebook-history")).to_contain_text("No matching experiments")
    page.locator("#notebook-filter").fill("2026")
    expect(page.locator("#notebook-history button")).to_have_count(1)
    assert page.evaluate("""async()=>{
      const {store}=await import('./js/store.mjs');
      const {projectForSync}=await import('./js/sync-project.mjs');
      const sync=JSON.stringify(projectForSync(store.project));
      const backup=JSON.parse(store.exportJSON());
      const book=backup.projects[0].researchNotebook;
      if (sync.includes('researchNotebook') || sync.includes('Revised observations') ||
          /SENTINEL|SENSITIVE_NAME/.test(JSON.stringify(book)) || book.records.length!==2) return false;
      return store.restore(backup);
    }""")
    page.reload()
    expect(revision).to_have_value("2")
    assert page.evaluate("""async()=>{
      const {store}=await import('./js/store.mjs');
      return store.update(p=>{p.protocols[0].question='Later edit';p.runs=[];});
    }""")
    page.reload()
    expect(page.locator("#notebook-links .tag")).to_have_text(["Source has changed","Source removed"])
    page.locator("#notebook-amend").press("Enter")
    expect(page.locator("#notebook-confirm-links")).not_to_be_checked()
    fits(page)
    assert page.evaluate("""async()=>{
      const {store}=await import('./js/store.mjs');
      return store.update(p=>{
        p.researchNotebook=structuredClone(p.researchNotebook);
        p.researchNotebook.records[0].note.title='Changed backup';
      });
    }""")
    page.reload()
    expect(page.locator("#notebook-locked")).to_contain_text("verification failed")
    assert page.locator("#notebook-new").is_disabled()
    assert not page.locator("#notebook-save,#notebook-export").count()


def run():
    handler = partial(Quiet, directory=ROOT/"web")
    with ThreadingHTTPServer(("127.0.0.1",0),handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}/"
        try:
            with sync_playwright() as api:
                browser = api.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                    args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--renderer-process-limit=1"])
                for width in (1360,360):
                    page = browser.new_page(viewport=dict(width=width,height=940), service_workers="block")
                    errors = []
                    page.on("pageerror",lambda exc: errors.append(str(exc)))

                    def guard(route):
                        if route.request.method == "GET" and route.request.url.startswith(base):
                            route.continue_()
                        else:
                            errors.append("Unexpected request")
                            route.abort()

                    page.route("**/*", guard)
                    page.set_default_timeout(45000)
                    review(page,base)
                    assert not errors, errors
                    page.close()
                    print(width, "verified", flush=True)
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    run()
