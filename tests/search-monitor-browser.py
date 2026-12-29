"""Check monitor notifications and persistence with injected source responses and disposable profiles."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread

from browser_wait import until
from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
ROUTE = "app/#library/monitor"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


# Exercise the two production connectors without contacting either service.
RESPONSES = """
(() => {
  const localFetch = window.fetch.bind(window);
  window.calls = [];
  window.passNumber = 0;
  const make = body => new Response(JSON.stringify(body),{headers:{'Content-Type':'application/json'}});
  const article = (id,title) => ({source:'MED',id:String(id),title,pubYear:'2025'});
  window.fetch = async (input,init) => {
    const url = new URL(input.url || input,location.href);
    if (url.origin === location.origin) return localFetch(input,init);
    const params = url.searchParams;
    const round = window.passNumber;
    if (url.hostname === 'www.ebi.ac.uk' && params.get('query') === '(GENERATED SCREENING)' &&
        params.get('pageSize') === '20' && params.get('cursorMark') === '*') {
      window.calls.push('literature');
      if (round === 4) await new Promise(resolve => {window.releasePage = resolve;});
      const result = round === 1 ? [article(11,'First'),article(12,'No longer matched')] :
        [article(11,'Updated title'),article(13,'Recent title')];
      return make({hitCount:round === 3 ? 3 : result.length,resultList:{result}});
    }
    if (url.hostname === 'clinicaltrials.gov' && params.get('query.term') === 'GENERATED SCREENING' &&
        params.get('pageSize') === '20') {
      window.calls.push('registry');
      return make({totalCount:1,studies:[{protocolSection:{
        identificationModule:{nctId:'NCT12345678',briefTitle:'<img id="unexpected">Generated trial'},
        statusModule:{overallStatus:round === 1 ? 'RECRUITING' : 'WITHDRAWN'}
      }}]});
    }
    window.calls.push('unexpected');
    throw Error('Unexpected source');
  };
})();
"""

SEED = """
async () => {
  const {store} = await import('./js/store.mjs');
  return store.update(p => {
    p.searches = [{id:'fixture', query:'GENERATED SCREENING', sources:['ctgov','europepmc'],
      opts:{since:'',openOnly:false,sort:'relevance'}, knownKeys:['MED:888'], lastCount:1,
      lastRun:'2026-01-01T00:00:00.000Z'}];
    p.screening = {'MED:12':{decision:'include'}};
    p.identified = {manual:{totals:{EuropePMC:1}}};
  });
}
"""

BOUNDARY = """
async () => {
  const {store} = await import('./js/store.mjs');
  const {projectFingerprint, projectForSync} = await import('./js/sync-project.mjs');
  return [await projectFingerprint(store.project),Object.hasOwn(projectForSync(store.project),'searchMonitoring')];
}
"""


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert page.locator("main").evaluate("el => el.scrollWidth <= el.clientWidth + 1")


def exercise(page, origin):
    page.add_init_script(script=RESPONSES)
    page.goto(origin + ROUTE)
    get = lambda name: page.locator("#monitor-" + name)
    expect(page.locator("main h1")).to_have_text("Saved search monitor")
    expect(get("empty")).to_contain_text("No supported searches saved")
    expect(get("refresh")).to_be_hidden()
    assert page.evaluate("window.calls") == []
    assert page.evaluate(SEED)
    before = page.evaluate(BOUNDARY)
    assert before[1] is False
    page.reload()
    expect(get("search")).to_have_value("fixture")
    expect(get("query")).to_have_text("GENERATED SCREENING")
    expect(get("definition")).to_contain_text("Europe PMC, ClinicalTrials.gov")
    expect(get("clear")).to_be_disabled()
    assert page.evaluate("window.calls") == []
    fits(page)

    def refresh(round_number, expected):
        page.evaluate("n => { window.passNumber = n; }", round_number)
        get("refresh").press("Enter")
        expect(get("status")).to_contain_text(expected)
        expect(get("refresh")).to_be_enabled()
        assert page.evaluate("window.calls") == ["literature", "registry"] * round_number

    refresh(1, "0 new notifications")
    expect(get("coverage").locator("tbody tr")).to_have_count(2)
    expect(get("coverage")).to_contain_text("Complete response")
    expect(get("ack")).to_be_disabled()
    refresh(2, "4 new notifications")
    expect(get("count")).to_contain_text("4 unread")
    for kind in ("absent", "withdrawn", "new", "changed"):
        expect(get("notifications").locator('[data-monitor-kind="' + kind + '"]')).to_have_count(1)
    trial = get("notifications").locator('[data-monitor-kind="withdrawn"]')
    expect(trial).to_contain_text("RECRUITING → WITHDRAWN")
    expect(trial.locator("h3 a")).to_have_attribute("href","https://clinicaltrials.gov/study/NCT12345678")
    expect(page.locator("#unexpected")).to_have_count(0)
    expect(trial).to_contain_text('<img id="unexpected">Generated trial')
    fits(page)

    refresh(3, "1 of 2 sources supplied usable results")
    expect(get("coverage")).to_contain_text("Missing rows or pagination gap")
    expect(get("count")).to_contain_text("4 unread")
    assert page.evaluate(BOUNDARY) == before

    # Stop while the first source request is pending. No registry request or comparison follows.
    page.evaluate("window.passNumber = 4")
    get("refresh").press("Enter")
    until(page, "typeof window.releasePage === 'function'", timeout=120000)
    get("cancel").press("Enter")
    page.evaluate("window.releasePage()")
    expect(get("status")).to_contain_text("Results discarded")
    expect(get("coverage")).to_contain_text("Missing rows or pagination gap")
    expect(get("count")).to_contain_text("4 unread")
    assert page.evaluate("window.calls") == ["literature", "registry"] * 3 + ["literature"]

    page.reload()
    expect(get("count")).to_contain_text("4 unread")
    get("filter").select_option("unread")
    get("ack").press("Enter")
    expect(get("status")).to_contain_text("Notifications marked as read")
    expect(get("count")).to_contain_text("0 unread")
    expect(get("notifications").locator("article")).to_have_count(0)
    assert page.evaluate("window.calls") == []
    page.reload()
    expect(get("count")).to_contain_text("0 unread")
    expect(get("notifications").locator("article")).to_have_count(4)
    get("clear").press("Enter")
    page.locator("#dialog [data-ok]").press("Enter")
    expect(get("status")).to_contain_text("Comparison cleared")
    expect(get("clear")).to_be_disabled()
    expect(get("coverage")).to_contain_text("No local comparison yet")
    expect(get("search")).to_have_value("fixture")
    assert page.evaluate(BOUNDARY) == before
    assert page.evaluate("window.calls") == []
    fits(page)


with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=ROOT / "web")) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}/"
    try:
        with sync_playwright() as tool:
            browser = tool.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
            expect.set_options(timeout=120000)
            for width in (1440, 375):
                page = browser.new_page(viewport={"width":width,"height":920}, service_workers="block")
                page.set_default_timeout(120000)
                errors, blocked = [], []
                page.on("pageerror", lambda error: errors.append(str(error)))

                def local_only(route):
                    if route.request.method == "GET" and route.request.url.startswith(origin):
                        route.continue_()
                    else:
                        blocked.append(True)
                        route.abort()

                page.context.route("**/*", local_only)
                exercise(page, origin)
                assert not blocked and not errors
                page.close()
                print(width, "saved search notification checks passed", flush=True)
            browser.close()
    finally:
        server.shutdown()
