"""Real IndexedDB transaction and recovery checks with two Chromium tabs."""
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
import os
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / 'web'
server = ThreadingHTTPServer(('127.0.0.1', 4701), partial(SimpleHTTPRequestHandler, directory=str(root)))
Thread(target=server.serve_forever, daemon=True).start()
try:
    with sync_playwright() as p:
        chromium = os.environ.get('CHROMIUM_EXECUTABLE')
        browser = p.chromium.launch(executable_path=chromium, args=['--no-sandbox'] if chromium else [])
        context = browser.new_context()
        a, b = context.new_page(), context.new_page()
        for page in (a,b):
            page.goto('http://127.0.0.1:4701/robots.txt')
            page.evaluate("""async () => {
              const {createWorkspaceStore}=await import('/app/js/store.mjs');
              window.ws=createWorkspaceStore(); await ws.load();
            }""")
        assert a.evaluate("async () => {ws.project.notes='first'; return ws.save();}")
        assert not b.evaluate("async () => {ws.project.notes='stale'; return ws.save();}")
        assert b.evaluate("ws.recovery.reason").startswith("Another tab")
        assert b.evaluate("ws.project.notes") == "stale"
        assert a.evaluate("async () => {const {createWorkspaceStore}=await import('/app/js/store.mjs'); const fresh=createWorkspaceStore(); await fresh.load(); return fresh.project.notes;}") == 'first'
        context.close()
        context = browser.new_context()
        page = context.new_page()
        page.goto('http://127.0.0.1:4701/robots.txt')
        assert page.evaluate("""async () => {
            const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('cerebro-os',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
            await new Promise(resolve=>{const tx=db.transaction('kv','readwrite');tx.objectStore('kv').put(false,'workspace');tx.oncomplete=resolve;});db.close();
            const {createWorkspaceStore}=await import('/app/js/store.mjs'); const ws=createWorkspaceStore(); await ws.load();
            if(!ws.recovery || ws.exportRecovery()!=='false' || await ws.save()) return false;
            const backup=createWorkspaceStore().state;
            if(!await ws.restore(backup)) return false;
            const fresh=createWorkspaceStore();await fresh.load();return !fresh.recovery && fresh.state.activeProjectId===backup.activeProjectId;
        }""")
        browser.close()
finally:
    server.shutdown()
print("Workspace browser checks passed")
