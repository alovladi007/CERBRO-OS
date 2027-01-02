"""Regression for both root hosting and GitHub Pages-style project subpaths.

All pages render from local source; no external services are queried.
Optionally save a preview of the synthetic research workspace.
"""
import os
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from tempfile import TemporaryDirectory
from threading import Thread
from browser_wait import until
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = os.getenv("CEREBRO_PREVIEW_DIR")

class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

with TemporaryDirectory() as tmp, sync_playwright() as pw:
    # Reproduce project Pages publishing from the repository root without
    # making the source tree or private Git metadata available.
    folder = Path(tmp)
    for item in (ROOT / "web").iterdir():
        (folder / item.name).symlink_to(item, target_is_directory=item.is_dir())
    project = folder / "CERBRO-OS"
    project.mkdir()
    (project / "web").symlink_to(ROOT / "web", target_is_directory=True)
    (project / "index.html").symlink_to(ROOT / "index.html")
    server = ThreadingHTTPServer(("127.0.0.1", 4701), partial(QuietHandler, directory=folder))
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"), args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
    origin = "http://127.0.0.1:4701"
    try:
        for prefix in ("", "/CERBRO-OS/web"):
            print(prefix or "/", "opening", flush=True)
            context = browser.new_context(viewport={"width": 1440, "height": 960}, color_scheme="light")
            page = context.new_page()
            page.set_default_timeout(90_000)
            errors = []
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(origin+"/") else route.abort())
            page.goto(origin + ("/CERBRO-OS/" if prefix else "/"))
            page.wait_for_url(origin + prefix + "/")
            page.locator("h1").wait_for()
            page.evaluate("document.fonts.ready")
            # The tour now swaps sources on the same image for both themes.
            page.locator("#workspace").scroll_into_view_if_needed()
            for theme in ("dark", "light"):
                if page.locator("html").get_attribute("data-theme") != theme:
                    page.locator("#mode").click()
                suffix = "-dark" if theme == "dark" else ""
                page.locator("#workspace").scroll_into_view_if_needed()
                until(page, f"""(() => {{
                  const image = document.querySelector('#workspace');
                  return image.complete && image.naturalWidth > 0 &&
                         image.currentSrc.endsWith('/screen-evidence{suffix}.png');
                }})()""")
            assert page.locator("#footer .link-group").count() == 3
            assert page.locator("#footer a", has_text="Dashboard").get_attribute("href") == "app/#overview"
            page.locator("#home").scroll_into_view_if_needed()
            page.locator("#autoplay").click()
            assert page.locator("#autoplay").get_attribute("aria-label") == "Play slideshow"
            page.locator("#autoplay").click()
            assert page.locator("#autoplay").get_attribute("aria-label") == "Pause slideshow"
            assert page.evaluate("getComputedStyle(document.body).fontFamily.toLowerCase().includes('inter')")
            assert page.evaluate("Array.from(document.querySelectorAll('link[rel=stylesheet]')).every(x=>x.sheet)")
            if prefix and OUT:
                page.screenshot(path=str(Path(OUT) / "CERBRO-OS-Landing.png"))
            assert page.locator("#studies article").count() == 3
            assert page.locator("#studies article a").evaluate_all("items => items.map(i => i.href)") == [
                origin + prefix + "/app/#research-labs/" + route for route in
                ("signal-audit", "sleep-transitions", "connectome-contrasts")]
            for width in (390, 1440):
                page.set_viewport_size({"width": width, "height": 960})
                assert page.locator("#studies").evaluate("s=>s.scrollWidth<=s.clientWidth+1")
                assert page.locator("#studies article").evaluate_all(
                    "cards => cards.every(c=>c.scrollWidth<=c.clientWidth+1)")
            page.get_by_role("link", name="Open workspace", exact=True).first.click()
            page.wait_for_url(origin + prefix + "/app/**")
            page.locator('[data-nav="research-labs"]').wait_for()
            page.locator('[data-nav="research-labs"]').click()
            page.get_by_text("Open experiment", exact=True).first.wait_for()
            assert page.get_by_text("Open experiment", exact=True).count() == 12
            # Ensure actual project-scoped model registry and manifest resolve.
            assert page.evaluate("async () => (await fetch(new URL('../models/registry.json',location.href))).ok")
            # Scope caches, and ensure service-worker installation does not remove
            # the unrelated application's cache.
            page.evaluate("async () => {await caches.open('unrelated-app-test');}")
            until(page, "navigator.serviceWorker.controller !== null", timeout=120_000)
            assert page.evaluate("async () => (await caches.keys()).includes('unrelated-app-test')")
            assert page.evaluate("navigator.serviceWorker.controller.scriptURL") == origin + prefix + "/sw.js"
            if prefix and OUT:
                page.screenshot(path=str(Path(OUT) / "CERBRO-OS-Research-Labs.png"), full_page=True)
            page.get_by_text("Open experiment", exact=True).first.click()
            page.get_by_text("Run synthetic experiment", exact=True).click()
            page.locator("#lab-result table").wait_for()
            if prefix and OUT:
                page.screenshot(path=str(Path(OUT) / "CERBRO-OS-Synthetic-Experiment.png"), full_page=True)
            context.set_offline(True)
            page.reload(wait_until="domcontentloaded")
            page.get_by_text("Run synthetic experiment", exact=True).wait_for()
            page.goto(origin+prefix+'/app/#research-labs/human-eeg')
            page.locator('#eeg-panel svg').wait_for()
            page.reload(wait_until='domcontentloaded')
            page.locator('#eeg-panel svg').wait_for()
            for path, selector in (("library/notebook", "#notebook-title"), ("library/monitor", "#monitor-review"),
                                   ("library/exchange", "#ref-exchange"), ("protocols/new", "#pf"),
                                   ("overview/plan", "#sp-source"), ("overview/operations", "#pr-published"), ("overview/observation", "#ro-setup"), ("device-qualification", "#dq-registration"),
                                   ("phantom-shift", "#main h1")):
                page.goto(origin+prefix+"/app/#"+path)
                page.locator(selector).wait_for()
                page.reload(wait_until="domcontentloaded")
                page.locator(selector).wait_for()
                assert "This view failed to load" not in page.locator("#main").inner_text()
            # Each new study must survive a fresh navigation with no network.
            for study, selector in (("eeg-transfer", "#transfer-arm"),
                                    ("cross-task", "#ct-task"),
                                    ("connectome", "#fc-atlas-map canvas"),
                                    ("event-review", "#ev-file"),
                                    ("state-replay", "#st-result"),
                                    ("continuity-review", "#ct-file"),
                                    ("vascular-review", "#vascular-manifest"),
                                    ("oncology-review", "#or-manifest"),
                                    ("pediatric-review", "#pd-file"),
                                    ("longitudinal-review", "#lr-results"),
                                    ("signal-audit", "#signal-audit-summary"),
                                    ("routing-native", "#rn-export"),
                                    ("sleep-routing", "#sn-export"),
                                    ("epi-phantom", "#epi-export"),
                                    ("neonatal-agreement", "#na-export"),
                                    ("aneurysm-review", "#an-export"),
                                    ("ivygap-agreement", "#ia-export"),
                                    ("dallas-forecast", "#dallas-export"),
                                    ("camri-validation", "#camri-export"),
                                    ("cork-continuity", "#cork-export"),
                                    ("session-review", "#session-manifest"), ("mri-review", "#mq-file"),
                                    ("paired-followup", "#followup-file"), ("reproduce", "#pc-save"),
                                    ("imagery-calibration", "#ic-export"),
                                    ("sleep-stage-mix", "#sm-export"), ("sleep-review-budget", "#budget-export"),
                                    ("sleep-review", "#sr-results"),
                                    ("sleep-transitions", "#st-review"),
                                    ("connectome-contrasts", "#cc-export"),
                                    ("masked-residual", "#mr-export"),
                                    ("chb-enrichment", "#ce-export"),
                                    ("sleep-validation", "#sleep-method")):
                print(prefix or "/", "offline study", study, flush=True)
                page.goto(origin+prefix+"/app/#research-labs/"+study)
                page.locator(selector).wait_for()
                page.reload(wait_until="domcontentloaded")
                page.locator(selector).wait_for()
            page.locator("#sleep-method").select_option("combined")
            assert "70.2%" in page.locator("#sleep-metrics").inner_text()
            # Exercise the worker import chain, even when the app is offline.
            page.locator("#night-file").set_input_files([
                dict(name=f"sample{i}.edf", mimeType="application/octet-stream", buffer=bytes(n))
                for i, n in enumerate((3000, 800))])
            page.locator("#night-load").click()
            page.get_by_text("Checksums do not match", exact=False).wait_for()
            page.locator("#night-clear").click()
            assert page.evaluate("""async () => {
                const names = (await caches.keys()).filter(k => k.startsWith('cerebro-shell:'));
                const urls = (await Promise.all(names.map(async k => (await caches.open(k)).keys())))
                    .flat().map(r => new URL(r.url).pathname);
                return urls.some(k => k.endsWith('/lib/sleep-worker.mjs')) &&
                    !urls.some(k => k.includes('/api/') || k.endsWith('.edf'));
            }""")
            assert not errors, errors
            context.close()
    finally:
        browser.close()
        server.shutdown()
print("Root and project-subpath browser checks passed (including offline app shell)")
