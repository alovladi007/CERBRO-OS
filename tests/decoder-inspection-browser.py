"""Generated decoder replay and mixed-rate continuous EDF+ with local timing checks."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
from struct import pack_into
from threading import Thread
from playwright.sync_api import expect, sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def edf(gap=False):
    channels=[("Test <A>","uV",4),("Aux","mV",2),("Right","uV",4),("EDF Annotations","",64)]
    n,frames=len(channels),6
    header,stride=256*(n+1),2*sum(k for _,_,k in channels)
    out=bytearray(b" "*header+bytes(frames*stride))

    def put(at,text):
        data=str(text).encode()
        out[at:at+len(data)]=data

    for at,val in [(0,0),(8,"HIDDEN_TITLE"),(88,"HIDDEN_DETAIL"),(168,"01.01.9912.34.56"),
                   (184,header),(192,"EDF+C"),(236,frames),(244,1),(252,n)]:
        put(at,val)
    offset=0
    for i,(name,unit,size) in enumerate(channels):
        for at,width,val in [(0,16,name),(96,8,unit),(104,8,-1000),(112,8,1000),
                              (120,8,-1000),(128,8,1000),(216,8,size)]:
            put(256+n*at+width*i,val)
        for r in range(frames):
            start=header+r*stride+offset
            if i==3:
                put(start,f"+{r+.25+int(gap and r==3)}\x14\x14\0+{r+.50}\x14HIDDEN_EVENT\x14\0")
            else:
                for k in range(size):
                    j=r*size+k
                    pack_into("<h",out,start+k*2,j+(12 if i==2 and j in [4,5,6,12] else 0))
        offset+=size*2
    return bytes(out)


def pick(data):
    return dict(name="local.edf",buffer=data,mimeType="application/octet-stream")


def check(page,base):
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.goto(base+"app/#recording-replay")
    get=lambda key:page.locator("#decoder-"+key)
    report=get("study-result")
    expect(report).to_have_attribute("data-condition","exchange")
    for condition,frames,failures in (("exchange",132000,93844),("sham",132000,0),("contrast",131956,93812),
                                      ("delay",131956,88833),("restore",132000,0)):
        get("study-condition").select_option(condition)
        expect(report).to_have_attribute("data-condition",condition)
        expect(report).to_have_attribute("data-compared",str(frames))
        expect(report).to_have_attribute("data-failures",str(failures))
    with page.expect_download() as group:
        get("study-export").press("Enter")
    assert group.value.path().read_bytes()==(Path(__file__).resolve().parents[1]/"docs/EDF-DECODER.json").read_bytes()
    expect(get("settings")).to_be_hidden()
    get("demo").press("Enter")
    expect(get("settings")).to_contain_text("Generated control")
    get("run").press("Enter")
    expect(get("status")).to_contain_text("Summary saved locally")
    expect(get("location")).to_contain_text("frames 3–4")
    expect(get("graphs").locator("svg")).to_have_count(2)
    expect(get("save")).to_be_disabled()
    get("permission").check()
    expect(get("save")).to_be_enabled()
    get("copy").press("Enter")
    expect(get("results")).to_be_hidden()
    expect(get("save")).to_be_disabled()
    expect(get("permission")).not_to_be_checked()
    get("run").press("Enter")
    expect(get("results").locator("h2")).to_have_text("Within tolerance")
    get("cand-delay").fill("5")
    get("run").press("Enter")
    expect(get("status")).to_contain_text("whole frames")
    expect(get("results")).to_be_hidden()
    get("reset").press("Enter")
    expect(get("cand-delay")).to_have_value("0")
    get("file").set_input_files(pick(edf()))
    expect(get("group").locator("option")).to_have_count(2)
    get("group").select_option("1")
    expect(get("members")).to_contain_text("Aux")
    get("group").select_option("0")
    expect(get("members")).to_contain_text("Test <A>")
    expect(get("members").locator("a")).to_have_count(0)
    get("offset").fill("2")
    get("count").fill("23")
    expect(get("open")).to_be_disabled()
    get("count").fill("16")
    get("open").press("Enter")
    expect(get("range-status")).to_contain_text("Selected window loaded")
    get("swap").press("Enter")
    get("run").press("Enter")
    expect(get("status")).to_contain_text("Summary saved locally")
    expect(get("location")).to_contain_text("Failure 1 of 2")
    get("next").press("Enter")
    expect(get("location")).to_contain_text("Failure 2 of 2")
    get("previous").press("Enter")
    expect(get("location")).to_contain_text("frames 3–5")
    get("cursor").press("Home")
    get("event-next").press("Enter")
    expect(get("event-label")).to_contain_text("1250 ms")
    get("cursor").press("End")
    expect(get("cursor")).to_have_value("16")
    get("graphs").locator("svg").first.click()
    expect(get("cursor")).to_have_value(re.compile("8|9"))
    get("results").get_by_text("All 2 failed intervals").press("Enter")
    page.locator('[data-interval="1"]').press("Enter")
    expect(get("cursor")).to_be_focused()
    expect(get("cursor")).to_have_value("11")
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    assert "HIDDEN_" not in page.locator("#main").inner_text()
    get("permission").check()
    with page.expect_download() as download:
        get("save").press("Enter")
    raw=download.value.path().read_bytes()
    assert b"HIDDEN_" not in raw
    record=json.loads(raw)
    assert record["input"]["channels"]==["Test <A>","Right"]
    assert record["input"]["rows"][0]==[500,2,2] and record["result"]["failures"]==4
    assert record["input"]["clockRecords"]==5
    history=page.evaluate("async()=> (await import('./js/store.mjs')).store.project.runs")
    assert history[0]["inputSha256"]==record["inputSHA256"]
    assert not any(word in json.dumps(history) for word in ("HIDDEN_","Test <A>","Right","windowSha256"))
    get("offset").fill("4")
    expect(get("results")).to_be_hidden()
    get("clear").press("Enter")
    get("file").set_input_files(dict(name="review.json",buffer=raw,mimeType="application/json"))
    expect(get("status")).to_contain_text("reproduced the recorded result")
    expect(get("location")).to_contain_text("Failure 1 of 2")
    record["input"]["rows"][0][1]+=1
    get("file").set_input_files(dict(name="bad.json",buffer=json.dumps(record).encode(),mimeType="application/json"))
    expect(get("source-status")).to_contain_text("fingerprint does not match")
    expect(get("share")).to_be_hidden()
    expect(get("settings")).to_be_hidden()
    get("file").set_input_files(pick(edf(gap=True)))
    expect(get("open")).to_be_enabled()
    get("open").press("Enter")
    expect(get("range-status")).to_contain_text("clock")
    expect(get("settings")).to_be_hidden()
    get("clear").press("Enter")
    assert not get("results").inner_text() and not errors,errors


root=Path(__file__).resolve().parents[1]/"web"
with ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory=root)) as server:
    Thread(target=server.serve_forever,daemon=True).start()
    base=f"http://127.0.0.1:{server.server_port}/"
    try:
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                args=["--no-sandbox","--disable-dev-shm-usage","--disable-gpu"])
            expect.set_options(timeout=90000)
            for width in (1440,390):
                page=browser.new_page(viewport={"width":width,"height":960},service_workers="block")
                page.set_default_timeout(90000)
                page.route("**/*",lambda r:r.continue_() if r.request.method=="GET" and r.request.url.startswith(base) else r.abort())
                check(page,base)
                print(width,"generated decoder and EDF+ checks passed",flush=True)
                page.close()
            browser.close()
    finally:
        server.shutdown()
