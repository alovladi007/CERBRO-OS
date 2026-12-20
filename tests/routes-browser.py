"""Exercise workspace routes at desktop and mobile widths with external requests blocked."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


web = Path(__file__).resolve().parents[1] / "web"
server = ThreadingHTTPServer(("127.0.0.1", 4701), partial(Quiet, directory=web))
Thread(target=server.serve_forever, daemon=True).start()
origin = "http://127.0.0.1:4701/"
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"), args=["--no-sandbox"])
    try:
        for width in [1440, 390]:
            errors = []
            page = browser.new_page(viewport={"width": width, "height": 900}, service_workers="block")
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin) else r.abort())
            page.goto(origin + "app/")
            page.locator("#main h1").wait_for()
            routes = page.evaluate("""async () => {
              const {ROUTES} = await import('./js/main.mjs');
              const {TABS} = await import('./js/views/lab.mjs');
              const {LABS} = await import('../lib/research-labs.mjs');
              return [...ROUTES.map(r=>r.id), ...TABS.map(([id])=>'lab/'+id),
                ...LABS.map(r=>'research-labs/'+r.id), 'research-labs/mouse-forecast', 'research-labs/human-eeg', 'research-labs/brainvision','research-labs/physionet','research-labs/motor-imagery','research-labs/eeg-transfer','research-labs/connectome','research-labs/sleep-validation'];
            }""")
            labels = page.locator("#nav .group").all_text_contents()
            assert len(labels) == len(set(labels))
            for route in routes:
                page.evaluate("""async route => {
                  history.replaceState(null, '', '#'+route);
                  const {render} = await import('./js/main.mjs');
                  await render();
                }""", route)
                text = page.locator("#main").inner_text()
                assert text.strip() and "This view failed to load" not in text, (route, text[:120])
                if route in ('research-labs/human-eeg','research-labs/brainvision','research-labs/physionet','research-labs/motor-imagery','research-labs/eeg-transfer','research-labs/connectome','research-labs/sleep-validation'):
                    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
            assert not errors, errors
            print(width, len(routes), "routes checked")
            page.close()
    finally:
        browser.close()
        server.shutdown()
