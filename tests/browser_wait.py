"""Wait for a page condition without wait_for_function, which needs the eval that our security policy blocks."""
import time


def until(page, expression, timeout=30000):
    deadline = time.monotonic() + timeout/1000
    while not page.evaluate(expression):
        if time.monotonic() > deadline:
            raise TimeoutError(expression)
        page.wait_for_timeout(50)


def watch_replay(page):
    """Hash the successful worker reply before the page can alter or save it."""
    page.evaluate("""() => {
        window.replayHashes = [];
        window.Worker = class extends Worker {
            constructor(...args) {
                super(...args);
                this.addEventListener('message', ({data}) => {
                    if (data?.matched !== true) return;
                    const bytes = new TextEncoder().encode(JSON.stringify(data.report));
                    replayHashes.push(crypto.subtle.digest('SHA-256', bytes).then(hash =>
                        Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')));
                });
            }
        };
    }""")


def check_saved_replay(page, tool, evidence, picker):
    """Only the expected aggregate and fingerprints should survive a fresh page."""
    from hashlib import sha256
    import json

    def digest(data):
        return sha256(json.dumps(data, separators=(",", ":")).encode()).hexdigest()

    read = """async () => (await import('./js/store.mjs')).store.project.runs"""
    hashes = page.evaluate("() => Promise.all(replayHashes)")
    assert len(hashes) == 1
    runs = page.evaluate(read)
    assert len(runs) == 1
    entry = runs[0]
    inputs = dict(indexSha256=evidence["indexSha256"], protocol=evidence["protocol"])
    summary = dict(matched=True, test=evidence["test"])
    assert entry == dict(id=entry["id"], at=entry["at"], tool=tool, methodVersion=evidence["schema"],
                         provenanceSchema="cerebro-provenance-v2", fingerprintEncoding="JSON.stringify UTF-8 SHA-256",
                         input=inputs, result=summary, inputSha256=digest(inputs), resultSha256=digest(summary),
                         fullResultSha256=hashes[0])
    assert ".edf" not in json.dumps(entry)
    page.reload()
    picker.wait_for(state="attached")
    assert picker.evaluate("el => el.files.length === 0")
    assert page.evaluate(read) == runs
