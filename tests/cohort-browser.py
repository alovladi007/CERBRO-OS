"""Review public evidence and local test inputs with all external requests denied."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import sync_playwright, expect


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def receipt(page, selector):
    with page.expect_download() as result:
        page.locator(selector).press("Enter")
    return json.loads(result.value.path().read_text())


def upload_json(page, selector, data):
    page.set_input_files(selector, dict(name="review.json", mimeType="application/json",
                                       buffer=json.dumps(data).encode()))


def check_width(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1"), page.url


def check(page, origin, tmp):
    def visit(name, selector):
        print(page.viewport_size["width"], name, flush=True)
        page.goto(origin + "app/#research-labs/" + name)
        page.locator(selector).wait_for()

    print(page.viewport_size["width"], "opening directory", flush=True)
    page.goto(origin+"app/#research-labs")
    query, scope = page.locator("#lab-query"), page.locator("#lab-scope")
    labs = page.locator(".lab-directory-item:visible")
    query.fill("NIfTI")
    expect(labs).to_have_count(2)
    assert labs.evaluate_all("items=>items.map(x=>x.dataset.lab)") == ["stroke", "oncology"]
    # Both mask workflows now include public evidence alongside private file inputs.
    for setting in ("Public", "local"):
        scope.select_option(setting)
        expect(labs).to_have_count(2)
        expect(labs.first).to_contain_text("NIfTI")
        expect(labs.last).to_contain_text("NIfTI")
    query.fill("NIfTI .nii.gz tumor")
    expect(labs).to_have_count(1)
    expect(labs.first).to_have_attribute("data-lab", "oncology")
    query.fill("  sLeEp–EDF   Hypnogram ")
    expect(labs).to_have_count(1)
    expect(labs.first).to_have_attribute("data-lab", "sleep")
    query.fill("Brain foundation models")
    expect(labs).to_have_count(0)
    expect(page.locator("#lab-tally")).to_have_text("0 of 12 labs")
    scope.select_option("Public")
    expect(labs).to_have_count(1)
    expect(labs.first).to_have_attribute("data-lab", "foundation")
    scope.select_option("local")
    page.locator("#lab-empty button").press("Enter")
    expect(query).to_be_focused()
    expect(query).to_have_value("")
    expect(scope).to_have_value("")
    expect(labs).to_have_count(12)
    check_width(page)
    if os.getenv("LAB_SCREENSHOT_DIR"):
        page.screenshot(path=Path(os.environ["LAB_SCREENSHOT_DIR"])/f"labs-{page.viewport_size['width']}.png")
    page.locator('a[href="#research-labs/pediatric-review"]').press("Enter")
    page.locator("#pd-file").wait_for()
    data = dict(schema="cerbro-pediatric-input-v1", sourceSha256="a"*64, protocolSha256="b"*64,
                development=[dict(person="d", family="dev")],
                heldOut=[dict(person=f"p{i}",family=f"f{i}",ageMonths=90) for i in range(5)],
                recordings=[dict(key=f"r{i}",person=f"p{i}",plannedSeconds=100,recordedSeconds=90,
                                 usableSeconds=80) for i in range(5)])
    upload_json(page,"#pd-file",data)
    expect(page.locator("#pd-result")).to_contain_text("80.0%")
    assert "Withheld" in page.locator("#pd-result").inner_text()
    r = receipt(page,"#pd-export")
    assert r["schema"]=="cerbro-pediatric-review-v1" and r["bands"][1]["families"]==5
    check_width(page)
    data["development"][0]["family"]="f0"
    upload_json(page,"#pd-file",data)
    expect(page.locator("#pd-export")).to_be_disabled()
    expect(page.locator("#pd-status")).to_contain_text("overlap")
    assert page.locator("#pd-export").is_disabled()

    visit("continuity-review","#ct-file")
    data = dict(schema="cerbro-continuity-input-v1",sourceSha256="a"*64, protocolSha256="b"*64,
                annotationSha256="c"*64,blindedIndependentReview=True, thresholdUv=10,windowSeconds=2,
                development=[dict(person="dev",site="A")],
                recordings=[dict(key=f"r{i}",person=f"p{i}",site="B",expectedWindows=4,
                                 windows=[[5,"low"],[None,"missing"],[12,"above"],[10,"above"]]) for i in range(5)])
    upload_json(page,"#ct-file",data)
    expect(page.locator("#ct-overview")).to_contain_text("75.0%")
    expect(page.locator("#ct-detail")).to_contain_text("Amplitude present despite missing reference")
    assert "33.3%" in page.locator("#ct-overview").inner_text()
    r = receipt(page,"#ct-export")
    assert r["schema"]=="cerbro-continuity-review-v1" and r["sites"][0]["people"]==5
    check_width(page)
    data["development"][0]["site"]="B"
    upload_json(page,"#ct-file",data)
    expect(page.locator("#ct-status")).to_contain_text("overlap")
    assert page.locator("#ct-export").is_disabled()

    visit("longitudinal-review","#lr-file")
    public = receipt(page,"#lr-export")
    assert public["coverage"]["sourceRows"]==5875 and public["report"]["evaluationPeople"]==21
    lines = ["person,partition,visit,day,imaging,cognition"]
    for i in range(10):
        arm = "development" if i<5 else "evaluation"
        for j in range(3):
            lines.append(f"case{i},{arm},{j},{90*j},{10+i+j},{40-i-j}")
    page.set_input_files("#lr-file",dict(name="visits.csv",mimeType="text/csv",buffer="\n".join(lines).encode()))
    expect(page.locator("#lr-status")).to_contain_text("Local review ready")
    r = receipt(page,"#lr-export")
    assert r["report"]["evaluationPeople"]==5 and "case0" not in json.dumps(r)
    check_width(page)
    page.locator("#lr-horizon").fill("240")
    assert page.locator("#lr-export").is_disabled()
    page.locator("#lr-public").press("Enter")
    assert page.locator("#lr-horizon").input_value()=="180"

    visit("state-replay","#st-mode")
    expect(page.locator("#st-result")).to_contain_text("16.16%")
    page.locator("#st-mode").select_option("eeg")
    expect(page.locator("#st-result")).to_contain_text("1.25%")
    page.locator("#st-atlas").select_option("destrieux")
    page.locator("#st-order").select_option("reverse")
    r = receipt(page,"#st-export")
    assert r["selection"]==dict(atlas="destrieux",mode="eeg",order="reverse") and not r["isPrimary"]
    page.locator("#st-primary").press("Enter")
    expect(page.locator("#st-result")).to_contain_text("16.16%")
    check_width(page)

    visit("connectome","#fc-repeat-measure")
    expect(page.locator("#fc-repeat-estimates")).to_contain_text("33.52%")
    page.locator("#fc-repeat-measure").select_option("eegImaginaryCoherency")
    expect(page.locator("#fc-repeat-estimates")).to_contain_text("58.21%")
    r = receipt(page,"#fc-repeat-export")
    assert r["matchedSessions"]==121 and r["participants"]==72 and r["repeated"]["people"]==26
    check_width(page)

    for name,prefix,n,schema in [("vascular","vascular",10,"cerbro-vascular-review-v1"),
                                ("oncology","or",20,"cerebro-oncology-review-v1")]:
        folder = tmp/name
        base = "#"+prefix+"-"
        visit(name+"-review",base+"manifest")
        masks = sorted(folder.glob("*.nii"))
        assert len(masks)==n*2
        page.set_input_files(base+"manifest",folder/"manifest.json")
        page.set_input_files(base+"masks",masks)
        page.locator(base+"run").press("Enter")
        expect(page.locator(base+"export")).to_be_enabled(timeout=90000)
        assert str(n) in page.locator(base+"status").inner_text()
        r = receipt(page,base+"export")
        assert r["schema"]==schema and ".nii" not in json.dumps(r)
        check_width(page)
        page.locator(base+"clear").press("Enter")
        assert page.locator(base+"export").is_disabled()


root = Path(__file__).resolve().parents[1]
with TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory=root/"web")) as server:
    for name,script in [("vascular","vascular-fixture.mjs"),("oncology","oncology-review-fixture.mjs")]:
        subprocess.run(["node",str(root/"tests"/script),str(Path(tmp)/name)],check=True)
    Thread(target=server.serve_forever,daemon=True).start()
    origin=f"http://127.0.0.1:{server.server_port}/"
    try:
        with sync_playwright() as pw:
            expect.set_options(timeout=60000)
            browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                       args=["--no-sandbox","--disable-dev-shm-usage","--disable-gpu"])
            for width in [1440,390]:
                errors=[]
                page=browser.new_page(viewport={"width":width,"height":940},service_workers="block")
                page.set_default_timeout(90000)
                page.on("pageerror",lambda exc:errors.append(str(exc)))
                page.route("**/*",lambda route:route.continue_() if route.request.url.startswith(origin) else route.abort())
                try:
                    check(page,origin,Path(tmp))
                except Exception:
                    print("At",page.url,"Errors",errors,flush=True)
                    if not page.is_closed():
                        print(page.locator("#main").inner_text(timeout=10000)[:280],flush=True)
                        print(page.locator("#main [role=status]").all_inner_texts()[:4],flush=True)
                    raise
                assert not errors,errors
                page.close()
            browser.close()
    finally:
        server.shutdown()
print("Cohort coverage, timing, repeatability and imaging checks passed.")
