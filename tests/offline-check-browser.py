"""Check the installed app offline, including two real Cache Storage faults.

Run after generating the production worker inventory. Both Chromium profiles
are disposable. Only pinned shell files are served on loopback.
"""
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
from threading import Thread
from urllib.parse import urlsplit

from browser_wait import until
from playwright.sync_api import expect, sync_playwright


WEB = Path(__file__).resolve().parents[1] / "web"
ORIGIN = "http://127.0.0.1:4702"
WAIT = 180_000
# Neither worker is needed to load Settings. Damage the body without changing its length.
BAD = "/lib/motor-imagery-worker.mjs"
MISSING = "/lib/sleep-worker.mjs"
SENTINEL = "synthetic-private-marker"


def inventory():
    worker = (WEB / "sw.js").read_bytes()
    content = json.loads(re.search(rb"^const SHELL_CONTENT = (\{.*?^\});", worker, re.M | re.S)[1])
    digest = sha256(json.dumps(content, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    assert f"const SHELL_DIGEST = '{digest}';".encode() in worker
    version = re.search(rb"const VERSION = CACHE_PREFIX \+ '([^']+)';", worker)[1].decode()
    assets = {"/sw.js": worker}
    for path, (size, expected) in content.items():
        src = WEB / ("app/index.html" if path == "/app/" else path[1:])
        assert src.resolve() == src and src.is_relative_to(WEB) and src.is_file()
        body = src.read_bytes()
        assert len(body) == size and sha256(body).hexdigest() == expected, "Stale shell inventory " + path
        assets[path] = body
    assert BAD in content and MISSING in content
    return assets, dict(type="cerebro-shell-report-v1", version=version, digest=digest, total=len(content))


class PinnedAssets(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    disable_nagle_algorithm = True
    media = {".js": "text/javascript", ".mjs": "text/javascript", ".woff2": "font/woff2",
             ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json",
             ".webmanifest": "application/manifest+json"}

    def log_message(self, *args):
        pass

    def do_GET(self):
        path = urlsplit(self.path).path
        if path.startswith("/CERBRO-OS/web/"):
            path = path[len("/CERBRO-OS/web"):]
        self.server.requests.append(path)
        body = self.server.assets.get(path)
        self.send_response(200 if body else 404)
        self.send_header("Content-Type", self.media.get(Path(path).suffix, "text/html"))
        self.send_header("Content-Length", str(len(body or b"")))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if body:
            self.wfile.write(body)


def check_report(page, expected, damaged=False):
    result = page.locator("#shell-result")
    export = page.locator("#shell-export")
    page.locator("#shell-check").press("Enter")
    expect(result).to_have_attribute("data-state", "incomplete" if damaged else "complete")
    expect(result).to_be_visible()
    expect(export).to_be_enabled()
    count = int(damaged)
    total = expected["total"]
    expect(result).to_contain_text(f"{total - 2 * count} of {total} app files verified")
    if damaged:
        expect(result).to_contain_text("1 missing, 1 rejected, 0 unreadable")
    assert SENTINEL not in result.inner_text()
    page.locator("#shell-info summary").press("Enter")
    expect(page.locator("#shell-version")).to_contain_text(expected["version"])
    expect(page.locator("#shell-digest")).to_have_text(expected["digest"])
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    with page.expect_download() as report:
        export.press("Enter")
    raw = report.value.path().read_bytes()
    assert report.value.suggested_filename == "Cerebro-Offline-Check.json"
    # Only these aggregate fields may leave the browser, including on failure.
    assert json.loads(raw) == dict(expected, verified=expected["total"] - 2 * count,
                                   rejected=count, missing=count, unreadable=0)
    assert all(value not in raw for value in (SENTINEL.encode(), b".mjs", b"127.0.0.1", b"cerebro-shell:"))


def verify_profile(browser, server, expected, width, scope):
    context = browser.new_context(viewport={"width": width, "height": 960},
                                  color_scheme="dark" if width == 360 else "light")
    context.set_default_timeout(WAIT)
    context.route("**/*", lambda r: r.continue_() if r.request.url.startswith(ORIGIN + "/") else r.abort())
    page = context.new_page()
    errors, requests = [], []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("request", lambda req: requests.append(urlsplit(req.url).path))
    base = ORIGIN + scope
    key = f"cerebro-shell:{scope}:{expected['version']}:{expected['digest']}"
    urls = [base + path[1:] for path in (BAD, MISSING)]
    active = [key, *urls]
    page.goto(base + "app/#settings")
    page.locator("#shell-check").wait_for()
    until(page, "navigator.serviceWorker.controller?.state === 'activated'", timeout=WAIT)
    assert page.evaluate("navigator.serviceWorker.controller.scriptURL") == base + "sw.js"
    assert key in page.evaluate("caches.keys()")
    print(width, "installed", expected["total"], "shell URLs", flush=True)
    context.set_offline(True)
    response = page.reload(wait_until="domcontentloaded")
    assert response.from_service_worker and not page.evaluate("navigator.onLine")
    expect(page.locator("#shell-result")).to_have_attribute("data-state", "idle")
    expect(page.locator("#shell-export")).to_be_hidden(timeout=5000)
    page.locator("#ncbi").fill(SENTINEL)
    # Put good responses for both paths in a different cache. A global caches.match
    # must not hide damage to this specific release.
    page.evaluate("""async ([key, bad, missing, marker]) => {
        const shell = await caches.open(key), unrelated = await caches.open(marker);
        for (const url of [bad, missing]) await unrelated.put(url, await shell.match(url));
        localStorage.setItem(marker, marker);
    }""", [*active, SENTINEL])
    check_report(page, expected)
    print(width, "verified complete offline copy", flush=True)
    assert all(urlsplit(url).path not in requests for url in urls)
    page.evaluate("""async ([key, bad, missing]) => {
        const shell = await caches.open(key), hit = await shell.match(bad);
        const bytes = new Uint8Array(await hit.arrayBuffer());
        bytes[0] ^= 1;
        await shell.put(bad, new Response(bytes, {headers:hit.headers}));
        if (!await shell.delete(missing)) throw Error("Test module absent before deletion");
    }""", active)
    server.requests.clear()
    for offline in (True, False):
        if not offline:
            context.set_offline(False)
        check_report(page, expected, damaged=True)
        print(width, "verified incomplete copy", "offline" if offline else "online", flush=True)
        # Even with the origin reachable, inspection leaves both faults intact.
        assert page.evaluate("""async ([key, bad, missing, marker]) => {
            const shell = await caches.open(key), unrelated = await caches.open(marker);
            const read = async cache => new Uint8Array(await (await cache.match(bad)).arrayBuffer());
            const [changed, good] = await Promise.all([read(shell), read(unrelated)]);
            return changed.length === good.length && changed[0] === (good[0] ^ 1) &&
                !await shell.match(missing) && !!await unrelated.match(missing) &&
                localStorage.getItem(marker) === marker;
        }""", [*active, SENTINEL])
        assert BAD not in server.requests and MISSING not in server.requests
    # Only ordinary online requests should fetch replacements from the origin.
    assert page.evaluate("""async urls => Promise.all(urls.map(async url =>
        (await fetch(url)).ok))""", urls) == [True, True]
    assert server.requests.count(BAD) == server.requests.count(MISSING) == 1
    context.set_offline(True)
    check_report(page, expected)
    assert not errors, errors
    context.close()
    print(width, "verified offline inspection, fault counts, private export and normal repair", flush=True)


if __name__ == "__main__":
    assets, expected = inventory()
    with ThreadingHTTPServer(("127.0.0.1", 4702), PinnedAssets) as server, sync_playwright() as pw:
        server.assets, server.requests = assets, []
        Thread(target=server.serve_forever, daemon=True).start()
        expect.set_options(timeout=WAIT)
        try:
            browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"),
                args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--no-proxy-server",
                      "--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"])
            verify_profile(browser, server, expected, 1440, "/")
            verify_profile(browser, server, expected, 360, "/CERBRO-OS/web/")
            blocked = browser.new_page(service_workers="block")
            blocked.goto(ORIGIN + "/app/#settings")
            blocked.locator("#shell-check").press("Enter")
            expect(blocked.locator("#shell-result")).to_have_attribute("data-state", "unavailable")
            expect(blocked.locator("#shell-export")).to_be_hidden()
            expect(blocked.locator("#shell-info")).to_be_hidden()
            browser.close()
            print("Withheld results and export without a controlling service worker", flush=True)
        finally:
            server.shutdown()
