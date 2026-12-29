"""End-to-end transfer between isolated profiles with generated publications only."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright, expect


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def load_file(target, data):
    def file(i, content):
        return dict(name=f"review-{i}.json",mimeType="application/json",buffer=content)
    target.set_input_files([file(i,b) for i,b in enumerate(data)] if isinstance(data,list) else file(0,data))


def export(page,selector):
    with page.expect_download() as d:
        page.locator(selector).press("Enter")
    return d.value.path().read_bytes()


def tab(page, n):
    page.locator(f"[data-rv='{n}']").press("Enter")


def review_flow(browser, origin):
    errors=[]
    def profile(width):
        page=browser.new_page(viewport=dict(width=width,height=910),service_workers="block")
        page.set_default_timeout(120000)
        page.on("pageerror",lambda exc:errors.append(str(exc)))
        page.route("**/*",lambda r:r.continue_() if r.request.url.startswith(origin) else r.abort())
        return page

    manager=profile(1440)
    manager.goto(origin+"app/#research-labs/sleep")
    manager.locator("#lab-run").press("Enter")
    expect(manager.locator("#lab-export")).to_be_enabled()
    assert manager.evaluate("""async()=>{
      const {store}=await import('./js/store.mjs');
      return store.update(p=>{
        p.notes='private annotation';
        p.protocols=[{id:'p',title:'Example review',template:'review',version:2,
          question:'Which papers meet our inclusion criteria?',selection:'Two independent reviewers.'}];
        p.papers=['Methods study','Validation study'].map((title,i)=>({
          title,key:'private-source-'+i,year:2024,url:'https://example.org/'+i,abstract:'undisclosed abstract'}));
      });
    }""")
    manager.goto(origin+"app/#paired-review")
    manager.locator('a[href="#paired-review/assignments"]').click()
    manager.locator("#rv-issue").press("Enter")
    a,b=[export(manager,f"#rv-{i}") for i in ["a","b"]]
    for packet in [a,b]:
        assert b"private-source" not in packet and b"undisclosed abstract" not in packet and b"private annotation" not in packet
    print("Issued two signed, decision-free assignments",flush=True)

    def reviewer(raw, choice, width):
        page=profile(width)
        page.goto(origin+"app/#paired-review/assignments")
        tab(page,1)
        load_file(page.locator("#rv-assignment"),raw)
        opts=page.locator(".rv-choice")
        expect(opts).to_have_count(2)
        opts.first.select_option("include")
        opts.last.select_option(choice)
        if choice=="exclude":
            page.locator(".rv-reason").last.select_option("Wrong comparator")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
        result=export(page,"#rv-return")
        page.close()
        return result

    votes=[reviewer(a,"exclude",390),reviewer(b,"include",1440)]
    manager.reload(wait_until="domcontentloaded")
    tab(manager,2)
    load_file(manager.locator("#rv-returns"),votes[::-1])
    expect(manager.locator(".rv-choice")).to_have_count(1)
    manager.locator(".rv-choice").select_option("exclude")
    manager.locator(".rv-reason").select_option("Wrong comparator")
    manager.locator(".rv-why").fill("The comparison group uses a different task.")
    final=export(manager,"#rv-close")
    tab(manager,3)
    invalid=json.loads(final)
    invalid["body"]["resolutions"][0]["rationale"]="Changed after sign-off"
    load_file(manager.locator("#rv-final"),json.dumps(invalid).encode())
    expect(manager.locator("#rv-status")).to_contain_text("signature")
    assert manager.locator("#rv-apply").count()==0
    load_file(manager.locator("#rv-final"),final)
    manager.locator("#rv-apply").click()
    manager.locator("[data-ok]").click()
    expect(manager.locator("#rv-status")).to_contain_text("Applied.")
    evidence=manager.evaluate("""async()=>{
      const {store}=await import('./js/store.mjs');
      return [store.project.signedReviews.length,store.project.pairedReview.length,
        store.project.screening['private-source-1'].reason];}""")
    assert evidence==[1,2,"Wrong comparator"]
    print("Verified review after reload and rejected tampering",flush=True)

    manager.goto(origin+"app/#library")
    link=manager.locator('a[href="#library/bundle"]')
    manager.locator('#main a[href="#library/bundle"], #main .notice.warn').first.wait_for()
    assert link.count(),manager.locator('#main').inner_text()[:300]
    expect(manager.locator("#lib-list article")).to_have_count(2)
    link.click()
    manager.locator("#pb-protocol").select_option("0")
    for kind in ["paper","run"]:
        manager.locator(f"[name=pb-{kind}]").first.check()
    statements={"limitations":"This is a generated regression test only.",
                "failures":"No failed runs in this example.",
                "edits":"No modifications to the exercise.",
                "exclusions":"One comparison was excluded for the wrong comparator.",
                "instructions":"Check the recorded numbers against the local replay."}
    for key,value in statements.items():
        manager.locator(f"#pb-{key}").fill(value)
    manager.locator("#pb-preview").click()
    expect(manager.locator("#pb-status")).to_contain_text("Preview ready")
    assert manager.locator("#pb-export").is_disabled()
    manager.locator("#pb-consent").check()
    portable=export(manager,"#pb-export")
    assert b"private-source" not in portable and b"private annotation" not in portable
    fresh=profile(390)
    fresh.goto(origin+"app/#library/bundle")
    fresh.locator("#pb-expected").fill(json.loads(portable)["sha256"])
    load_file(fresh.locator("#pb-file"),portable)
    expect(fresh.locator("#pb-verify-status")).to_contain_text("selected calculations reproduced")
    assert fresh.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert fresh.evaluate("async()=>(await import('./js/store.mjs')).store.project.runs.length") == 0
    def ledger():
        return manager.evaluate("""async()=>{
          const {project}= (await import('./js/store.mjs')).store;
          const {screening,signedReviews,pairedReview}=project;
          return {screening,signedReviews,pairedReview};
        }""")

    before=ledger()
    manager.goto(origin+"app/#paired-review")
    manager.locator("[data-paper]").select_option("private-source-1")
    expect(manager.locator("[data-decision-boundary]")).to_be_visible()
    for key in ("first", "second", "resolution", "reason"):
        expect(manager.locator(f"#main [name={key}]")).to_be_disabled()
    manager.locator("#main [name=extraction]").fill("Generated comparison notes")
    manager.get_by_text("Save extraction notes").click()
    expect(manager.locator("#main [role=status]")).to_contain_text("Saved locally")
    manager.reload()
    manager.locator("[data-paper]").select_option("private-source-1")
    expect(manager.locator("#main [name=extraction]")).to_have_value("Generated comparison notes")
    after=ledger()
    entry=next(row for row in before["pairedReview"] if row["key"]=="private-source-1")
    entry.update(extraction="Generated comparison notes",bias="",certainty="")
    assert before==after
    report=json.loads(export(manager, "#main [data-save]"))
    assert report["agreement"]["paired"]==2 and report["byStage"][0]["stage"]=="abstract"
    # Reconstruct both stages without applying another review to the ledger.
    manager.goto(origin+"app/#paired-review/assignments")
    manager.locator("#rv-stage").select_option("full-text")
    manager.locator("#rv-issue").press("Enter")
    offers=[export(manager,f"#rv-{i}") for i in ["a","b"]]
    returns=[]
    for i,raw in enumerate(offers):
        viewer=profile(390)
        viewer.goto(origin+"app/#paired-review/assignments")
        tab(viewer,1)
        load_file(viewer.locator("#rv-assignment"),raw)
        expect(viewer.locator(".rv-choice")).to_have_count(1)
        viewer.locator(".rv-choice").select_option("include" if i else "exclude")
        if not i:
            viewer.locator(".rv-reason").select_option("Full text unavailable")
        returns.append(export(viewer,"#rv-return"))
        viewer.close()
    tab(manager,2)
    load_file(manager.locator("#rv-returns"),returns)
    manager.locator(".rv-choice").select_option("exclude")
    manager.locator(".rv-reason").select_option("Full text unavailable")
    manager.locator(".rv-why").fill("Test citation has no retrievable copy.")
    second=export(manager,"#rv-close")
    fresh.goto(origin+"app/#paired-review/assignments")
    tab(fresh,4)
    expect(fresh.locator("#sf-files")).to_be_visible()
    fresh.context.set_offline(True)
    load_file(fresh.locator("#sf-files"),[second,final])
    fresh.locator("#sf-check").press("Enter")
    expect(fresh.locator("#rv-status")).to_contain_text("counts reconcile")
    expect(fresh.locator("#sf-report")).to_contain_text("1 unavailable")
    expect(fresh.locator("#sf-report")).to_contain_text("0 excluded after assessment")
    assert fresh.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    result=export(fresh,"#sf-export")
    assert json.loads(result)["flow"]==dict(screened=2,excludedAtScreening=1,sought=1,unavailable=1,
        assessed=0,excludedAfterAssessment=0,included=0)
    assert all(x not in result for x in (b"Methods study",b"private-source",b"rationale",b"signature"))
    load_file(fresh.locator("#sf-files"),[final,final])
    expect(fresh.locator("#sf-export")).to_have_count(0)
    fresh.locator("#sf-check").press("Enter")
    expect(fresh.locator("#rv-status")).to_contain_text("at most one")
    fresh.locator("#sf-reset").press("Enter")
    expect(fresh.locator("#sf-files")).to_be_focused()
    assert ledger()==after
    assert not errors,errors
    print("Reconciled both signed stages in a separate offline profile",flush=True)
    print("Recomputed portable calculation in a new browser without a project import",flush=True)


web=Path(__file__).resolve().parents[1]/"web"
with ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory=web)) as server:
    Thread(target=server.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as pw:
            expect.set_options(timeout=90000)
            browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                       args=["--no-sandbox","--disable-dev-shm-usage","--disable-gpu"])
            review_flow(browser,f"http://127.0.0.1:{server.server_port}/")
            browser.close()
    finally:
        server.shutdown()
