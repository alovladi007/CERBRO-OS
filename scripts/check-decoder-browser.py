"""Opt-in integration check on the first sorted Sleep Telemetry pair.

Run in a private environment with Python 3.12, local Playwright and Chromium.
    python -I -B scripts/check-decoder-browser.py "$CASSETTE" "$TELEMETRY"

Use the original authorized, read-only caches outside the checkout. No reports,
screenshots, traces, downloads or saved browser profiles. This exercises one
recording through the UI and does not replace the full EDF decoder audit.
"""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import os
from pathlib import Path
import re
import struct
import sys
from threading import Thread

# Playwright debug logs can include local paths and evaluation arguments.
for key in ("DEBUG", "PWDEBUG", "PW_TEST_TRACE_DIR"):
    os.environ.pop(key, None)

from playwright.sync_api import expect, sync_playwright

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import sleep_viewer_pairs as viewer
import verify_edf_decoder as audit

WEB = HERE.parent / "web"
RECEIPT = "cb059b847c0a5d011531e682bb0578a09847534e3e907201d936e1fd2fa57d1d"
BASE = (1, -0.5, 0.25)
EXCHANGE = (-0.5, 1, 0.25)


def progress(label):
    print("Decoder check · " + label, flush=True)


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def install(context, page):
    # Serve only the public tree. End the loopback service before any private read.
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=WEB)) as server:
        origin = f"http://127.0.0.1:{server.server_port}/"

        def route(r):
            if r.request.method == "GET" and r.request.url.startswith(origin):
                r.continue_()
            else:
                r.abort()

        context.route("**/*", route)
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            page.goto(origin + "app/#recording-replay")
            page.locator("#decoder-file").wait_for()
            page.wait_for_function("() => !!navigator.serviceWorker.controller", timeout=150000)
            context.set_offline(True)
        finally:
            server.shutdown()
            worker.join()
    reload_offline(page)
    assert page.evaluate(HISTORY) == []
    progress("server closed and offline installation reloaded")


def reload_offline(page):
    page.reload(wait_until="domcontentloaded")
    page.locator("#decoder-file").wait_for()
    # Chromium may retain the online hint. Permit the loopback GET through our
    # guard and require a real network failure on an uncached path bypassing SW.
    assert page.evaluate("""async () => {
      if (!navigator.serviceWorker.controller) return false;
      const url = '/api/disabled?probe=' + crypto.randomUUID();
      try {
        await fetch(url, {cache:'no-store', mode:'same-origin', credentials:'omit', redirect:'error'});
        return false;
      } catch (error) {
        return error.name === 'TypeError' && !error.message.startsWith('Blocked by Cerebro OS');
      }
    }""")


def select(page, path):
    # A path-based selector hands Chromium a local file. Wrap its Blob inside the
    # browser, without reading a whole EDF through Playwright or renaming on disk.
    page.evaluate("""() => {
      const picker = document.createElement('input');
      picker.type = 'file'; picker.hidden = true; picker.id = 'temporary-picker';
      document.body.append(picker);
    }""")
    picker = page.locator("#temporary-picker")
    picker.set_input_files(path)
    assert picker.evaluate("""picker => {
      try {
        const original = picker.files[0], transfer = new DataTransfer();
        transfer.items.add(new File([original], 'local.edf', {lastModified:0}));
        const target = document.querySelector('#decoder-file');
        target.files = transfer.files;
        if (target.files[0].name !== 'local.edf' || target.files[0].size !== original.size) return false;
        target.dispatchEvent(new Event('change', {bubbles:true}));
        return true;
      } finally { picker.value = ''; picker.remove(); }
    }""")


# Enforce an exact allowlist before returning summary numbers to the checker.
# No channel, row, event, configuration, filename or arbitrary text is allowed.
HISTORY = r"""async () => {
  const {store} = await import(new URL('js/store.mjs', document.baseURI).href);
  const keys = (obj, fields) => Object.keys(obj).length === fields.split(' ').length &&
    fields.split(' ').every(name => Object.hasOwn(obj, name));
  const output = [];
  for (const r of store.project.runs) {
    if (!keys(r, 'id at tool methodVersion provenanceSchema fingerprintEncoding inputSha256 resultSha256 fullResultSha256 input result')
        || typeof r.id !== 'string' || !/^[0-9a-f-]{36}$/.test(r.id) || new Date(r.at).toISOString() !== r.at
        || r.tool !== 'recording-replay' || r.methodVersion !== 'linear-replay-v1'
        || r.provenanceSchema !== 'cerebro-provenance-v2' || r.fingerprintEncoding !== 'JSON.stringify UTF-8 SHA-256'
        || ![r.inputSha256,r.resultSha256,r.fullResultSha256].every(h => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h))
        || !keys(r.input,'omitted') || r.input.omitted !== 'Raw data retained in memory only.'
        || !keys(r.result,'compared peak rms failures passed warmupSkipped intervals')
        || !Object.entries(r.result).every(([key,v]) => key === 'passed' ? typeof v === 'boolean' : Number.isFinite(v)))
      throw Error('Unexpected history format');
    const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(r.result)));
    if (Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('') !== r.resultSha256)
      throw Error('Summary fingerprint');
    output.push([r.inputSha256, r.fullResultSha256, r.result]);
  }
  return output.reverse();
}"""

# Walk every UI page in place, hashing only inclusive indices and elapsed times
# in the same order as the independent Python reference. Bound even a broken pager.
INTERVALS = """async panel => {
  const ranges = [], next = panel.querySelector('#decoder-newer');
  if (next) for (;;) {
    const rows = panel.querySelectorAll('#decoder-list tbody tr');
    if (!rows.length || rows.length > 12 || ranges.length >= 1500) throw Error('Pager');
    for (const row of rows) {
      const [,span,first,last] = Array.from(row.cells, c => c.textContent);
      const [a,b] = span.split('–').map(Number);
      ranges.push([a-1,b-1,+first,+last]);
    }
    if (next.disabled) break;
    next.click();
  }
  const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(ranges)));
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('');
}"""


def reference_frames(psg, calibration):
    """Point reads for the displayed source frames. No clock or identity text."""
    psg.seek(184)
    offset = int(psg.read(8))
    legacy = not psg.read(44).strip()
    psg.seek(252)
    n = int(psg.read(4))
    psg.seek(256 + 216*n)
    stride = 2*sum(int(psg.read(8)) for _ in range(n))

    def frame(index):
        assert 0 <= index < audit.COUNT
        record, sample = divmod(audit.START + index, 1000)
        values = []
        for channel, (low, high, lo, hi) in enumerate(calibration):
            psg.seek(offset + record*stride + 2*(channel*1000 + sample))
            raw, = struct.unpack("<h", psg.read(2))
            values.append(low + (raw-lo)*((high-low)/(hi-lo)))
        return values

    return legacy, frame


def displayed(text, value):
    # The human-readable tables use seven significant digits.
    assert math.isclose(float(text), value, rel_tol=5.1e-7, abs_tol=1e-12)


def check_frame(get, frame, i, case, lag):
    j = i-lag
    time = 10*(audit.START+i)
    assert get("cursor").input_value() == str(i+1)
    left, right = frame(i), frame(j)
    ref = EXCHANGE if case == "contrast" else BASE
    cand = EXCHANGE if case == "exchange" else BASE
    a, b = (v[0]*w[0] + v[1]*w[1] + v[2]*w[2] for v, w in ((left, ref), (right, cand)))
    state = "outside" if abs(b-a) > 1 else "within"
    assert get("cursor").get_attribute("aria-valuetext") == f"Frame {i+1}, {time} milliseconds, {state} tolerance"
    cells = get("current").locator("tbody td").all_text_contents()
    assert cells[:2] == [str(i+1), str(time)]
    for text, value in zip(cells[2:], (a, b, b-a), strict=True):
        displayed(text, value)
    table = get("components")
    assert table.locator("th").all_text_contents() == [
        "Channel", f"Ref. frame {i+1}", "Weight", f"Cand. frame {j+1}", "Weight"]
    rows = table.locator("tbody tr").evaluate_all("rs => rs.map(r => Array.from(r.cells,c => c.textContent))")
    for k, (row, name) in enumerate(zip(rows, audit.LABELS, strict=True)):
        assert row[0] == name and (float(row[2]), float(row[4])) == (ref[k], cand[k])
        displayed(row[1], left[k])
        displayed(row[3], right[k])


def check_results(get, frame, case, want):
    panel = get("results")
    expect(panel.locator("h2")).to_have_text("Within tolerance" if want["passed"] else "Outside tolerance")
    expect(panel).to_contain_text("Frame spacing 10 ms.")
    lag = want["warmupSkipped"]
    metrics = panel.locator(".metric")
    compared, failures, peak, rms = metrics.locator("strong").all_text_contents()
    assert compared == f"{want['compared']:,}" and failures == f"{want['failures']:,}"
    assert metrics.locator("small").all_text_contents()[:3] == [
        f"{lag} warm-up frames omitted", f"{want['intervals']:,} intervals", f"{want['worstMs']} ms"]
    displayed(peak, want["peak"])
    displayed(rms, want["rms"])
    assert panel.evaluate(INTERVALS) == want["boundaries"]
    expect(get("graphs").locator('svg[role="img"]')).to_have_count(2)
    expect(get("graphs").locator("svg circle")).to_have_count(3)
    panel.get_by_text("Weights and source frames", exact=True).press("Enter")
    expect(get("components")).to_be_visible()
    worst = want["worstMs"]//10 - audit.START
    check_frame(get, frame, worst, case, lag)
    get("cursor").press("Home")
    check_frame(get, frame, lag, case, lag)
    get("cursor").press("End")
    check_frame(get, frame, audit.COUNT-1, case, lag)
    get("peak").press("Enter")
    assert get("cursor").input_value() == str(worst+1)
    expect(get("permission")).not_to_be_checked()
    expect(get("save")).to_be_disabled()


def open_baseline(get, proof, legacy):
    get("open").press("Enter")
    expect(get("range-status")).to_contain_text("Selected window loaded")
    panel = get("settings")
    assert panel.locator(".metric strong").all_text_contents() == ["3", "3,000", "9750 ms", "39740 ms"]
    assert panel.locator("tbody td:first-child").all_text_contents() == [
        f"{i} · {label}" for i, label in enumerate(audit.LABELS, 1)]
    expect(panel).to_contain_text("records 1–4")
    window, layout = panel.locator("details code").all_text_contents()
    assert all(re.fullmatch("[a-f0-9]{64}", h) for h in (window, layout))
    if legacy:
        # Standard EDF has no annotation clock. Bind the browser window to
        # all native int16 codes independently recovered by audit.expected.
        data = ["edf-window-v1", layout, audit.LABELS, audit.START, audit.COUNT,
                None, 0, [], proof["digital"]]
        assert window == sha256(json.dumps(data, separators=(",", ":")).encode("ascii")).hexdigest()
    assert get("ref-name").input_value() == "reference" and get("cand-name").input_value() == "candidate"
    assert get("ref-delay").input_value() == get("cand-delay").input_value() == "0"
    get("tolerance").fill("1")
    for i, weight in enumerate(BASE):
        get(f"ref-{i}").fill(str(weight))
    get("copy").press("Enter")
    return window, layout


def exercise(page, path, proof, legacy, frame):
    get = lambda key: page.locator("#decoder-" + key)
    select(page, path)
    expect(get("source-status")).to_contain_text("Signal layout read")
    expect(get("group").locator("option:checked")).to_contain_text("100 Hz · uV")
    checked = get("members").locator("input:checked")
    assert checked.evaluate_all("xs => xs.map(x => +x.value)") == [0, 1, 2]
    get("offset").fill(str(audit.START))
    get("count").fill(str(audit.COUNT))
    expect(get("estimate")).to_contain_text("3 channels · 9,000 values · 9.75 to 39.75 s")
    history = []
    pins = None
    for width in (1440, 390):
        page.set_viewport_size({"width": width, "height": 930})
        for case in audit.CASES:
            if case in ("sham", "restore"):
                read = open_baseline(get, proof, legacy)
                assert pins is None or pins == read
                pins = read
            elif case == "exchange":
                get("swap").press("Enter")
            elif case == "delay":
                get("copy").press("Enter")
                get("cand-delay").fill("1")
            else:
                assert case == "contrast"
                get("ref-0").fill("-0.5")
                get("ref-1").fill("1")
            expect(get("results")).to_be_hidden()
            expect(get("share")).to_be_hidden()
            get("run").press("Enter")
            expect(get("status")).to_contain_text("Summary saved locally")
            want = proof[case]
            check_results(get, frame, case, want)
            assert page.evaluate("() => document.documentElement.scrollWidth <= innerWidth+1")
            saved = page.evaluate(HISTORY)
            assert saved[:-1] == history and saved[-1][0] == get("digest").text_content()
            summary = saved[-1][2]
            assert all(value == want[key] for key, value in summary.items() if key != "rms")
            assert abs(summary["rms"]-want["rms"]) <= 1e-12*(1+abs(want["rms"]))
            history = saved
            progress(f"{width}px {case} matched the reference")
        assert history[-1] == history[-5] and len({entry[0] for entry in history[-5:]}) == 4
    assert history[:5] == history[5:]
    get("clear").press("Enter")
    expect(get("source-status")).to_contain_text("Cleared the local input")
    for key in ("selection", "settings", "results", "share"):
        expect(get(key)).to_be_hidden()
    assert not any(get(key).text_content() for key in ("selection", "settings", "results", "digest"))
    assert not get("file").input_value() and not get("json").input_value()
    reload_offline(page)
    assert page.evaluate(HISTORY) == history
    assert page.evaluate("""async () => {
      for (const key of await caches.keys()) {
        for (const req of await (await caches.open(key)).keys()) {
          if (/[a-f0-9]{64}|[.]edf/i.test(req.url)) return false;
        }
      }
      return !document.querySelector('#temporary-picker') && !document.querySelector('#decoder-file').files.length;
    }""")
    progress("cleared input and verified summary-only history after offline reload")


def verify_private(page, index_root, signal_root):
    audit.validate_roots(index_root, signal_root)
    index = index_root / "index"
    original = audit.stamp(index.lstat())
    assert original[2] <= 1024**2
    with audit.verified(index, audit.INDEX, original) as stream:
        raw = stream.read()
    pairs = viewer.parse(raw)["telemetry"]
    assert viewer.module(pairs).encode() == (WEB / "lib/telemetry-pairs.mjs").read_bytes()
    audit.grouped_pairs(raw, pairs)
    pair = pairs[0]
    a, b = (signal_root / digest for digest in pair)
    with (audit.verified(a, pair[0], audit.stamp(a.lstat())) as psg,
          audit.verified(b, pair[1], audit.stamp(b.lstat())) as hypno):
        proof, calibration = audit.expected(psg, hypno)
        legacy, frame = reference_frames(psg, calibration)
        progress("release map, pair integrity and independent reference checked")
        exercise(page, a, proof, legacy, frame)
    audit.validate_roots(index_root, signal_root)
    assert audit.stamp(index.lstat()) == original


def main(index_root, signal_root):
    receipt = (HERE.parent / "docs/EDF-DECODER.json").read_bytes()
    assert sha256(receipt).hexdigest() == RECEIPT
    pins = audit.sources()
    assert json.loads(receipt)["sourcesSha256"] == pins
    progress("published method pins verified")
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
            args=["--disable-dev-shm-usage", "--disable-gpu", "--disable-background-networking"])
        try:
            context = browser.new_context(viewport={"width": 1440, "height": 930}, accept_downloads=False)
            try:
                errors = []
                page = context.new_page()
                page.on("pageerror", lambda _: errors.append("error"))
                page.on("download", lambda _: errors.append("download"))
                page.set_default_timeout(90000)
                expect.set_options(timeout=90000)
                install(context, page)
                assert not errors
                verify_private(page, index_root, signal_root)
                assert not errors and audit.sources() == pins
            finally:
                context.close()
        finally:
            browser.close()
    progress("input metadata unchanged and temporary browser closed")


if __name__ == "__main__":
    os.umask(0o077)
    if not __debug__ or len(sys.argv) != 3:
        sys.exit("Supply private index and Telemetry directories with an unoptimized interpreter.")
    try:
        main(*map(Path, sys.argv[1:]))
    except (Exception, KeyboardInterrupt) as exc:
        # Playwright and OS exception messages can include file paths or signal values.
        trace = exc.__traceback__
        while trace.tb_next and trace.tb_next.tb_frame.f_code.co_filename == __file__:
            trace = trace.tb_next
        sys.exit(f"Decoder check stopped at line {trace.tb_lineno} ({type(exc).__name__}).")
