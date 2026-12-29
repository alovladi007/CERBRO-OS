"""Chromium qualification for the real offline worker with two disposable releases.

Run after generating and checking the production shell. No history, external host,
existing user profile, private research data or browser debugging endpoint is used.

    python3 tests/shell-upgrade-browser.py --check-fixtures
    CHROMIUM_BIN=/path/to/chromium python3 tests/shell-upgrade-browser.py

The first command only builds the two snapshots. The second requires Playwright,
starts an ephemeral loopback server and launches Chromium twice in sequence with the
same temporary profile. A waiting update becomes active only after every controlled
tab closes. The second launch starts offline and checks a saved synthetic project
before rolling back. This tests core assets on the project subpath, excluding real
CDN behavior, the on-demand model runtime and upgrade from a legacy worker.
"""
import argparse
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread
import time
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
SCOPE = "/CERBRO-OS/web/"
ROUTE = "/app/js/views/sleep-transitions.mjs"
HASH = "#research-labs/sleep-transitions"
CACHE_PREFIX = "cerebro-shell:" + SCOPE + ":"
WAIT = 120_000


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def snapshots(folder):
    """Copy only the digest-pinned core assets. Neither snapshot changes the application logic."""
    script = WEB / "sw.js"
    require(script.resolve() == script and script.is_file() and script.stat().st_size < 256 * 1024,
            "unexpected worker type or size")
    worker = script.read_bytes()
    table = json.loads(re.search(rb"^const SHELL_CONTENT = (\{.*?^\});", worker, re.M | re.S)[1])
    encoded = json.dumps(table, sort_keys=True, separators=(",", ":")).encode()
    require(f"const SHELL_DIGEST = '{digest(encoded)}';".encode() in worker,
            "regenerate the production worker inventory")
    require(0 < len(table) <= 512 and sum(row[0] for row in table.values()) <= 16 * 1024**2,
            "oversized shell inventory")
    files = {}
    for url, (length, expected) in table.items():
        name = "app/index.html" if url == "/app/" else url[1:]
        require(url.startswith("/") and all(re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_.-]*", part)
                                            for part in name.split("/")), "unsafe fixture path")
        src = WEB / name
        require(src.resolve() == src and src.is_file() and 0 < src.stat().st_size == length <= 2 * 1024**2,
                f"missing, linked or changed shell file {url}")
        files[name] = src.read_bytes()
        require(digest(files[name]) == expected, f"regenerate the production digest table for {url}")
    # Use the production generator in both snapshots. Keep display versions identical.
    roots = [folder / label for label in ("A", "B")]
    for target in roots:
        for name, original in files.items():
            data = original
            if name == "app/index.html" or name == ROUTE[1:]:
                marker = b"<body" if name == "app/index.html" else b'id="st-review"'
                require(original.count(marker) == 1, f"missing or ambiguous release marker {name}")
                data = original.replace(marker, marker + f' data-test-release="{target.name}"'.encode())
            file = target / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(data)
        (target / "sw.js").write_bytes(worker)
    builder = """
        import {refreshShell} from './scripts/shell-integrity.mjs';
        const hashes=process.argv.slice(1).map(root=>{
            refreshShell(true,root);
            return refreshShell(false,root);
        });
        console.log(JSON.stringify(hashes));
    """
    hashes = json.loads(subprocess.check_output(
        ["node", "--single-threaded", "--v8-pool-size=1", "--max-old-space-size=96", "--no-addons",
         "--input-type=module", "-e", builder, *roots], cwd=ROOT, timeout=90))
    require(len(hashes) == 2 and hashes[0] != hashes[1], "shell hashes did not change")
    batches = {}
    for root, sha in zip(roots, hashes):
        paths = {url: (root / ("app/index.html" if url == "/app/" else url[1:])).read_bytes()
                 for url in table}
        paths["/sw.js"] = (root / "sw.js").read_bytes()
        batches[root.name] = {"sha": sha, "paths": paths}
    a, b = (batches[key]["paths"] for key in ("A", "B"))
    changes = {name for name in a if a[name] != b[name]}
    require(changes == {"/app/", "/app/index.html", ROUTE, "/sw.js"} and len(a[ROUTE]) == len(b[ROUTE]),
            "expected exactly two marked assets and their worker inventory")
    print(f"Temporary snapshots checked, {len(table)} shell URLs per generation", flush=True)
    return batches


class Loopback(ThreadingHTTPServer):
    request_queue_size = 32
    stage = "A"
    stale_hits = 0
    route_hits = 0


class StaticHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    disable_nagle_algorithm = True
    types = {".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
             ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json",
             ".webmanifest": "application/manifest+json"}

    def log_message(self, *args):
        pass

    def do_GET(self):
        server = self.server
        stage = server.stage
        path = urlsplit(self.path).path
        body = None
        status = 404
        media = self.types.get(Path(path).suffix, "text/html")
        if self.headers.get("Host") != f"127.0.0.1:{server.server_port}":
            status = 403
        elif stage == "offline":
            status = 503
        elif path == "/observer":
            # Same origin, deliberately outside SCOPE. It cannot keep the old worker alive.
            body = b"<!doctype html><title>Lifecycle observer</title>"
        elif path.startswith(SCOPE):
            key = path[len(SCOPE) - 1:]
            target = "B" if stage == "stale" else stage
            if key == ROUTE:
                server.route_hits += 1
                if stage == "stale":
                    server.stale_hits += 1
                    target = "A"
            body = server.batches[target]["paths"].get(key)
        if body is None:
            body = b""
        else:
            status = 200
        self.send_response(status)
        self.send_header("Content-Type", media)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)


def launch(pw, profile, origin, offline=False):
    # Deliberately restart this brand-new profile once. A fresh document alone could
    # reuse a running worker and would not prove a cold offline browser start.
    context = pw.chromium.launch_persistent_context(
        profile, executable_path=os.environ.get("CHROMIUM_BIN"), offline=offline, timeout=WAIT,
        args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--no-proxy-server",
              "--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"])
    context.set_default_timeout(WAIT)
    context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(origin + "/")
                  else route.abort())
    return context


def observer(context, origin):
    monitor = context.new_page()
    monitor.goto(origin + "/observer", wait_until="domcontentloaded")
    require(monitor.evaluate("navigator.serviceWorker.controller === null"), "observer must remain uncontrolled")
    return monitor


def update(monitor):
    # Retain the installing worker even after the browser discards a failed install.
    monitor.evaluate("""async scope => {
        const registration = await navigator.serviceWorker.getRegistration(scope);
        if (!registration?.active || registration.installing || registration.waiting)
            throw Error("expected one active worker before update");
        window.attempt = null;
        window.failure = null;
        registration.addEventListener("updatefound", () => {
            window.attempt = registration.installing;
        }, {once:true});
        registration.update().catch(error => {window.failure = error.message;});
    }""", SCOPE)


def phase(monitor, server, goal, *labels):
    """Observe Chromium's registration. Never manually dispatch install or activation."""
    expected = sorted(server.batches[label]["sha"] for label in labels)
    deadline = time.monotonic() + WAIT / 1000
    while True:
        state = monitor.evaluate("""async ([scope,prefix]) => {
            const r = await navigator.serviceWorker.getRegistration(scope);
            const shells = (await caches.keys()).filter(k=>k.startsWith(prefix));
            return {
                active:r?.active?.state, installing:r?.installing?.state, waiting:r?.waiting?.state,
                attempt:window.attempt?.state, waitingForAttempt:!!r?.waiting && r.waiting===window.attempt,
                activatedAttempt:!!r?.active && r.active===window.attempt, failure:window.failure,
                hashes:shells.map(k=>k.split(":").at(-1)).sort(),
            };
        }""", [SCOPE, CACHE_PREFIX])
        ready = (state.get("active") == "activated" and not state.get("installing")
                 and state["hashes"] == expected)
        if goal == "waiting":
            ready &= state.get("waiting") == "installed" and state["waitingForAttempt"]
        else:
            ready &= not state.get("waiting")
            if goal == "rejected":
                ready &= state.get("attempt") == "redundant"
            elif goal == "activated":
                ready &= state["activatedAttempt"]
        if ready:
            break
        if time.monotonic() > deadline or (state.get("attempt") == "redundant" and goal != "rejected"):
            raise AssertionError(f"expected {goal} with generations {labels}, observed {state}")
        monitor.wait_for_timeout(100)
    listings = monitor.evaluate("""async ([scope,prefix]) => {
        const names = await caches.keys();
        if (!names.includes("cerebro-models-sentinel") || !names.includes("unrelated-sentinel"))
            throw Error("unrelated cache lost");
        return Promise.all(names.filter(k=>k.startsWith(prefix)).map(async k=>{
            const requests = await (await caches.open(k)).keys();
            return requests.map(req=>new URL(req.url).pathname).sort();
        }));
    }""", [SCOPE, CACHE_PREFIX])
    paths = sorted(SCOPE + name[1:] for name in server.batches[labels[0]]["paths"] if name != "/sw.js")
    require(len(listings) == len(labels) and all(urls == paths for urls in listings),
            "installed cache differs from the complete shell")
    print("Worker", goal, "with cache generation(s)", " ".join(labels), flush=True)


def open_app(context, origin, errors, first=False):
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))
    response = page.goto(origin + SCOPE + "app/" + ("" if first else HASH), wait_until="domcontentloaded")
    require(response and response.status == 200, "app navigation failed")
    if not first:
        require(response.from_service_worker, "expected a worker-controlled app navigation")
    page.locator('[data-nav="research-labs"]').wait_for()
    return page


def check_route(page, server, label):
    before = server.route_hits
    page.evaluate("hash => { location.hash = hash; }", HASH)
    page.locator("#st-review").wait_for()
    require(page.locator("body").get_attribute("data-test-release") == label, "wrong shell document")
    require(page.locator("#st-review").get_attribute("data-test-release") == label, "mixed route generation")
    # Interact with the actual lazy view, then fetch its payload again with a fresh URL.
    page.locator("#st-group").select_option("stable")
    require("epochs" in page.locator("#st-summary").inner_text(), "inactive route")
    got = page.evaluate("""async path => {
        if (navigator.serviceWorker.controller?.state !== "activated") throw Error("uncontrolled app");
        const {store} = await import("./js/store.mjs");
        if (store.backend !== "IndexedDB" || store.project.notes !== "synthetic lifecycle check")
            throw Error("temporary workspace not retained");
        const hash = async url => {
            const body = await (await fetch(url + "?probe=" + crypto.randomUUID())).arrayBuffer();
            return [...new Uint8Array(await crypto.subtle.digest("SHA-256",body))]
                .map(b=>b.toString(16).padStart(2,"0")).join("");
        };
        return Promise.all([hash("index.html"),hash(path)]);
    }""", SCOPE + ROUTE[1:])
    expected = [digest(server.batches[label]["paths"][name]) for name in ("/app/index.html", ROUTE)]
    require(got == expected and server.route_hits == before, "response did not stay pinned to release " + label)


def qualify(pw, server, profile):
    origin = f"http://127.0.0.1:{server.server_port}"
    errors = []
    context = launch(pw, profile, origin)
    try:
        monitor = observer(context, origin)
        monitor.evaluate("""async () => {
            await caches.open("cerebro-models-sentinel");
            await caches.open("unrelated-sentinel");
        }""")
        first = open_app(context, origin, errors, first=True)
        phase(monitor, server, "initial", "A")
        require(first.evaluate("""async () => {
            const {store} = await import("./js/store.mjs");
            return store.update(project => {project.notes="synthetic lifecycle check";});
        }"""), "could not save disposable project")
        second = open_app(context, origin, errors)
        check_route(second, server, "A")

        server.stage = "stale"
        update(monitor)
        phase(monitor, server, "rejected", "A")
        require(server.stale_hits > 0, "stale HTTP 200 was not exercised")
        check_route(second, server, "A")

        server.stage = "B"
        update(monitor)
        phase(monitor, server, "waiting", "A", "B")
        # First tab has never loaded this route. Its first import now occurs against a B origin.
        check_route(first, server, "A")
        first.close()
        check_route(second, server, "A")
        phase(monitor, server, "waiting", "A", "B")
        second.close()
        phase(monitor, server, "activated", "B")
        require(not errors, f"unexpected browser errors {errors}")
    finally:
        context.close()

    # Even a worker fetch that escapes network emulation will only get HTTP 503.
    server.stage = "offline"
    context = launch(pw, profile, origin, offline=True)
    try:
        current = open_app(context, origin, errors)
        check_route(current, server, "B")
        print("Cold offline B browser restart passed", flush=True)
        server.stage = "B"
        context.set_offline(False)
        monitor = observer(context, origin)
        phase(monitor, server, "restored", "B")
        server.stage = "A"
        update(monitor)
        phase(monitor, server, "waiting", "B", "A")
        check_route(current, server, "B")
        current.close()
        phase(monitor, server, "activated", "A")
        server.stage = "offline"
        context.set_offline(True)
        restored = open_app(context, origin, errors)
        check_route(restored, server, "A")
        require(not errors, f"unexpected browser errors {errors}")
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check-fixtures", action="store_true", help="verify snapshot generation only")
    args = parser.parse_args()
    with TemporaryDirectory(prefix="cerebro-worker-test-") as tmp:
        folder = Path(tmp)
        batches = snapshots(folder)
        if args.check_fixtures:
            return
        from playwright.sync_api import sync_playwright

        with Loopback(("127.0.0.1", 0), StaticHandler) as server:
            server.batches = batches
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                with sync_playwright() as pw:
                    qualify(pw, server, folder / "profile")
            finally:
                server.shutdown()
                thread.join()
    print("Chromium offline A → B → A lifecycle and test workspace retention passed")


if __name__ == "__main__":
    main()
