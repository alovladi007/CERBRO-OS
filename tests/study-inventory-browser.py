"""Exercise local comparison, export and cross-study navigation without external requests."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from hashlib import sha256
import json
import os
from pathlib import Path
from threading import Thread

from browser_wait import until
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def linked_inspection(page):
    # Generated development accounting, plus published marginals with one
    # feasible joint table. This is only an interaction test of the inspector.
    fixture = page.evaluate("""async()=>{
      const {developmentLock,cohortLock}=await import('../lib/encoder-cohort-lock.mjs');
      const {evaluation:e}=await import('../lib/encoder-evaluation.mjs');
      const {pairedErrors}=await import('../lib/paired-errors.mjs');
      const {sha256}=await import('../lib/science.mjs');
      const d={schema:'cerebro-development-join-v1',binding:developmentLock,
        joinSha256:cohortLock.inputs['scripts/eeg_development_join.py'],developmentTrials:2692,
        developmentPeople:60,protocol:e.protocol,pairs:50,pairsByFold:[10,10,10,10,10],
        verified:{pre:50,post:50},epochs:4000,archiveSetSha256:'a'.repeat(64),evaluatedTestPeople:0,
        torchReplay:{tolerance:1e-12,maxAbsoluteError:0},numpyReplay:{tolerance:1e-6,maxAbsoluteError:0},
        timingsByFold:Array.from({length:5},()=>({blocks:1,epochsWithTiming:799,epochsWithoutTiming:1,
          recordedCpuMillis:1234,summedBlockMillis:2000,largestRecordedProcessKiB:2345})),
        pre6100:{epochIdentical:true,lossBitsIdentical:true,stateDigestIdentical:true,identicalTensors:21}};
      const study=e.studies.source,joint={};
      for(const baseline of ['pre','spatial']){
        const b=pairedErrors(study.models[baseline].confusion,study.models.post.confusion);
        joint['post-'+baseline]={corrected:b.corrected[1],lost:b.lost[1],bothCorrect:b.bothCorrect[0],bothWrong:b.bothWrong[0]};
      }
      const dev=JSON.stringify(d)+String.fromCharCode(10);
      return {dev,score:JSON.stringify({schema:'cerebro-single-cohort-v1',implementation:cohortLock,
        protocol:e.protocol,cohort:'source',training:e.training,fits:100,pairedStarts:50,
        developmentSha256:developmentLock.developmentSha256,archiveSetSha256:d.archiveSetSha256,
        developmentReportSha256:await sha256(dev),referenceSha256:e.referenceSha256,
        study,joint,resamples:10000,seed:742,
        limitations:'Repeated directional-cue study with known historical results. Intervals condition on the fitted models. No clinical or device validation.'})};
    }""")

    def pick(selector, data):
        page.set_input_files(selector, dict(name="generated.json", mimeType="application/json",
                                            buffer=data.encode()))

    pick("#ec-dev", fixture["dev"])
    page.locator("#ec-check").press("Enter")
    page.locator("#ec-missing").get_by_text("PhysioNet", exact=False).wait_for()
    assert "5 epochs have no timing record" in page.locator("#ec-out").inner_text()
    pick("#ec-cohorts", fixture["score"])
    page.locator("#ec-check").press("Enter")
    page.locator("#ec-missing").get_by_text("Graz, Cho", exact=False).wait_for()
    assert "Both correct" in page.locator("#ec-out").inner_text()
    with page.expect_download() as exported:
        page.locator("#ec-export").press("Enter")
    report = json.loads(exported.value.path().read_text())
    assert list(report["studies"]) == ["source"]
    assert report["development"]["sha256"] == sha256(fixture["dev"].encode()).hexdigest()
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    assert all(item.get_attribute("tabindex") == "0" and item.get_attribute("aria-label")
               for item in page.locator("#ec-out .table-wrap").all())
    pick("#ec-dev", fixture["dev"].removesuffix("\n"))
    assert page.locator("#ec-export").is_disabled() and not page.locator("#ec-out").inner_text()
    page.locator("#ec-check").press("Enter")
    page.locator("#ec-status").get_by_text("could not be linked", exact=False).wait_for()
    assert page.locator("#ec-export").is_disabled()
    page.locator("#ec-clear").press("Enter")
    assert page.locator("#ec-check").is_disabled()


def restored_cache(page, reference):
    def pick(which, data):
        body = data if isinstance(data, bytes) else (json.dumps(data, sort_keys=True, indent=2)+"\n").encode()
        page.set_input_files("#cache-"+which, dict(name="private-source-label.json",
                                                    mimeType="application/json", buffer=body))

    page.locator("#inventory-cache").press("Enter")
    assert page.locator("#cache-title").evaluate("el => document.activeElement === el")
    report = dict(schema="cerebro-eeg-cache-recovery-v1",
                  scope="Recording inputs only. No training, scoring, eligibility or transfer approval.",
                  groups=dict(source=dict(expected=327, verified=24, missing=303, rejected=0, packed=0,
                                          manifestSha256=reference["studies"]["phys"]["indexSha256"])),
                  pilot=dict(archiveSha256="084df384caf4acb7847cadbd24f52a9b472440c65b81e1b4df221a01476ca8ba",
                             matchingReleaseFiles=24, absentFromCache=0, creditedToCache=0),
                  omitted=["graz", "cho"], completeInputs=[])
    out = page.locator("#cache-results")
    status = page.locator("#cache-status")
    pick("current", report)
    status.get_by_text("Read one inventory.").wait_for()
    assert "24 / 327" in out.inner_text() and "303" in out.inner_text()
    assert out.get_by_text("Not supplied", exact=True).count() == 2
    report["groups"]["source"].update(verified=0, missing=327)
    report["pilot"]["absentFromCache"] = 24
    pick("prior", report)
    status.get_by_text("Compared two inventories.").wait_for()
    assert out.get_by_text("+24", exact=True).count() == 1
    assert out.get_by_role("region", name="EEG cache verification counts").get_attribute("tabindex") == "0"
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert "private-source-label" not in out.inner_text()
    pick("prior", dict(report, private="do-not-display"))
    status.get_by_text("Cannot verify", exact=False).wait_for()
    assert not out.inner_text() and "do-not-display" not in page.locator("main").inner_text()
    page.locator("#cache-clear").press("Enter")
    assert page.locator("#cache-current").evaluate("el => !el.files.length && document.activeElement === el")
    assert page.locator("#cache-prior").evaluate("el => !el.files.length")
    # Clearing a slow file must also discard the eventual completion.
    page.evaluate("""() => {
      const file = document.querySelector('#cache-current');
      const original = Blob.prototype.arrayBuffer;
      window.readLater = new Promise(resolve => {window.finishReading = resolve;});
      Blob.prototype.arrayBuffer = async function() {
        await window.readLater;
        Blob.prototype.arrayBuffer = original;
        return original.call(this);
      };
    }""")
    pick("current", report)
    status.get_by_text("Reading local", exact=False).wait_for()
    page.locator("#cache-clear").press("Enter")
    page.evaluate("async () => {window.finishReading(); await window.readLater;}")
    page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
    assert not status.inner_text() and not out.inner_text()


def check(page, origin):
    page.goto(origin+"app/#research-labs")
    page.locator('.page-head a[href="#research-labs/study-inventory"]').click()
    page.locator("#inventory-filter").wait_for()
    rows = page.locator("#inventory-rows tbody tr")
    assert rows.count() == 24
    assert "82,447,308" in page.locator("main").inner_text()
    signal = page.locator("#inventory-signal")
    stats = page.locator("#inventory-signal-stats")
    assert "1,780,056,064" in stats.inner_text()
    signal.select_option("cork")
    assert "1,091,174,400" in stats.inner_text()
    signal.select_option("chb")
    assert "2,121,078,784" in stats.inner_text()
    assert stats.locator("table").nth(1).locator("tbody tr").first.locator("td").all_text_contents() == [
        "Recordings", "213", "260", "473"]
    assert stats.locator('a[href="#research-labs/event-review"]').count() == 1
    assert "withheld" in stats.inner_text()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    signal.select_option("telemetry")
    assert "272,676,000" in stats.inner_text() and "136,338,000" in stats.inner_text()
    assert stats.locator('a[href="#research-labs/sleep-validation"]').count() == 1
    page.locator("#input-accounting summary").press("Enter")
    assert "5,439,499,424" in page.locator("#input-totals").inner_text()
    assert "136,338,000" in page.locator("#input-deduction").inner_text()
    assert page.locator("#input-contributions progress").count()==5
    with page.expect_download() as full_count:
        page.locator("#input-json").press("Enter")
    assert full_count.value.path().read_bytes() == Path("docs/EEG-INPUT-COUNTS-WITH-TELEMETRY.json").read_bytes()
    page.locator('[data-input-scope][value="telemetry"]').press("Space")
    assert "136,338,000" not in page.locator("#input-deduction").inner_text()
    assert "5,166,823,424" in page.locator("#input-totals").inner_text()
    assert page.locator("#input-contributions progress").count()==4
    for scope in ("physionet","cork"):
        page.locator(f'[data-input-scope][value="{scope}"]').press("Space")
    with page.expect_download() as selected:
        page.locator("#input-json").press("Enter")
    counts=json.loads(selected.value.path().read_text())
    assert counts["includedValues"]==2295592960 and counts["chb"]["includedFiles"]==227
    assert counts["totalPeople"] is None and counts["repeatedValues"]==316774400
    for scope in ("benchmark","extension"):
        page.locator(f'[data-input-scope][value="{scope}"]').press("Space")
    assert page.locator("#input-json").is_disabled()
    page.locator("#input-all").press("Enter")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    page.locator("#input-accounting summary").press("Enter")
    signal.select_option("physionet")
    for kind, n in (("mouse",4), ("phantom",1), ("human",19), ("metadata",3), ("checked",5)):
        page.select_option("#inventory-filter",kind)
        assert rows.count() == n
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert page.locator("#inventory-rows .table-wrap").evaluate("e => e.scrollWidth <= e.clientWidth + 1")
    assert page.locator("#inventory-rows a[target=_blank]").count() >= 5
    assert page.locator('#inventory-rows [data-reuse="paired"]').is_visible()
    page.locator('#inventory-rows [data-reuse="paired"]').press("Enter")
    assert page.locator("#inventory-source-filter").input_value() == "paired"
    assert page.locator("#inventory-source-filter:focus").count() == 1
    analyses = page.locator("#inventory-analysis-list [data-analysis]")
    assert analyses.count() == 4
    assert "33.52%" in page.locator('[data-analysis="repeatability"]').inner_text()
    forecasts = page.locator('[data-analysis="forecast"]')
    assert "16.16%" in forecasts.inner_text() and "withheld scans" in forecasts.inner_text()
    assert forecasts.locator('a[href="#research-labs/state-replay"]').count() == 1
    page.select_option("#inventory-source-filter", "all")
    assert analyses.count() == 19
    page.locator("#inventory-query").fill("CHB-MIT")
    assert analyses.count() == 3
    assert "556" in page.locator('[data-analysis="age"]').inner_text()
    page.locator("#inventory-query").fill("<img src=x>")
    assert page.locator("#inventory-empty").is_visible()
    assert page.locator("#inventory-catalog img").count() == 0
    page.locator("#inventory-empty button").click()
    assert analyses.count() == 19
    assert page.locator('[data-analysis="routing"] a[href="#research-labs/signal-audit"]').count() == 1
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    page.locator('[data-inventory-panel="workflows"]').press("Space")
    for status,n in (("blocked",1),("synthetic",12),("local",9)):
        page.select_option("#inventory-workflow-filter",status)
        assert page.locator("#inventory-workflow-list article").count() == n
        assert page.locator(f'#inventory-workflow-list [data-workflow="{status}"]').count() == n
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    page.locator('[data-inventory-panel="studies"]').click()
    assert rows.count() == 24
    page.locator("#inventory-query").fill("HNR")
    assert rows.count() == 1 and "3,827" in rows.inner_text()
    assert page.locator('#inventory-rows a[href="#research-labs/longitudinal-review"]').count() == 1
    with page.expect_download() as file:
        page.click("#inventory-export")
    data = json.loads(file.value.path().read_text())
    assert "query" not in data and "filter" not in data
    assert data["inputCounts"]["includedValues"]==5439499424
    assert data["inputCounts"]["sleep"]["excludedEogValues"]==136338000
    assert len(data["analyses"]) == 19 and len(data["workflows"]) == 22
    assert all("counts" not in row for row in data["workflows"])
    page.locator("#inventory-query").fill("")
    page.select_option("#inventory-filter", "checked")
    page.locator("#encoder-folds summary").click()
    assert page.locator("#encoder-folds tbody tr").count() == 5
    assert "267 left" in page.locator("#encoder-folds").inner_text()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    page.locator("#encoder-folds summary").click()
    comparison_rows = page.locator("#encoder-comparison tbody tr")
    assert comparison_rows.count() == 3
    assert comparison_rows.nth(1).locator("td").all_text_contents()[1:] == ["64.71%", "51.33%", "50.60%", "-0.73"]
    page.locator("#encoder-lineage summary").click()
    assert "3dffa24" in page.locator("#encoder-lineage").inner_text()
    with page.expect_download() as comparison_file:
        page.click("#encoder-compare-export")
    comparison = json.loads(comparison_file.value.path().read_text())
    assert comparison["referenceMatches"] == {"transfer":False, "cho":False}
    page.click("#encoder-ref-check")
    page.locator('#encoder-ref-files [data-recovered="3"]').wait_for()
    assert "All four files match" in page.locator("#encoder-ref-status").inner_text()
    for i, (pub, key) in enumerate((("workbench","transfer"), ("workbench","cho"), ("main","transfer"), ("main","cho"))):
        with page.expect_download() as exported:
            page.locator(f'#encoder-ref-files [data-recovered="{i}"]').click()
        assert sha256(exported.value.path().read_bytes()).hexdigest() == comparison["runs"][pub]["referenceSha256"][key]
    assert len(comparison["runs"]) == 2 and "joint" in comparison["runs"]["workbench"]
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    linked_inspection(page)
    replay = data["encoderReplay"]
    assert "NumPy" in page.locator("#replay-snapshot").inner_text()
    recovery = dict(schema="cerbro-recovery-v1", savedEpochs=35, partialFits=2,
                    remainingEpochs=725, absentFits=17,
                    completed=dict(schema="cerbro-fit-audit-v1", protocol=replay["protocol"],
                                   complete=False, expected=100, verified=dict(pre=41, post=40),
                                   pairedByFold=[10, 10, 7, 3, 10]))
    for body, msg in [(replay, "Local report"), (recovery, "725 training epochs remain"), (dict(replay, protocol="invalid"), "Choose a valid")]:
        page.set_input_files("#replay-file", dict(name="local.json", mimeType="application/json",
                                                  buffer=json.dumps(body).encode()))
        page.locator("#replay-status").get_by_text(msg, exact=False).wait_for()
    assert len(data["studies"]) == 24 and data["mouseTotals"]["windows"] == 15844243
    with page.expect_download() as file:
        page.click("#inventory-reference")
    ref = file.value.path()
    assert json.loads(ref.read_text()) == data["audit"]
    page.set_input_files("#inventory-file", ref)
    page.get_by_text("5 of 5 study reports match", exact=False).wait_for()
    page.click("#inventory-clear")
    assert not page.locator("#inventory-status").inner_text()
    restored_cache(page, data["audit"])
    report = data["audit"]
    report["studies"]["phys"]["indexSha256"] = "<img src=x onerror=alert(1)>"
    del report["studies"]["cho"]
    for payload, msg in ((json.dumps(report).encode(),"3 of 5"),(b"{" , "Choose a valid"),(b" "*16385, "Choose a valid")):
        page.set_input_files("#inventory-file", dict(name="test.json", mimeType="application/json", buffer=payload))
        page.locator("#inventory-status").get_by_text(msg,exact=False).wait_for()
        assert not page.locator("#inventory-status img").count()
    page.locator('#inventory-rows a[href="#research-labs/motor-imagery"]').click()
    until(page, "!document.querySelector('#inventory-filter') && location.hash.endsWith('motor-imagery')")


web = Path(__file__).resolve().parents[1] / "web"
with ThreadingHTTPServer(("127.0.0.1",4701),partial(Quiet,directory=web)) as server:
    Thread(target=server.serve_forever,daemon=True).start()
    origin = "http://127.0.0.1:4701/"
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"), args=["--no-sandbox","--disable-gpu","--disable-dev-shm-usage","--renderer-process-limit=1"])
            for width in (1440,390):
                page = browser.new_page(viewport=dict(width=width,height=940), service_workers="block")
                errors = []
                page.on("pageerror", lambda exc: errors.append(str(exc)))

                def guard(route):
                    if route.request.method == "GET" and route.request.url.startswith(origin):
                        route.continue_()
                    else:
                        errors.append("Unexpected request")
                        route.abort()

                page.route("**/*",guard)
                page.set_default_timeout(45000)
                check(page,origin)
                assert not errors,errors
                page.close()
                print(width,"verified",flush=True)
            browser.close()
    finally:
        server.shutdown()
