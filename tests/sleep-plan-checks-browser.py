"""Local overview and cross-cohort checks using a fresh generated project."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

WEB = Path(__file__).resolve().parents[1] / "web"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def check_sleep(page, origin):
    requested, failures = set(), []

    def loopback(route):
        if route.request.url.startswith(origin) and route.request.method == "GET":
            requested.add(urlsplit(route.request.url).path)
            route.continue_()
        else:
            failures.append("unexpected request")
            route.abort()

    page.on("pageerror", lambda exc: failures.append(str(exc)))
    page.route("**/*", loopback)
    home = origin + "app/#overview"
    queue = page.locator("#overview-sleep")
    deep = queue.locator('a[href^="#research-labs/sleep-review/"]')
    page.goto(home)
    expect(queue).to_contain_text("0 open · 0 checked")
    assets = {"/lib/sleep-plan-checks.mjs", "/lib/sleep-evidence.mjs",
              "/lib/sleep-telemetry-evidence.mjs"}
    assert not assets.intersection(requested)

    def save():
        page.locator('#main a[href="#research-labs/sleep-review"]').press("Enter")
        expect(page.locator("#sr-save")).to_be_enabled()
        expect(page.locator("#sr-cohort")).to_have_value("telemetry")
        page.locator("#sr-save").press("Enter")
        expect(page.locator("#sr-status")).to_contain_text("Queued in this project")
        page.goto(home)
        expect(queue).to_contain_text("1 open · 0 checked")
        expect(deep).to_have_count(1)
        expect(deep).to_contain_text("Sleep Telemetry · Awaiting review")

    save()
    assert assets <= requested
    deep.press("Enter")
    expect(page.locator("#sr-status")).to_contain_text("Calculated from 25 published counts")
    assert page.evaluate("""async () => {
      const {store} = await import('./js/store.mjs');
      return store.update(p => p.protocols.push({id:'generated', version:1, template:'generic',
        title:'Review counts', question:'How many rated epochs?'}));
    }""")
    page.goto(home + "/plan")
    page.locator("#sp-source").select_option(label="Sleep Cassette")
    page.locator("#sp-protocol").press("ArrowDown")
    expect(page.locator("#sp-freeze")).to_be_enabled()
    page.locator("#sp-freeze").press("Enter")
    page.locator("#sp-run").press("ArrowDown")
    page.locator("#sp-attest").press("Space")
    page.locator("#sp-link").press("Enter")
    expect(page.locator("#sp-status")).to_contain_text("different cohort")
    expect(page.locator("#sp-run")).to_be_visible()
    expect(page.locator("#sp-linked")).to_have_count(0)

    # A newer damaged decision claims the same review. Do not retain a
    # checked count, show its free text, or deep-link through this copy.
    assert page.evaluate("""async () => {
      const {store} = await import('./js/store.mjs');
      return store.update(p => {
        const row = structuredClone(p.runs[0]);
        row.id = crypto.randomUUID();
        row.result.state = 'checked';
        row.result.study = 'Hidden fixture label';
        p.runs.unshift(row);
      });
    }""")
    page.goto(home)
    expect(queue).to_contain_text("Needs verification")
    page.reload()
    expect(queue).to_contain_text("1 open · 0 checked")
    expect(queue).to_contain_text("1 saved sleep record needs verification")
    expect(queue).to_contain_text("Sleep Telemetry · Needs verification")
    expect(deep).to_have_count(0)
    expect(queue.locator('a[href="#library/runs"]').first).to_be_visible()
    assert "Hidden fixture label" not in queue.inner_text()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    save()
    expect(queue).to_contain_text("1 saved sleep record needs verification")
    assert not failures, failures


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=WEB)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as tool:
                browser = tool.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                    args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
                expect.set_options(timeout=120000)
                for width in (1440, 390):
                    page = browser.new_page(viewport={"width": width, "height": 940},
                                            service_workers="block")
                    page.set_default_timeout(120000)
                    check_sleep(page, f"http://127.0.0.1:{server.server_port}/")
                    page.close()
                    print(width, "verified", flush=True)
                browser.close()
        finally:
            server.shutdown()
