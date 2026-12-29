"""Move a generated workspace between disposable IndexedDB profiles through the Library UI."""
from copy import deepcopy
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright


WEB = Path(__file__).resolve().parents[1] / "web"
LOCAL_NOTE = "GENERATED_PRIVATE_REASON"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert page.locator("main").evaluate("el => el.scrollWidth <= el.clientWidth + 1")


def profile(browser, origin, width, errors):
    context = browser.new_context(viewport={"width": width, "height": 920}, service_workers="block")

    def only_local(route):
        request = route.request
        if request.method == "GET" and request.url.startswith((origin, "blob:" + origin)):
            route.continue_()
        else:
            errors.append("Unexpected nonlocal request or submission")
            route.abort()

    context.route("**/*", only_local)
    page = context.new_page()
    page.set_default_timeout(90000)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(origin + "app/#library")
    expect(page.locator("#restore-choose")).to_be_enabled()
    return page


def state(page):
    return page.evaluate("""async () => {
      const {store}=await import('./js/store.mjs');
      if (store.backend!=='IndexedDB' || store.dirty || store.recovery) throw Error('Storage is not ready');
      return JSON.parse(JSON.stringify(store.state));
    }""")


def backup(page):
    assert page.evaluate("""async reason => {
      const {store,newProject}=await import('./js/store.mjs');
      const {inspectHistory,planRevision}=await import('../lib/protocol-history.mjs');
      const {prepareNotebookEntry}=await import('../lib/research-notebook.mjs');
      const {previewReferences,importReferences}=await import('../lib/reference-exchange.mjs');
      const other=newProject('Generated second project');
      for (const title of ['Earlier text','Revised text']) {
        const view=await inspectHistory(other,'generated-protocol');
        const change=await planRevision(view,{fields:{title,question:'How were records reviewed?'},reason});
        change.apply(other);
      }
      const entry=await prepareNotebookEntry(other,{date:'2026-01-03',title:'Generated experiment',
        observations:'Generated notebook entry',protocolId:'generated-protocol'},{head:null});
      entry.apply(other);
      const bytes=new TextEncoder().encode(JSON.stringify([
        {type:'article-journal',title:'Generated source citation',DOI:'10.5555/fixture'}
      ]));
      const preview=await previewReferences(bytes,store.project);
      return store.update((p,s)=>{
        p.name='Generated collection';
        importReferences(p,preview,[1]);
        s.projects.push(other);
      });
    }""", LOCAL_NOTE)
    page.reload()
    expect(page.locator("#lib-list")).to_contain_text("Generated source citation")
    fits(page)
    with page.expect_download() as result:
        page.locator("#exp").press("Enter")
    assert result.value.suggested_filename.startswith("cerebro-workspace-")
    raw = result.value.path().read_bytes()
    saved = json.loads(raw)
    assert len(saved["projects"]) == 2
    assert saved["activeProjectId"] == saved["projects"][0]["id"]
    assert LOCAL_NOTE.encode() in raw
    assert saved["projects"] == state(page)["projects"]
    return raw


def choose(page, raw):
    button = page.locator("#restore-choose")
    expect(button).to_have_accessible_name("Restore backup")
    expect(button).to_be_enabled()
    with page.expect_file_chooser() as selected:
        button.press("Enter")
    selected.value.set_files(dict(name="generated-workspace.json", mimeType="application/json", buffer=raw))


def confirm_preview(page, raw):
    choose(page, raw)
    dialog = page.locator("#dialog")
    expect(dialog).to_be_visible()
    expect(dialog).to_contain_text("2 project(s), 1 records")
    expect(page.locator("#restore-choose")).to_be_disabled()
    assert LOCAL_NOTE not in dialog.inner_text() and "Generated second project" not in dialog.inner_text()
    assert dialog.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
    fits(page)


def unchanged_after_reload(page, expected):
    expect(page.locator("#dialog")).to_be_hidden()
    expect(page.locator("#restore-choose")).to_be_enabled()
    assert state(page) == expected
    fits(page)
    page.reload()
    expect(page.locator("#lib-list")).to_contain_text("Destination citation")
    assert state(page) == expected


def check_source_setting(page, populated):
    # No real key and no request. Replace the transport for this one generated connector call.
    # Return only a boolean so a failed check will never display URL or query details.
    assert page.evaluate("""async populated => {
      const {searchPubMed}=await import('./js/sources.mjs');
      const original=window.fetch;
      let calls=0, matched=false;
      try {
        window.fetch=async url=>{
          calls++;
          const params=new URL(url).searchParams;
          matched=populated ? params.get('api_key')==='a'.repeat(32) : !params.has('api_key');
          return Response.json({esearchresult:{count:'0',idlist:[]}});
        };
        await searchPubMed('generated',{});
        return calls===1 && matched;
      } finally {window.fetch=original;}
    }""", populated)


def restore(page, origin, raw):
    assert page.evaluate("""async () => {
      const {store}=await import('./js/store.mjs');
      return store.update((p,s)=>{
        s.settings.ncbiKey='a'.repeat(32);
        p.name='Existing work';
        p.notes='Destination draft';
        p.papers=[{key:'existing',title:'Destination citation',url:'https://example.org/test'}];
      });
    }""")
    page.reload()
    expect(page.locator("#lib-list")).to_contain_text("Destination citation")
    check_source_setting(page, True)
    existing = state(page)
    saved = json.loads(raw)
    assert len(existing["projects"]) == 1 and existing["activeProjectId"] != saved["activeProjectId"]
    status = page.locator("#restore-status")
    expect(status).to_have_attribute("role", "status")

    # Corrupt only an inactive project's old note. The visible draft and active project still look valid.
    damaged = deepcopy(saved)
    damaged["projects"][1]["protocolHistory"][0]["entries"][0]["body"]["reason"] += "_changed"
    choose(page, json.dumps(damaged).encode())
    expect(status).to_contain_text("Could not verify protocol history in backup project 2")
    assert LOCAL_NOTE not in page.locator("body").inner_text()
    unchanged_after_reload(page, existing)

    confirm_preview(page, raw)
    page.locator("#dialog [data-cancel]").press("Enter")
    expect(status).to_contain_text("Restore cancelled")
    unchanged_after_reload(page, existing)

    # A local save after the checks must invalidate even a still-open confirmation.
    confirm_preview(page, raw)
    assert page.evaluate("""async () => {
      const {store}=await import('./js/store.mjs');
      return store.update(p=>{p.notes='Later local edit';});
    }""")
    newer = state(page)
    assert newer["projects"][0]["notes"] == "Later local edit"
    page.locator("#dialog [data-ok]").press("Enter")
    expect(status).to_contain_text("workspace changed")
    unchanged_after_reload(page, newer)
    check_source_setting(page, True)

    confirm_preview(page, raw)
    page.locator("#dialog [data-ok]").press("Enter")
    page.wait_for_url(origin + "app/#overview")
    expect(page.locator("#overview-plans")).to_be_visible()
    check_source_setting(page, False)
    page.reload()
    page.locator("#main h1").first.wait_for()
    page.goto(origin + "app/#library")
    expect(page.locator("#lib-list")).to_contain_text("Generated source citation")
    assert state(page) == {key: saved[key] for key in ("schema", "projects", "activeProjectId", "settings")}
    check_source_setting(page, False)
    fits(page)
    if page.locator("#open-nav").is_visible():
        page.locator("#open-nav").press("Enter")
    page.locator("#project-select").select_option(saved["projects"][1]["id"])
    expect(page.locator("#storage-pill span")).to_contain_text("Saved locally")
    page.goto(origin + "app/#protocols/generated-protocol/history")
    expect(page.locator("#ph-select option")).to_have_count(2)
    expect(page.locator("#ph-overview")).to_contain_text(LOCAL_NOTE)
    expect(page.locator("#ph-diff")).to_contain_text("Earlier text")
    expect(page.locator("#ph-diff")).to_contain_text("Revised text")
    fits(page)


def run():
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=WEB)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        origin = f"http://127.0.0.1:{server.server_port}/"
        try:
            with sync_playwright() as tool:
                browser = tool.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                    args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
                expect.set_options(timeout=90000)
                errors = []
                source = profile(browser, origin, 1440, errors)
                raw = backup(source)
                source.context.close()
                destination = profile(browser, origin, 390, errors)
                restore(destination, origin, raw)
                destination.context.close()
                browser.close()
                assert not errors, errors
                print("Workspace export, rejection, cancellation, stale review and restore verified", flush=True)
        finally:
            server.shutdown()


if __name__ == "__main__":
    run()
