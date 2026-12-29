"""Chromium module-worker controls on synthetic buffers. No local images or remote requests."""
import gzip
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import struct
from threading import Thread

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
MODULE = ROOT / 'web/lib/extension-masks.mjs'
WORKER = r"""
import { readExtensionMask } from '/extension-masks.mjs';
import { parseLesionMask } from '/lesion-masks.mjs';
const check = x => { if (!x) throw Error('control'); };
class SlicesOnly extends Blob {
  arrayBuffer() { throw Error('whole file'); }
  slice(a,b) { check(b-a<=8192); return super.slice(a,b); }
}
async function refuses(input,opts,reason) {
  try { await readExtensionMask(input,opts); }
  catch (e) { check(reason===null || e.message===reason); return; }
  throw Error('unexpected success');
}
self.onmessage = async event => {
  try {
    const [plain,compressed,missing,conflict,corrupt] =
      event.data.map(data=>new SlicesOnly([new Uint8Array(data)]));
    const raw=await readExtensionMask(plain,{gzip:false});
    const gz=await readExtensionMask(compressed);
    for (const result of [raw,gz]) {
      check(result.blocks===2 && result.offset===8560 && result.count===12);
      check(result.voxelVolumeMm3===6 && result.affine[2][2]===-3);
      check(result.foreground.join(',')==='1,6,11');
    }
    check(raw.little && !gz.little);
    const head=await readExtensionMask(compressed,{headerOnly:true});
    check(!Object.hasOwn(head,'foreground') && head.blocks===2);
    let pulls=0;
    const source=new ReadableStream({async pull(out) {
      check(++pulls===1);
      out.enqueue(new Uint8Array(await missing.slice(0,352).arrayBuffer()));
    }},{highWaterMark:0});
    await refuses(source,{gzip:false,storedBytes:364},'missingUnits');
    check(pulls===1);
    await refuses(conflict,{gzip:false},'conflict');
    await refuses(corrupt,{},null);
    const ctl = new AbortController();
    ctl.abort();
    let cancelled=false;
    try { await readExtensionMask(plain,{gzip:false,signal:ctl.signal}); }
    catch(e) { cancelled=e.name==='AbortError'; }
    check(cancelled);
    let rejected=false;
    try { parseLesionMask(new Uint8Array(event.data[0])); } catch { rejected=true; }
    check(rejected);
    postMessage({passed:true});
  } catch { postMessage({passed:false}); }
};
"""
LAUNCH = """
async inputs => {
  const worker = new Worker('/worker.mjs',{type:'module'});
  try {
    return await new Promise((resolve,reject) => {
      const timer=setTimeout(()=>reject(Error('worker timeout')),45000);
      worker.onmessage=e=>{clearTimeout(timer);resolve(e.data);};
      worker.onerror=()=>{clearTimeout(timer);reject(Error('worker error'));};
      worker.postMessage(inputs);
    });
  } finally { worker.terminate(); }
}
"""


def image(order):
    b = bytearray(8560 + 24)
    def put(offset, fmt, *values):
        struct.pack_into(order + fmt, b, offset, *values)
    put(0, 'i', 348)
    put(40, '8h', 3, 2, 3, 2, 1, 1, 1, 1)
    put(70, 'hh', 4, 16)
    put(76, '4f', -1, 1, 2, 3)
    put(108, 'ff', 8560, 1)
    put(123, 'B', 2)
    put(252, 'hh', 1, 1)
    put(280, '12f', 1, 0, 0, 0, 0, 2, 0, 0, 0, 0, -3, 0)
    put(344, '4sB', b'n+1\0', 1)
    put(352, 'ii', 8192, 0)
    b[360:8544] = bytes([255]) * 8184
    put(8544, 'ii', 16, 44)
    for i in (1, 6, 11):
        put(8560 + i*2, 'h', 1)
    return b


def examples():
    raw = image('<')
    compressed = gzip.compress(bytes(image('>')), mtime=0)
    missing = raw[:352]
    missing[123] = missing[348] = 0
    struct.pack_into('<f', missing, 108, 352)
    conflict = raw.copy()
    struct.pack_into('<f', conflict, 292, 1)
    corrupt = bytearray(compressed)
    corrupt[-8] ^= 1
    return [list(s) for s in (raw, compressed, missing, conflict, corrupt)]


ASSETS = {'/': b'<!doctype html><title>Generated controls</title>',
          '/worker.mjs': WORKER.encode(), '/extension-masks.mjs': MODULE.read_bytes(),
          '/lesion-masks.mjs': (MODULE.parent / 'lesion-masks.mjs').read_bytes()}


class Control(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path not in ASSETS:
            return self.send_error(404)
        data = ASSETS[self.path]
        self.send_response(200)
        self.send_header('Content-Type', 'text/html' if self.path == '/' else 'text/javascript')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


def run():
    with ThreadingHTTPServer(('127.0.0.1', 0), Control) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        origin = f'http://127.0.0.1:{server.server_port}/'
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN'),
                    args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
                try:
                    page = browser.new_page(service_workers='block')
                    page.set_default_timeout(120000)
                    blocked, errors = [], []
                    page.on('pageerror', lambda error: errors.append(True))

                    def local(route):
                        if route.request.method == 'GET' and route.request.url.startswith(origin):
                            route.continue_()
                        else:
                            blocked.append(True)
                            route.abort()

                    page.context.route('**/*', local)
                    page.goto(origin)
                    result = page.evaluate(LAUNCH, examples())
                    if blocked or errors or result != {'passed':True}:
                        raise ValueError('Generated browser checks failed')
                    return {'schema':'cerebro-mask-worker-controls-v1', 'engine':'Chromium',
                            'version':browser.version, 'status':'passed',
                            'readerSha256':sha256(ASSETS['/extension-masks.mjs']).hexdigest(),
                            'legacySha256':sha256(ASSETS['/lesion-masks.mjs']).hexdigest(),
                            'fixtureSha256':sha256(Path(__file__).read_bytes()).hexdigest()}
                finally:
                    browser.close()
        finally:
            server.shutdown()


if __name__ == '__main__':
    print(json.dumps(run(), sort_keys=True))
