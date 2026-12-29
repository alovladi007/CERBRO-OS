"""Exercise study planning with an actual saved public sleep review at two viewport widths."""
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


def choose(control,label):
    control.get_by_role("option",name=label,exact=True).first.wait_for(state="attached")
    target=control.locator("option").all_text_contents().index(label)
    control.press("Home")
    for _ in range(target):
        control.press("ArrowDown")
    assert control.locator("option:checked").inner_text()==label


def study_flow(page,origin):
    url=origin+"app/#overview/plan"
    page.goto(url)
    page.locator("#sp-source").wait_for()
    assert page.locator("#sp-freeze").is_disabled()
    fits(page)
    page.locator('#sp-create a[href="#protocols/new"]').press("Enter")
    page.locator('#pf [name="title"]').fill("Sleep Telemetry <img src=x> review")
    page.locator('#pf [name="question"]').fill("How well do the pooled stage counts agree?")
    page.locator("#pf button.primary").press("Enter")
    page.locator("#main [data-del]").first.wait_for()
    assert page.evaluate("async()=>{const {store}=await import('./js/store.mjs');return store.save();}")
    page.goto(url)
    choose(page.locator("#sp-source"),"Graz 2a")
    assert "release unspecified" in page.locator("#sp-source-summary").inner_text()
    choose(page.locator("#sp-source"),"Sleep Telemetry")
    page.locator("#sp-protocol").press("ArrowDown")
    page.locator("#sp-analysis").fill("Review the full-recording combined model")
    assert "Release 1.0.0" in page.locator("#sp-source-summary").inner_text()
    page.locator("#sp-freeze").press("Enter")
    page.locator("#sp-snapshot").wait_for()
    expect(page.locator("#sp-status")).to_have_text("Study plan saved locally.")
    expect(page.locator("#sp-status")).to_be_focused()
    assert not page.locator("#sp-plan img").count()
    page.locator("#sp-snapshot summary").press("Enter")
    details=page.locator("#sp-snapshot").inner_text()
    assert "Protocol SHA-256" in details and "Kemp" in details and "10.13026/C2X676" in details
    assert "No eligible saved runs" in page.locator("#sp-detail").inner_text()
    fits(page)

    page.goto(origin+"app/#research-labs/sleep-review")
    expect(page.locator("#sr-save")).to_be_enabled()
    assert page.locator("#sr-cohort").input_value()=="telemetry"
    page.locator("#sr-save").press("Enter")
    expect(page.locator("#sr-status")).to_contain_text("Queued in this project")
    page.goto(url)
    page.locator("#sp-run").press("ArrowDown")
    assert page.locator("#sp-link").is_disabled()
    assert "sleep-review" in page.locator("#sp-run-meta").inner_text()
    page.locator("#sp-attest").press("Space")
    page.locator("#sp-link").press("Enter")
    page.locator("#sp-note").wait_for()
    expect(page.locator("#sp-linked")).to_contain_text("Saved result SHA-256")
    assert not page.locator("#sp-run").count()
    page.locator("#sp-note").fill("Inspect the low-support stage.")
    page.locator("#sp-follow").press("Enter")
    expect(page.locator("#sp-follow")).to_have_count(0)
    expect(page.locator("#sp-detail")).to_contain_text("Inspect the low-support stage.")
    page.goto(origin+"app/#overview")
    jump=page.locator('#overview-study-queue [data-plan-stage="follow-up"]')
    expect(jump).to_contain_text("Sleep Telemetry")
    expect(jump).to_contain_text("Release 1.0.0")
    expect(jump).to_contain_text("Protocol v1")
    assert not jump.locator("img").count()
    assert "Inspect the low-support stage." not in jump.inner_text()
    assert jump.get_attribute("href")=="#overview/plan/follow-up"
    fits(page)
    jump.press("Enter")
    expect(page.locator("#sp-filter")).to_have_value("follow-up")
    expect(page.locator("#sp-filter")).to_be_focused()
    expect(page.locator("#sp-detail")).to_contain_text("Inspect the low-support stage.")
    page.locator("#sp-note").fill("Reviewed counts locally.")
    page.locator("#sp-check").press("Enter")
    expect(page.locator("#sp-check")).to_have_count(0)
    expect(page).to_have_url(url)
    page.reload()
    expect(page.locator("#sp-detail")).to_contain_text("Reviewed counts locally.")
    page.locator("#sp-history summary").press("Enter")
    assert "Inspect the low-support stage." in page.locator("#sp-history").inner_text()
    fits(page)
    assert page.evaluate("""async()=>{
      const {store}=await import('./js/store.mjs');
      const {projectForSync}=await import('./js/sync-project.mjs');
      const sync=JSON.stringify(projectForSync(store.project));
      const backup=JSON.parse(store.exportJSON());
      if (sync.includes('studyPlans') || sync.includes('Reviewed counts locally.') ||
          !backup.projects[0].studyPlans[0].history.length) return false;
      return store.restore(backup);
    }""")
    original=page.evaluate("""async()=>{
      const {store}=await import('./js/store.mjs');
      const id=store.project.id;
      store.createProject('Independent study');
      await store.save();
      return id;
    }""")
    page.reload()
    expect(page.locator("#sp-count")).to_have_text("0 of 0 plans shown.")
    assert "Reviewed counts locally." not in page.locator("#sp-queue").inner_text()
    assert page.evaluate("""async id=>{
      const {store}=await import('./js/store.mjs');
      store.switchProject(id);
      return store.update(p=>{p.protocols[0].version++;p.runs[0].result.windows++;});
    }""",original)
    page.reload()
    expect(page.locator("#sp-detail")).to_contain_text("Protocol version or content changed")
    expect(page.locator("#sp-detail")).to_contain_text("failed its fingerprint")
    assert not page.locator("#sp-check,#sp-link,#sp-follow").count()
    page.locator("#sp-withdraw-panel summary").press("Enter")
    page.locator("#sp-reason").fill("A replacement protocol is required.")
    page.locator("#sp-withdraw").press("Enter")
    expect(page.locator("#sp-withdraw")).to_have_count(0)
    expect(page.locator("#sp-detail")).to_contain_text("This plan is closed")
    choose(page.locator("#sp-filter"),"Open items")
    expect(page.locator("#sp-count")).to_have_text("0 of 1 plans shown.")
    choose(page.locator("#sp-filter"),"Withdrawn")
    expect(page.locator("#sp-count")).to_have_text("1 of 1 plans shown.")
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
