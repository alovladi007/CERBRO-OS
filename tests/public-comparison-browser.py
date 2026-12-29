"""Recreate an installed aggregate, bind it to a study and check the export in a different profile."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import re
from pathlib import Path
from threading import Thread

from browser_wait import until
from playwright.sync_api import sync_playwright, expect

WEB = Path(__file__).resolve().parents[1] / "web"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fit(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")


def check(browser, origin, width):
    errors = []

    def profile():
        page = browser.new_page(viewport={"width": width, "height": 950}, service_workers="block")
        page.set_default_timeout(100000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin) else r.abort())
        return page

    main = profile()
    base = origin + "app/"
    main.goto(base + "#protocols/new")
    main.locator('#pf [name="title"]').fill("Replay a published comparison")
    main.locator('#pf [name="question"]').fill("How many swaps were recovered?")
    main.locator("#pf button.primary").press("Enter")
    main.locator("#main [data-del]").first.wait_for()
    main.goto(base + "#research-labs")
    main.locator('.page-head a[href="#research-labs/reproduce"]').press("Enter")
    main.locator("#pc-save").wait_for()
    methods = main.locator("#pc-method")
    assert methods.locator("option").count() >= 24
    expect(main.locator("#pc-count")).to_contain_text("100 conditions in 24 comparison groups")
    visited = set()
    for key in methods.locator("option").evaluate_all("items=>items.map(x=>x.value)"):
        methods.select_option(key)
        choices = main.locator("#pc-condition")
        for value in choices.locator("option").evaluate_all("items=>items.map(x=>x.value)"):
            choices.select_option(value)
            main.locator("#pc-save").wait_for()
            assert main.locator("#pc-results tbody tr").count() == 2
            main.locator("#pc-results summary").press("Enter")
            assert len(main.locator("#pc-results code").inner_text()) == 64
            fit(main)
            href = main.locator("#pc-link").get_attribute("href")
            assert href.startswith("#research-labs/reproduce/") and href.endswith("/"+key+"/"+value)
            assert (key, value) not in visited
            visited.add((key, value))
    viewed = len(visited)
    assert viewed == 100
    query = main.locator("#pc-search")
    query.fill("NEONATAL matched 10%")
    expect(main.locator("#pc-count")).to_contain_text("1 condition in 1 comparison group")
    expect(main.locator("#pc-link")).to_have_attribute("href", "#research-labs/reproduce/neonatal/readerBudget/matched10")
    query.fill("UnlistedConditionXYZ")
    expect(main.locator("#pc-count")).to_contain_text("No matching")
    assert methods.is_disabled() and main.locator("#pc-save").count() == 0
    main.locator("#pc-reset").press("Enter")
    expect(query).to_be_focused()
    expect(methods).to_be_enabled()
    query.fill("training mean equal people")
    expect(main.locator("#pc-link")).to_have_attribute("href", "#research-labs/reproduce/paired/centerCalibration/peopleMean")
    main.locator("#pc-link").press("Enter")
    expect(query).to_have_value("")
    expect(methods).to_have_value("centerCalibration")
    expect(main.locator("#pc-condition")).to_have_value("peopleMean")
    expect(main.locator("#pc-results")).to_contain_text("-5.539947")
    fit(main)
    for suffix in ["paired/readerBudget/matched10", "imagery/routing/movement",
                   "telemetry/sleepCoverage", "neonatal/readerBudget/matched10/extra"]:
        main.locator("#pc-context").evaluate("element=>element.dataset.priorRoute='true'")
        main.goto(base+"#research-labs/reproduce/"+suffix)
        expect(main.locator("#pc-context[data-prior-route]")).to_have_count(0)
        expect(main.locator("#pc-context")).to_contain_text("does not match")
        expect(main.locator("#pc-controls")).to_be_hidden()
        assert main.locator("#pc-save").count() == 0
    assert main.evaluate("async()=>(await import('./js/store.mjs')).store.project.runs.length") == 0
    main.goto(base + "#research-labs/reproduce/brainvision")
    main.get_by_text("This source has no supported calculation", exact=False).wait_for()
    assert main.locator("#pc-save").count() == 0
    main.goto(base + "#research-labs/reproduce/imagery")
    main.locator("#pc-save").wait_for()
    methods.select_option("routing")
    assert main.locator("#pc-condition option").count() == 2
    main.locator("#pc-condition").select_option("imagery")
    main.get_by_text("45.87156 percentage points").wait_for()
    main.locator("#pc-save").press("Enter")
    expect(main.locator("#pc-status")).to_contain_text("Calculation saved", timeout=90000)
    assert main.locator("#pc-save").is_disabled()
    main.locator('#pc-next a[href="#library/bundle"]').press("Enter")
    main.locator("#pb-protocol").select_option("0")
    main.locator("#pb-doi").fill("10.13026/C28G6P")
    main.locator('[name="pb-run"]').check()
    for key, value in dict(limitations="Aggregate evidence only.", failures="No failed calculations.",
                           edits="Initial review.", exclusions="Other conditions were excluded.",
                           instructions="Recompute the paired change.").items():
        main.locator("#pb-" + key).fill(value)
    main.locator("#pb-preview").press("Enter")
    main.locator("#pb-consent").check()
    with main.expect_download() as saved:
        main.locator("#pb-export").press("Enter")
    raw = saved.value.path().read_bytes()
    parsed = json.loads(raw)
    assert parsed["payload"]["runs"][0]["source"]["inventoryId"] == "imagery"
    assert len(parsed["payload"]["runs"]) == 1
    main.close()
    def verify(page, digest=parsed["sha256"]):
        page.goto(base + "#library/bundle")
        page.locator("#pb-expected").fill(digest)
        page.locator("#pb-file").set_input_files(dict(name="review.json", mimeType="application/json", buffer=raw))
        expect(page.locator("#pb-verify-status")).to_contain_text("selected calculations reproduced", timeout=90000)
        assert page.evaluate("async()=>(await import('./js/store.mjs')).store.project.runs.length") == 0

    receipts = []
    for choice in ["checked", "uncertainty"]:
        reviewer = profile()
        verify(reviewer)
        reviewer.locator("#ba-signing summary").press("Enter")
        reviewer.locator("#ba-key").press("Enter")
        expect(reviewer.locator("#ba-fingerprint")).to_have_text(re.compile(r"^[0-9a-f]{64}$"), timeout=100000)
        fingerprint = reviewer.locator("#ba-fingerprint").inner_text()
        reviewer.locator("#ba-consent").check()
        assert reviewer.locator("#ba-sign").is_disabled()
        reviewer.locator('[data-decision="0"]').select_option(choice)
        assert not reviewer.locator("#ba-consent").is_checked()
        reviewer.locator("#ba-consent").check()
        with reviewer.expect_download() as signed:
            reviewer.locator("#ba-sign").press("Enter")
        receipt = signed.value.path().read_bytes()
        body = json.loads(receipt)["body"]
        assert body["bundle"] == parsed["sha256"] and body["runs"][0]["assessment"] == choice
        assert b"Replay a published comparison" not in receipt
        receipts.append((receipt, fingerprint))
        fit(reviewer)
        reviewer.close()
    assert receipts[0][1] != receipts[1][1]

    fresh = profile()
    verify(fresh)
    # Two independent in-memory signers use a projection of the public text.
    # Only the envelope and public fingerprints cross the document boundary.
    case = fresh.evaluate("""async draft => {
      const {createReviewKey,reviewKeyId,issueProtocolRequest,decideProtocol}=await import('../lib/signed-review.mjs');
      const {protocolOf}=await import('../lib/review-project.mjs');
      const {fieldsFor}=await import('../lib/protocol-fields.mjs');
      const a=await createReviewKey(), b=await createReviewKey();
      const author=await reviewKeyId(a),reviewer=await reviewKeyId(b);
      async function make(p) {
        const request=await issueProtocolRequest(a,protocolOf(p,fieldsFor(p)),reviewer);
        return await decideProtocol(b,request,{author,verdict:'revise',reason:'Review <strong>the wording</strong>.'});
      }
      return {author,reviewer,current:await make(draft),next:await make({...draft,version:draft.version+1})};
    }""", parsed["payload"]["protocol"])
    fresh.locator("#bp-panel summary").first.press("Enter")

    def submit_decision(which):
        data = json.dumps(case[which]).encode()
        fresh.locator("#bp-file").set_input_files(dict(name="decision.json", mimeType="application/json", buffer=data))
        fresh.locator("#bp-check").press("Enter")

    fresh.locator("#bp-author").fill(case["author"])
    fresh.locator("#bp-reviewer").fill(case["reviewer"])
    submit_decision("current")
    expect(fresh.locator("#bp-status")).to_contain_text("Exact protocol match", timeout=90000)
    expect(fresh.locator("#bp-status")).to_contain_text("Request revisions")
    fresh.locator("#bp-details summary").press("Enter")
    assert fresh.locator("#bp-reason").inner_text() == "Review <strong>the wording</strong>."
    assert fresh.locator("#bp-reason strong").count() == 0
    assert fresh.locator("#ba-results").inner_text() == ""
    fit(fresh)
    submit_decision("next")
    expect(fresh.locator("#bp-status")).to_contain_text("No decision applies", timeout=90000)
    assert fresh.locator("#bp-reason").text_content() == ""
    assert fresh.locator("#bp-details").is_hidden()
    fresh.locator("#bp-reviewer").fill("1" * 64)
    submit_decision("current")
    expect(fresh.locator("#bp-status")).to_contain_text("could not be verified", timeout=90000)
    fresh.locator("#bp-reviewer").fill(case["reviewer"])
    assert fresh.locator("#bp-status").text_content() == ""
    fresh.locator("#bp-clear").press("Enter")
    assert fresh.locator("#bp-check").is_disabled()
    assert not fresh.locator("#bp-file").input_value()
    # Altering either key invalidates a read that is still awaiting the file.
    fresh.locator("#bp-author").fill(case["author"])
    fresh.locator("#bp-reviewer").fill(case["reviewer"])
    fresh.evaluate("""() => {
      const read=File.prototype.arrayBuffer;
      File.prototype.arrayBuffer=function() {
        return new Promise(resolve=>{window.finishDecision=()=>{File.prototype.arrayBuffer=read; resolve(read.call(this))}});
      };
    }""")
    submit_decision("current")
    until(fresh, "typeof window.finishDecision === 'function'", timeout=100000)
    fresh.locator("#bp-reviewer").fill("2" * 64)
    fresh.evaluate("() => window.finishDecision()")
    fresh.locator("#ba-compare summary").press("Enter")
    for i, (data, pin) in enumerate(receipts, 1):
        fresh.locator(f"#ba-file-{i}").set_input_files(dict(name="reply.json", mimeType="application/json", buffer=data))
        fresh.locator(f"#ba-pin-{i}").fill(pin)
        fresh.locator("#ba-check").press("Enter")
        expect(fresh.locator("#ba-check-status")).to_contain_text(f"Verified {i} signed", timeout=90000)
        if i == 1:
            expect(fresh.locator("#ba-results")).to_contain_text("No concern recorded")
    expect(fresh.locator("#ba-check-status")).to_contain_text("Disagreements across runs · 1")
    expect(fresh.locator("#ba-results")).to_contain_text("Resolve disagreement")
    fit(fresh)
    fresh.locator("#ba-pin-1").fill(receipts[1][1])
    assert fresh.locator("#ba-results").inner_text() == ""
    fresh.locator("#ba-check").press("Enter")
    expect(fresh.locator("#ba-check-status")).to_contain_text("different reviewer keys", timeout=90000)
    assert fresh.locator("#bp-status").text_content() == ""
    assert fresh.locator("#bp-details").is_hidden()
    fresh.locator("#pb-expected").clear()
    assert fresh.locator("#bp-panel").count() == 0
    assert fresh.locator("#ba-panel").count() == 0
    fresh.close()
    assert not errors, errors
    print(width, viewed, "conditions checked, two reviewers signed, separate profile reproduced and flagged disagreement", flush=True)


with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=WEB)) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            expect.set_options(timeout=90000)
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                         args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
            for width in (1440, 390):
                check(browser, f"http://127.0.0.1:{server.server_port}/", width)
            browser.close()
    finally:
        server.shutdown()
