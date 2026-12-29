"""Check local group diffusion, interactive rankings, exported probabilities and a stale map."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import os
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

WEB = Path(__file__).resolve().parents[1] / "web"
ROUTE = "app/#research-labs/circuit-diffusion"
PROTOCOL = "11e57790d7db917c3b0b80608a7c07319777afd9"
ATLASES = {
    "desikan": (68, "ed282f3c45ea8ccf43de8b9a5ad1ea9dcc6b7990788e45938dc95726755eee03"),
    "destrieux": (148, "9a06383b333e70f1328a38a96fa71d3c9d6b229b649e48cc8a08bd5f1a2f578c"),
}


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert page.locator("main").evaluate("el => el.scrollWidth <= el.clientWidth + 1")


def check_record(page, name, source, time):
    with page.expect_download() as saved:
        page.locator("#diffusion-export").press("Enter")
    assert saved.value.suggested_filename == "circuit-diffusion.json"
    data = json.loads(saved.value.path().read_text(encoding="utf-8"))
    assert data["schema"] == "cerebro-circuit-diffusion-v1"
    assert data["protocol"] == PROTOCOL and PROTOCOL in data["plan"]
    assert data["data"]["doi"] == "10.5281/zenodo.3905103"
    assert data["data"]["license"] == "CC BY 4.0"
    assert "Wirsich" in data["data"]["attribution"]
    n, pin = ATLASES[name]
    atlas, row = data["atlas"], data["trace"]
    assert (atlas["name"], atlas["pin"], atlas["n"], atlas["indexBase"]) == (name, pin, n, 0)
    assert len(set(atlas["labels"])) == n
    inspected = int(page.locator("#diffusion-inspect").input_value())
    assert 0 <= inspected < n and inspected != source
    assert data["selection"] == dict(source=source, inspected=inspected, t=time)
    assert row["source"] == source and row["t"] == time
    assert data["model"]["times"] == [0, 0.25, 1, 4, 16]
    assert data["model"]["poissonTerms"] == [0, 96]
    assert data["model"]["finalRescaling"] is False
    expect(page.locator("#diffusion-parcels svg")).to_have_count(2)
    expect(page.locator("#diffusion-parcels [data-parcel]")).to_have_count(n - 1)
    expect(page.locator("#diffusion-parcels [data-start]")).to_have_attribute("data-start", str(source))
    expect(page.locator("#diffusion-parcels [data-marker][opacity='1']")).to_have_count(1)
    expect(page.locator(f"#diffusion-parcels [data-parcel='{inspected}'] [data-marker]")).to_have_attribute("opacity", "1")
    expect(page.locator("#diffusion-table tbody tr")).to_have_count(n)
    table = page.locator("#diffusion-table tbody tr").nth(source)
    expect(table).to_contain_text(atlas["labels"][source])
    expect(table).to_contain_text("Start")
    series = []
    for key in ("alpha", "fmri"):
        probabilities = row[key]
        assert len(probabilities) == n
        assert all(math.isfinite(v) and v >= 0 for v in probabilities)
        assert abs(math.fsum(probabilities) - 1) < 1e-10
        assert row[key+"Self"] == probabilities[source]
        ranked = sorted((i for i in range(n) if i != source and probabilities[i] > 0),
                        key=lambda i: (-probabilities[i], i))[:5]
        visible = page.locator(f"[data-ranking='{key}'] button").evaluate_all(
            "buttons => buttons.map(b => Number(b.dataset.destination))")
        assert visible == ranked
        if time == 0:
            assert not ranked and probabilities[source] == 1
        else:
            outside = [v for i, v in enumerate(probabilities) if i != source]
            mass = math.fsum(outside)
            series.append([v / mass for v in outside])
    if time == 0:
        assert row["tv"] is None
        expect(page.locator("#diffusion-metrics")).to_contain_text("Undefined")
        expect(page.locator("#diffusion-guide")).to_contain_text("All probability")
    else:
        distance = math.fsum(abs(a-b) for a, b in zip(*series)) / 2
        assert abs(distance - row["tv"]) < 1e-10
        expect(page.locator("#diffusion-metrics")).to_contain_text(f"{distance:.4f}")
    fits(page)


def exercise(page):
    atlas = page.locator("#diffusion-atlas")
    source = page.locator("#diffusion-source")
    inspect = page.locator("#diffusion-inspect")
    expect(atlas).to_have_accessible_name("Cortical atlas")
    expect(source).to_have_accessible_name("Starting parcel")
    expect(inspect).to_have_accessible_name("Inspect destination")
    expect(page.locator("#diffusion-view")).to_be_visible()
    expect(page.locator("#diffusion-time button")).to_have_count(5)
    expect(page.locator("#diffusion-time [aria-pressed=true]")).to_have_text("1")
    expect(page.locator("#diffusion-method")).to_contain_text("72 people")
    expect(page.locator("#diffusion-method a[href$='CIRCUIT-DIFFUSION-PLAN.md']")).to_have_count(1)
    expect(page.locator("#diffusion-source option")).to_have_count(68)
    check_record(page, "desikan", 0, 1)
    page.locator("#diffusion-parcels [data-parcel='3'] rect[fill=transparent]").click()
    expect(inspect).to_have_value("3")
    selected = page.locator("[data-ranking='fmri'] button").last
    selected.press("Enter")
    expect(selected).to_have_attribute("aria-pressed", "true")
    expect(inspect).to_have_value(selected.get_attribute("data-destination"))
    source.press("End")
    expect(source).to_have_value("67")
    page.locator("#diffusion-time [data-time='0']").press("Enter")
    check_record(page, "desikan", 67, 0)
    inspect.press("Home")
    page.locator("#diffusion-advance").press("Enter")
    expect(source).to_be_focused()
    expect(source).to_have_value("0")
    page.locator("#diffusion-time [data-time='0.25']").press("Enter")
    check_record(page, "desikan", 0, 0.25)

    atlas.press("End")
    expect(page.locator("#diffusion-source option")).to_have_count(148)
    expect(source).to_have_value("0")
    source.press("End")
    page.locator("#diffusion-time [data-time='4']").press("Enter")
    check_record(page, "destrieux", 147, 4)
    page.locator("#diffusion-time [data-time='16']").press("Enter")
    page.locator("#diffusion-summary").press("Enter")
    page.keyboard.press("Tab")
    region = page.get_by_role("region", name="Probabilities by parcel")
    expect(region).to_be_focused()
    expect(region.locator("tbody tr")).to_have_count(148)
    page.locator("#diffusion-math summary").press("Enter")
    expect(page.locator("#diffusion-math")).to_contain_text(ATLASES["destrieux"][1])
    check_record(page, "destrieux", 147, 16)
    page.locator("#diffusion-reset").press("Enter")
    expect(atlas).to_be_focused()
    expect(atlas).to_have_value("desikan")
    expect(page.locator("#diffusion-source option")).to_have_count(68)
    expect(source).to_have_value("0")
    expect(page.locator("#diffusion-time [aria-pressed=true]")).to_have_text("1")
    expect(page.locator("#diffusion-table")).to_be_hidden()
    fits(page)


def handle(route, origin, stale, errors):
    url = route.request.url
    if not url.startswith(origin) or route.request.method != "GET":
        errors.append("Unexpected request")
        route.abort()
    elif stale and urlsplit(url).path.endswith("/lib/connectome-evidence.mjs"):
        # Alter the second atlas only, in this disposable response.
        source = (WEB / "lib/connectome-evidence.mjs").read_text(encoding="utf-8")
        changed = source.replace('"lG_and_S_frontomargin"', '"lG_and_S_changed"', 1)
        assert source != changed
        route.fulfill(status=200, content_type="text/javascript", body=changed)
    else:
        route.continue_()


def run():
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=WEB)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        origin = f"http://127.0.0.1:{server.server_port}/"
        try:
            with sync_playwright() as api:
                browser = api.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                    args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--renderer-process-limit=1"])
                expect.set_options(timeout=120000)
                for width, stale in ((1440, False), (360, False), (360, True)):
                    page = browser.new_page(viewport={"width":width, "height":910}, service_workers="block")
                    page.set_default_timeout(120000)
                    errors = []
                    page.on("pageerror", lambda error: errors.append(str(error)))
                    page.route("**/*", lambda route: handle(route, origin, stale, errors))
                    page.goto(origin + ROUTE)
                    if stale:
                        expect(page.locator("#diffusion-export")).to_be_enabled()
                        page.locator("#diffusion-atlas").select_option("destrieux")
                        expect(page.locator("#diffusion-status")).to_contain_text("could not be verified")
                        expect(page.locator("#diffusion-view")).to_be_hidden()
                        expect(page.locator("#diffusion-export")).to_be_disabled()
                        page.locator("#diffusion-reset").press("Enter")
                        expect(page.locator("#diffusion-view")).to_be_visible()
                    else:
                        exercise(page)
                    assert not errors, errors
                    page.close()
                    print(width, "stale atlas blocked" if stale else "diffusion controls verified", flush=True)
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    run()
