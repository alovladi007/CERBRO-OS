"""Check the eight sleep comparisons, keyboard controls, saved run and offline deep link."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright, expect
from browser_wait import until

ROOT = Path(__file__).resolve().parents[1]
REFERENCE = json.loads((ROOT / 'docs/SLEEP-TRANSFER-MIX-RESULTS.json').read_text())


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def verify(browser, base, width):
    page = browser.new_page(viewport={'width': width, 'height': 900},
                            service_workers='allow' if width == 390 else 'block')
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(90000)
    page.goto(base + 'app/#research-labs')
    page.locator('#lab-query').fill('Cassette')
    page.locator('a[href="#research-labs/sleep-transfer"]').press('Enter')
    summary = page.locator('#transfer-summary')
    scope, mix = page.locator('#transfer-scope'), page.locator('#transfer-mix')
    expect(scope).to_have_accessible_name('Recording window')
    expect(mix).to_have_accessible_name('Stage weights')
    expect(summary).to_contain_text('−0.48 pp')
    expect(page.locator('#transfer-explain')).to_contain_text('+5.82 pp')
    expect(page.locator('#sleep-transfer')).to_contain_text('−7.28 pp to +6.10 pp')
    mix.press('ArrowDown')
    expect(mix).to_be_focused()
    expect(summary).to_contain_text('−7.27 pp')
    expect(summary).to_contain_text('Reweighted scenario')
    for window, expected in REFERENCE['retained'].items():
        scope.select_option(window)
        for weight in ('observed', 'cassette', 'telemetry', 'equal'):
            mix.select_option(weight)
            expect(page.locator('.transfer-bar')).to_have_count(5)
            link = '#research-labs/reproduce/telemetry/sleepTransfer/' + window + '-' + weight
            expect(page.locator('#transfer-save')).to_have_attribute('href', link)
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
        with page.expect_download() as event:
            page.locator('#transfer-export').press('Enter')
        result = json.loads(event.value.path().read_text())
        assert result['selection'] == {'scope': window, 'mix': 'equal'}
        assert abs(result['profile']['telemetry']-expected['equalStages']['telemetry']) < 1e-12
    for button in page.locator('#sleep-transfer summary').all():
        button.press('Enter')
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    page.locator('#transfer-save').press('Enter')
    expect(page.locator('#pc-condition')).to_have_value('sleepContext-equal')
    expect(page.locator('#pc-results')).to_contain_text('-3.341654')
    page.locator('#pc-save').press('Enter')
    expect(page.locator('#pc-next')).to_be_visible()
    page.locator('#pc-study').press('Enter')
    expect(scope).to_have_value('sleepContext')
    expect(mix).to_have_value('equal')
    if width == 390:
        until(page, 'async () => Boolean((await navigator.serviceWorker.getRegistration())?.active)', timeout=120000)
        page.context.set_offline(True)
        page.reload()
        expect(summary).to_contain_text('−3.34 pp')
        assert page.evaluate("""async()=>(await import('./js/store.mjs')).store.project.runs
            .some(r=>r.input?.variant==='sleepContext-equal')""")
    page.goto(base+'app/#research-labs/sleep-transfer/other')
    expect(page.locator('#sleep-transfer')).to_contain_text('Unknown sleep comparison')
    expect(page.locator('#transfer-export')).to_have_count(0)
    assert not errors, errors
    page.context.close()
    print(width, 'transfer calculations verified', flush=True)


with ThreadingHTTPServer(('127.0.0.1', 0), partial(Static, directory=ROOT / 'web')) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN'),
                                         args=['--no-sandbox', '--disable-dev-shm-usage'])
            expect.set_options(timeout=90000)
            for width in (1440, 390):
                verify(browser, f'http://127.0.0.1:{server.server_port}/', width)
            browser.close()
    finally:
        server.shutdown()
