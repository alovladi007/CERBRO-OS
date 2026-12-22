"""Run the live calibration view and optionally an offline preview, with external requests blocked."""
import json
import os
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def check(pw, origin, width, standalone):
    with pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                            args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"]) as browser:
        page = browser.new_page(viewport={"width": width, "height": 990}, service_workers="block",
                                color_scheme="light" if width > 500 else "dark")
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin) else r.abort())
        page.goto(origin if standalone else origin+"app/#research-labs")
        if not standalone:
            page.get_by_role("link", name="Explore calibration").click()
        page.locator("#gb-plot").wait_for()
        assert "71.89%" in page.locator("#gb-head").inner_text()
        if os.getenv("CAPTURE") and standalone:
            page.screenshot(path=os.environ["CAPTURE"]+str(width)+".png")
        total = page.evaluate("""() => {
          let count=0;
          const [windowField,band,day,plan]=['window','band','view','plan'].map(k=>document.querySelector('#gb-'+k));
          for(const w of windowField.options) for(const b of band.options)
            for(const d of day.options) for(const p of plan.options) {
              windowField.value=w.value;band.value=b.value;day.value=d.value;plan.value=p.value;
              plan.dispatchEvent(new Event('change'));
              if(document.querySelectorAll('.gb-row').length!==6 || document.querySelectorAll('#gb-table tbody tr').length!==6 ||
                /NaN|undefined/.test(document.querySelector('#gb-head').textContent)) throw Error('Incomplete view');
              count++;
            }
          return count;
        }""")
        assert total == 144 and page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
        page.click("#gb-reset")
        assert "70.03%" in page.locator("#gb-comparison").inner_text()
        page.select_option("#gb-contrast", "size")
        assert "+2.40 pp" in page.locator("#gb-comparison").inner_text()
        page.select_option("#gb-period", "pre")
        assert "-0.18 pp" in page.locator("#gb-comparison").inner_text()
        with page.expect_download() as matched:
            page.click("#gb-matched-export")
        assert json.loads(matched.value.path().read_text())["fits"] == 13500
        for key, text in [("End", "+5.37 pp"), ("Home", "-1.42 pp")]:
            page.locator("#gb-mix").press(key)
            assert text in page.locator("#gb-effect .metric").last.inner_text()
        for name in ("csv", "json"):
            with page.expect_download() as event:
                page.click("#gb-"+name)
            path = event.value.path()
            if name == "csv":
                assert len(path.read_text().splitlines()) == 145
            else:
                assert json.loads(path.read_bytes())["totals"]["retained"] == 5267
        page.get_by_text("Verify a local analysis", exact=True).click()
        page.set_input_files("#gb-file", path)
        page.locator("#gb-status").get_by_text("estimates match", exact=False).wait_for()
        for body, msg in [(b'{"test":"<img>"}', "differs"), (b" "*262144, "Choose a valid")]:
            page.set_input_files("#gb-file", dict(name="study.json", mimeType="application/json", buffer=body))
            page.locator("#gb-status").get_by_text(msg, exact=False).wait_for()
            assert page.locator("#gb-status img").count() == 0
        assert not errors, errors
        print("Passed", "preview" if standalone else "app", width, flush=True)


web = Path(__file__).resolve().parents[1]/"web"
with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=web)) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    for w in (390, 1280):
        if len(sys.argv) > 1:
            check(pw, Path(sys.argv[1]).resolve().as_uri(), w, True)
        check(pw, f"http://127.0.0.1:{server.server_port}/", w, False)
    server.shutdown()
