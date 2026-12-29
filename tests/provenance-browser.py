"""UI-level provenance regression test using synthetic data exclusively."""
from browser_wait import until
from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import os

with TemporaryDirectory() as tmp, sync_playwright() as pw:
    folder = Path(tmp)
    web = Path(__file__).resolve().parents[1] / "web"
    (folder / "app").symlink_to(web / "app", target_is_directory=True)
    (folder / "lib").symlink_to(web / "lib", target_is_directory=True)
    (folder / "test.html").write_text("""<main></main><div id="toasts"></div><script type="module">
    import {store} from './app/js/store.mjs';
    import {setDataObject,syntheticCohort} from './app/js/views/lab.mjs';
    await store.load(); window.workspace=store;
    await setDataObject(syntheticCohort());
    const {render}=await import('./app/js/views/lab/'+location.hash.slice(1)+'.mjs');
    render(document.querySelector('main'));
    </script>""")
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=folder))
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"), args=["--no-sandbox"])
    try:
        page = browser.new_page()
        base = f"http://127.0.0.1:{server.server_port}/test.html"
        def go(route):
            page.goto("about:blank")
            page.goto(base+"#"+route)
            until(page, "!!window.workspace && document.querySelector('main').childElementCount > 0")
        def check(*tools):
            until(page, f"!!window.workspace && {json.dumps(tools)}.every(t=>workspace.project.runs.some("
                        "r=>r.tool===t && r.provenanceSchema==='cerebro-provenance-v2' && "
                        "r.inputSha256.length===64 && r.resultSha256.length===64)) && !workspace.dirty")
        go("cohort")
        check("cohort-profile","cohort-descriptives","cohort-correlation-matrix")
        assert page.evaluate("workspace.project.runs.filter(r=>r.tool.startsWith('cohort-')).every(r=>r.input.omitted && r.fullResultSha256.length===64)")
        go("oncology")
        page.get_by_text("Trial design", exact=True).click()
        page.get_by_text("Compute boundaries", exact=True).click()
        page.locator("#bci").click()
        check("boin-boundaries","exact-binomial-interval")
        page.get_by_text("RECIST 1.1", exact=True).click()
        page.get_by_text("Assess", exact=True).click()
        check("recist-assessment")
        assert page.evaluate("workspace.project.runs.find(r=>r.tool==='recist-assessment').input.omitted !== undefined")
        go("meta")
        page.locator("details summary").click()
        for name,value in {"m1":"5","s1":"1","n1":"10","m2":"4","s2":"1","n2":"10","label":"Synthetic"}.items():
            page.locator("#conv-smd [name="+name+"]").fill(value)
        page.locator("#conv-smd button").click()
        for name,value in {"a":"3","b":"7","c":"4","d":"6","label":"Synthetic"}.items():
            page.locator("#conv-2x2 [name="+name+"]").fill(value)
        page.locator("#conv-2x2 button").click()
        check("meta-analysis","meta-hedges-g","meta-two-by-two")
    finally:
        browser.close()
        server.shutdown()
print("Scientific provenance browser checks passed")
