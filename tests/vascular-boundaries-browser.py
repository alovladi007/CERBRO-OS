"""Exercise local NIfTI files, manifests, module workers and export with generated inputs."""
from copy import deepcopy
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from struct import pack_into
from threading import Thread

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]


def encode(obj):
    return json.dumps(obj, separators=(",", ":")).encode("utf-8")


def image(name, origin, position):
    data = bytearray(360)
    pack_into("<i", data, 0, 348)
    pack_into("<8h", data, 40, 3, 2, 2, 2, 1, 1, 1, 1)
    pack_into("<2h", data, 70, 2, 8)
    pack_into("<4f", data, 76, 1, 1.5, 2, 3)
    pack_into("<2f", data, 108, 352, 1)
    data[123] = 2
    pack_into("<h", data, 254, 1)
    pack_into("<12f", data, 280, 1.5, 0, 0, origin, 0, 2, 0, 0, 0, 0, 3, 0)
    data[344:348] = b"n+1\x00"
    if position is not None:
        data[352 + position] = 1
    return dict(name=name, mimeType="application/octet-stream", buffer=bytes(data))


def manifest(obj):
    return dict(name="study.json", mimeType="application/json", buffer=encode(obj))


def examples():
    files, pairs = [], []

    def add(name, x, k):
        item = image(name, x, k)
        files.append(item)
        return dict(name=name, sha256=sha256(item["buffer"]).hexdigest())

    for i in range(10):
        pairs.append(dict(person=f"local_{i}", scanner="M007" if i < 5 else "M008",
                          reference=add(f"ref_{i}.nii", i, 0),
                          predicted=add(f"test_{i}.nii", i, 1 if i < 5 else 4)))
    # Negative controls mutate nested mask digests only in the compact manifest.
    compact = dict(schema="cerbro-boundary-pairs-v1", sourceSha256="c"*64, pairs=deepcopy(pairs), toleranceMm=1.5)
    protocol = dict(endpoint="E001", modelSha256="d"*64, freezeHour=50, predictByHours=24,
                    targetHours=48, toleranceHours=2, threshold=0.5)
    holdout = dict(schema="cerbro-vascular-input-v1", sourceSha256="e"*64, protocol=protocol,
                   protocolSha256=sha256(encode(protocol)).hexdigest(),
                   development=[dict(person="development", lastOutcomeHour=30)],
                   heldOut=[dict(**p, site="S008", onsetHour=60, scanHour=64, predictionHour=65,
                                 assessmentHour=108, prediction=0, outcome=0, probability=0.25)
                            for p in pairs])
    return compact, holdout, files


def check(page, origin):
    workers = []
    page.on("worker", lambda worker: workers.append(worker.url))
    page.goto(origin+"app/#research-labs/vascular-review")
    panel = page.locator("#vascular-boundaries")
    expect(panel).to_be_visible()
    get = lambda key: page.locator("#boundary-"+key)
    run, save = get("run"), get("export")
    status, result = get("status"), get("results")
    compact, holdout, files = examples()
    original_holdout = encode(holdout)
    expect(run).to_be_disabled()
    expect(save).to_be_hidden()
    get("reference").set_input_files(files[0])
    get("predicted").set_input_files(files[1])
    expect(run).to_be_disabled()
    get("tolerance").fill("1.5")
    run.press("Enter")
    expect(result).to_contain_text("1.500 mm")
    expect(result).to_contain_text("100.00%")
    assert any(url.endswith("/lib/vascular-boundaries-worker.mjs") for url in workers)
    expect(save).to_be_disabled()
    get("tolerance").fill("0")
    expect(result).to_be_hidden()
    get("predicted").set_input_files(image("p.nii", 0, None))
    run.press("Enter")
    expect(result).to_contain_text("The prediction is empty")
    expect(result).to_contain_text("1 / 1")
    get("predicted").set_input_files(image("p.nii", 1, 0))
    run.press("Enter")
    expect(status).to_contain_text("different grids")
    expect(result).to_be_hidden()

    get("mode").select_option("batch")
    get("manifest").set_input_files(manifest(compact))
    get("masks").set_input_files(list(reversed(files)))
    run.press("Enter")
    expect(status).to_contain_text("tolerance must match")
    expect(save).to_be_disabled()
    get("tolerance").fill("1.5")
    run.press("Enter")
    expect(save).to_be_enabled()
    expect(result).to_contain_text("M007")
    expect(result).to_contain_text("M008")
    expect(result).to_contain_text("2.250 mm")
    expect(result).to_contain_text("50.00%")
    region = result.locator('[role="region"]').first
    region.focus()
    expect(region).to_be_focused()
    assert "Scanner" in region.get_attribute("aria-label")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert panel.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
    with page.expect_download() as out:
        save.press("Enter")
    report = json.loads(out.value.path().read_bytes())
    assert report["schema"] == "cerbro-scanner-boundaries-v1"
    assert report["manifestSha256"] == sha256(encode(compact)).hexdigest()
    assert report["overall"]["points"]["missedPoints"] == 5
    assert report["overall"]["points"]["excessPoints"] == 5
    assert [r["meanHd95Mm"] for r in report["byScanner"]] == [1.5, 3]
    for restricted in ["local_", ".nii", "affine", compact["pairs"][0]["reference"]["sha256"]]:
        assert restricted not in json.dumps(report)

    compact["pairs"][0]["scanner"] = "M008"
    get("manifest").set_input_files(manifest(compact))
    expect(save).to_be_disabled()
    expect(result).to_be_hidden()
    run.press("Enter")
    expect(result).to_contain_text("Scanner breakdown withheld")
    expect(result).not_to_contain_text("M008")
    compact["pairs"][-1]["predicted"]["sha256"] = "f"*64
    get("manifest").set_input_files(manifest(compact))
    run.press("Enter")
    expect(status).to_contain_text("digest")
    expect(save).to_be_disabled()
    expect(result).to_be_hidden()

    # Cancel synchronously, before any result from the new worker can arrive.
    page.evaluate("""() => {
        document.querySelector('#boundary-run').click();
        document.querySelector('#boundary-clear').click();
    }""")
    expect(status).to_contain_text("cleared")
    expect(run).to_be_disabled()
    expect(save).to_be_disabled()
    assert not page.locator("#vascular-input").evaluate("el => el.inert")

    get("mode").select_option("holdout")
    get("tolerance").fill("1.5")
    assert encode(holdout) == original_holdout, "The compact manifest tests changed the independent holdout"
    page.locator("#vascular-manifest").set_input_files(manifest(holdout))
    page.locator("#vascular-masks").set_input_files(files)
    expect(run).to_be_enabled()
    run.press("Enter")
    expect(status).to_have_text("Reviewed 10 people. Only group summaries can be exported.")
    expect(save).to_be_enabled()
    expect(result).to_contain_text("2.250 mm")
    expect(result).to_contain_text("M007")
    expect(result).to_contain_text("M008")
    expect(result).to_contain_text("outside the original outcome protocol")
    expect(page.locator("#vascular-export")).to_be_disabled()
    page.locator("#vascular-clear").press("Enter")
    expect(result).to_be_hidden()
    expect(save).to_be_disabled()
    get("clear").press("Enter")
    expect(get("tolerance")).to_have_value("")
    expect(status).to_contain_text("cleared")


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def run():
    expect.set_options(timeout=45000)
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=ROOT / "web")) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        origin = f"http://127.0.0.1:{server.server_port}/"
        try:
            with sync_playwright() as api:
                browser = api.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                    args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--renderer-process-limit=1"])
                for width in (1366, 360):
                    page = browser.new_page(viewport=dict(width=width, height=900), service_workers="block")
                    errors = []
                    page.on("pageerror", lambda exc: errors.append(str(exc)))

                    def guard(route):
                        if route.request.method == "GET" and route.request.url.startswith(origin):
                            route.continue_()
                        else:
                            errors.append("Unexpected request")
                            route.abort()

                    page.route("**/*", guard)
                    page.set_default_timeout(45000)
                    check(page, origin)
                    assert not errors, errors
                    page.close()
                    print(width, "verified", flush=True)
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    run()
