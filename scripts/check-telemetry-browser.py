"""Opt-in real recording check. Close the local HTTP server before selecting any private inputs."""
import os
import re
import sys
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

HOME = Path(__file__).resolve().parent
sys.path.insert(0,str(HOME))
from sleep_viewer_pairs import parse
from verify_telemetry_viewer import validate_roots, stamps, pins


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def main(index_root, signal_root):
    pins()
    validate_roots(index_root,signal_root)
    path = index_root/"index"
    original = stamps([path])
    assert path.stat().st_size < 1024**2
    rows = parse(path.read_bytes())["telemetry"]
    originals = [signal_root/k for k in (*rows[0], rows[1][1])]
    original.update(stamps(originals))
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
            args=["--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--disable-background-networking"])
        context=browser.new_context(viewport={"width":1440,"height":940})
        page=context.new_page()
        errors=[]
        page.on("pageerror",lambda error:errors.append("page error"))
        page.set_default_timeout(90000)
        expect.set_options(timeout=90000)
        with ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory=HOME.parent/"web")) as http:
            Thread(target=http.serve_forever,daemon=True).start()
            try:
                origin=f"http://127.0.0.1:{http.server_port}/"
                context.route("**/*",lambda r:r.continue_() if r.request.method=="GET" and
                    r.request.url.startswith(origin) else r.abort())
                page.goto(origin+"app/#research-labs/sleep-validation")
                page.locator("#night-file").wait_for()
                end=time.monotonic()+150
                while not page.evaluate("navigator.serviceWorker.controller !== null"):
                    assert time.monotonic()<end
                    page.wait_for_timeout(100)
                context.set_offline(True)
            finally:
                http.shutdown()
        page.reload(wait_until="domcontentloaded")
        get=lambda key: page.locator("#night-"+key)
        get("file").wait_for()
        # A reported online flag can survive emulation. Require a controlled reload
        # and an actual failure on a unique network-only resource with the server closed.
        assert page.evaluate("""async()=>{
            if(!navigator.serviceWorker.controller)return false;
            try{
                await fetch('/api/offline-probe-'+crypto.randomUUID(),{cache:'no-store'});
                return false;
            }catch(error){return error.name==='TypeError';}
        }""")
        print("Offline installation checked and HTTP server closed",flush=True)
        get("file").set_input_files([originals[0],originals[2]])
        get("load").press("Enter")
        expect(get("status")).to_contain_text("Checksums do not match")
        expect(get("controls")).to_be_hidden()
        get("clear").press("Enter")
        print("Mismatched pair rejected",flush=True)
        for width in (1440,390):
            page.set_viewport_size({"width":width,"height":930})
            get("file").set_input_files([originals[1],originals[0]])
            get("load").press("Enter")
            expect(get("status")).to_contain_text("Verified pair · Sleep Telemetry")
            expect(get("status")).to_contain_text("10 s EDF records")
            expect(get("metrics").locator(".metric")).to_have_count(4)
            expect(get("timeline").locator("svg")).to_have_count(1)
            expect(get("chart").locator("svg")).to_have_count(1)
            get("cursor").press("Home")
            expect(get("caption")).to_contain_text("Epoch 1 ·")
            expect(get("prev")).to_be_disabled()
            get("change").press("Enter")
            expect(get("caption")).to_have_text(re.compile(r"^Epoch (?!1 ·)[0-9]+ ·"))
            get("filter").select_option("retained")
            get("cursor").press("Home")
            get("change").press("Enter")
            expect(get("caption")).to_contain_text("Retained")
            get("lead").select_option("2")
            expect(get("caption")).to_contain_text("EOG horizontal span")
            expect(get("spans").locator("tbody tr")).to_have_count(3)
            expect(get("bands").locator("tbody tr")).to_have_count(6)
            get("cursor").press("End")
            expect(get("next")).to_be_disabled()
            maximum = get("cursor").get_attribute("max")
            expect(get("caption")).to_contain_text("Epoch "+maximum+" ·")
            get("index").fill("0")
            get("index").press("Tab")
            expect(get("status")).to_contain_text("Choose an epoch")
            get("timeline").locator("svg").click()
            expect(get("status")).to_contain_text("Verified pair")
            expect(get("chart").locator("svg")).to_have_count(1)
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
            get("clear").press("Enter")
            expect(get("controls")).to_be_hidden()
            expect(get("load")).to_be_disabled()
            expect(get("timeline").locator("svg")).to_have_count(0)
            expect(get("chart").locator("svg")).to_have_count(0)
            assert not get("caption").text_content()
            assert page.evaluate("""async()=>{for(const key of await caches.keys()){
              for(const r of await (await caches.open(key)).keys()){
                const path = new URL(r.url).pathname;
                if (/([a-f0-9]{64}|[.]edf$)/i.test(path)) return false;
              }}return true;}""")
            assert not errors
            print("Offline trace, first and last epoch, transitions, filters and clear checked at",width,flush=True)
        get("file").set_input_files(originals[:2])
        page.evaluate("""()=>{document.querySelector('#night-load').click();document.querySelector('#night-clear').click();}""")
        expect(get("controls")).to_be_hidden()
        expect(get("load")).to_be_disabled()
        expect(get("status")).to_contain_text("Cleared")
        assert not errors and stamps(original)==original
        browser.close()
    print("Cancelled a pending read. Input metadata unchanged.")


if __name__=="__main__":
    os.umask(0o077)
    if not __debug__ or len(sys.argv)!=3:
        sys.exit("Use an unoptimized interpreter and supply private index and Telemetry directories.")
    try:
        main(*map(Path,sys.argv[1:]))
    except Exception as exc:
        trace=exc.__traceback__
        while trace.tb_next and trace.tb_next.tb_frame.f_code.co_filename==__file__:
            trace=trace.tb_next
        sys.exit("Browser check stopped at line "+str(trace.tb_lineno)+" ("+type(exc).__name__+").")
