"""Exercise the new browser flows with no network data or credentials."""
from browser_wait import until
from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from pathlib import Path
from tempfile import TemporaryDirectory
import os, json
with TemporaryDirectory() as tmp, sync_playwright() as pw:
    folder=Path(tmp); web=Path(__file__).resolve().parents[1]/"web"
    (folder/"app").symlink_to(web/"app",target_is_directory=True)
    (folder/"lib").symlink_to(web/"lib",target_is_directory=True)
    (folder/"test.html").write_text("""<main></main><div id="toasts"></div><script type="module">
    import {store} from './app/js/store.mjs';
    await store.load();window.workspace=store;
    const [route,...params]=location.hash.slice(1).split('/');
    const mod=await import('./app/js/views/'+route+'.mjs');
    const view=mod.resolve?await mod.resolve(params):mod; // same hook as app/js/main.mjs
    view.render(document.querySelector('main'),{params});
    </script>""")
    server=ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory=folder))
    Thread(target=server.serve_forever,daemon=True).start()
    b=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"),args=["--no-sandbox"])
    try:
        page=b.new_page(accept_downloads=True)
        base=f"http://127.0.0.1:{server.server_port}/test.html"
        def go(route):
            page.goto("about:blank");page.goto(base+"#"+route)
            until(page, "!!window.workspace && document.querySelector('main').childElementCount>0")
        go("datasets")
        assert page.get_by_text("Brain Data Science Platform",exact=True).count()==1
        page.locator("#on-accession").fill("ds000001");page.locator("#on-version").fill("1.0.0")
        page.get_by_text("Prepare review candidate",exact=True).click()
        page.get_by_text("Review required.",exact=True).wait_for()
        with page.expect_download() as d:page.get_by_text("Export review candidate",exact=True).click()
        manifest=json.loads(Path(d.value.path()).read_text())
        assert manifest["status"]=="review-required" and manifest["sourceUrl"].endswith("/versions/1.0.0")
        page.locator("#on-version").fill("draft")
        page.get_by_text("Prepare review candidate",exact=True).click()
        assert page.locator("#on-export").is_disabled()
        go("research-labs")
        assert page.get_by_text("Open experiment",exact=True).count()==12
        go("research-labs/brainvision")
        assert "33 / 60" in page.locator("#bv-counts").inner_text()
        page.locator("#bv-choice").select_option("9")
        assert "34 / 60" in page.locator("#bv-counts").inner_text()
        with page.expect_download() as d:page.locator("#bv-download").click()
        plan=json.loads(Path(d.value.path()).read_text())
        assert plan["tasks"]==["memory","music"] and plan["status"]=="review-required"
        report=dict(schema="cerbro-brainvision-result-v1",plan=plan,counts={"test":5},
                    primary=dict(informativePairs=2,accuracy=0.7,bootstrap95=[0.5,0.9],pairedTwoSidedP=0.5),
                    confusion={f"session{i}":[[4,1],[2,3]] for i in range(1,4)})
        def upload():
            page.locator("#bv-file").set_input_files(dict(name="aggregate.json",mimeType="application/json",
                                                          buffer=json.dumps(report).encode()))
        upload()
        page.locator("#bv-report table").wait_for()
        assert "70.0%" in page.locator("#bv-report").inner_text()
        assert "informative pairs" in page.locator("#bv-report").inner_text()
        report["counts"]["test"]=8
        upload()
        page.get_by_text("Invalid report or comparison mismatch.").wait_for()
        go("research-labs/human-eeg")
        for i, n in enumerate([35,8,6,10,8,29]):
            page.locator("#eeg-analysis").select_option(str(i))
            assert f"{n} participants." in page.locator("#eeg-panel").inner_text()
        assert "65.5%" in page.locator("#eeg-panel").text_content()
        with page.expect_download() as d:page.locator("#eeg-download").click()
        evidence=json.loads(Path(d.value.path()).read_text())
        assert evidence["files"]==80 and evidence["timingTests"]==15
        assert evidence["primary"]["confusion"]==[[16,19],[15,20]]
        go("research-labs/mouse-forecast")
        assert page.locator("#mouse-benchmark table").count() == 3
        assert page.locator("#frozen-study tbody tr").count() == 4
        page.locator("#mouse-variant").select_option("pooled")
        page.locator("#mouse-run").click()
        page.locator("#mouse-output svg").wait_for()
        until(page, "workspace.project.runs.some(r=>r.tool==='mouse-forecast-replay' && r.fullResultSha256.length===64)")
        with page.expect_download() as d:page.locator("#mouse-download").click()
        evidence=json.loads(Path(d.value.path()).read_text())
        assert evidence["holdout"]["sweeps"] == 1422
        assert evidence["holdout"]["modelSha256"] == evidence["reportSha256"]
        assert evidence["report"]["external"]["reportedIds"] == 11
        assert evidence["report"]["external"]["groups"] == 5
        assert len(evidence["report"]["exploratoryPooled"]["weights"][0]) == 39
        for lab in ["signal-reliability","multimodal","digital-twin","foundation","bci","epilepsy","sleep","pediatric","critical-care","degeneration","stroke","oncology"]:
            go("research-labs/"+lab)
            page.locator("#lab-challenge").select_option("2")
            page.get_by_text("Run synthetic experiment",exact=True).click()
            until(page, "!!window.workspace && workspace.project.runs.some("
                        f"r=>r.tool==={json.dumps('research-pilot-'+lab)} && r.fullResultSha256.length===64) && !workspace.dirty")
            assert page.locator("#lab-result table tr").count()>1
            with page.expect_download() as d:page.get_by_text("Export synthetic result",exact=True).click()
            data=json.loads(Path(d.value.path()).read_text())
            assert data["classification"]=="synthetic" and data["lab"]==lab and data["challenge"]==2
    finally:
        b.close();server.shutdown()
print("Research ecosystem browser checks passed")
