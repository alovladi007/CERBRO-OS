"""Two people use accounts, recovery codes and a shared team in the real application."""
import os
import json
from pathlib import Path
import secrets
import subprocess
import tempfile
from browser_wait import until
from playwright.sync_api import expect, sync_playwright

server = """
import { createServer } from './server/server.mjs';
const port = 4701;
const sync = { directory:process.env.TEST_STORE, key:process.env.TEST_KEY,
  registration:true,  origin:'http://127.0.0.1:'+port };
let cluster;
if (process.env.CEREBRO_TEST_REPLAYS === '1') {
  const {startPostgres} = await import('./tests/postgres-fixture.mjs');
  const {PostgresStore} = await import('./server/sync-postgres.mjs');
  const {workerConfig,pollOne} = await import('./scripts/replay-worker.mjs');
  sync.replayMethods = 'chb-annotations';
  const config = workerConfig({...process.env,REPLAY_METHODS:sync.replayMethods,REPLAY_CHB_DIR:process.env.CHB_ANNOTATIONS_DIR});
  cluster = startPostgres();
  sync.databaseUrl = await cluster.database();
  sync.store = await PostgresStore.connect({databaseUrl:sync.databaseUrl,key:sync.key});
  process.stdin.once('data',async () => console.log((await pollOne(sync.store.pool,config))?.outcome || 'no job'));
}
const server = createServer({log:false, sync});
server.listen(port, '127.0.0.1', () => console.log('ready'));
process.on('SIGTERM', async () => { await server.drain(); cluster?.stop(); process.exit(0); });
"""
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    proc = subprocess.Popen(["node", "--input-type=module", "-e", server],
                            cwd=Path(__file__).resolve().parents[1], stdout=subprocess.PIPE, stdin=subprocess.PIPE,
                            env={**os.environ, "TEST_STORE": tmp, "TEST_KEY": secrets.token_hex(32)})
    try:
        assert proc.stdout.readline().strip() == b"ready"
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"), args=["--no-sandbox"])
        def codes_cleared(page):
            expect(page.locator("#dialog")).to_be_hidden()
            # Check actual removal without printing generated codes on failure.
            assert page.evaluate("""()=>!document.querySelector('.recovery-codes,#codes-download,#invite-done')
                && document.querySelector('#dialog-body').textContent===''""")

        def person(name, password, *, escape=False):
            page = browser.new_context(viewport={"width": 1280, "height": 900}, accept_downloads=True, service_workers="block").new_page()
            page.set_default_timeout(90000)
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("console", lambda m: errors.append(m.text) if "Content Security Policy" in m.text else None)
            page.goto(BASE + "/app/#account")
            page.locator("#account-form [name=username]").fill(name)
            page.locator("#account-form [name=password]").fill(password)
            page.locator("#account-form [value=register]").click()
            page.locator(".recovery-codes").wait_for()
            codes = page.locator(".recovery-codes").inner_text().split()
            assert len(codes) == 8
            if escape:
                page.keyboard.press("Escape")
            else:
                page.locator("#codes-done").click()
            codes_cleared(page)
            page.locator("#sign-out").wait_for()
            return page, codes

        BASE, errors, first = "http://127.0.0.1:4701", [], secrets.token_hex(20)
        ada, codes = person("ada", first)
        ben, _ = person("ben", secrets.token_hex(20), escape=True)

        ada.locator("#team-create [name=name]").fill("Tau <b>lab</b>")
        ada.locator("#team-create button").click()
        ada.get_by_role("heading", name="Tau <b>lab</b>").wait_for()  # shown as text, never as markup
        ada.locator("[data-invite-role]").select_option("viewer")
        ada.locator("[data-invite]").click()
        code = ada.locator(".recovery-codes").inner_text()
        # Reuse the dialog immediately after dismissing the code. The old close
        # event must leave the new share prompt intact.
        expect(ada.locator("[data-share]").first).to_be_enabled(timeout=90000)
        ada.evaluate("""()=>{
          const dialog=document.querySelector('#dialog');
          let cleared=false;
          dialog.addEventListener('close',()=>requestAnimationFrame(()=>{
            window.inviteTransition=cleared && !!dialog.querySelector('#share-go');
          }),{once:true});
          document.querySelector('#invite-done').addEventListener('click',()=>queueMicrotask(()=>{
            cleared=!document.querySelector('.recovery-codes,#invite-done') &&
              !document.querySelector('#dialog-body').textContent;
            document.querySelector('[data-share]').click();
          }),{once:true});
        }""")
        ada.locator("#invite-done").click()
        until(ada, "typeof window.inviteTransition==='boolean'")
        assert ada.evaluate("window.inviteTransition")
        assert ada.locator(".recovery-codes").count() == 0
        expect(ada.locator("#dialog[open] #share-go")).to_be_visible()
        ada.locator("#share-cancel").click()
        ada.locator("[data-share]").first.click()
        ada.locator("#share-go").click()
        ada.locator("[data-remove]").wait_for()

        ben.locator("#team-join [name=code]").fill(code)
        ben.locator("#team-join button").click()
        ben.locator("[data-copy]").wait_for()
        assert ben.locator("[data-remove]").count() == 0 and ben.locator("[data-share]").count() == 0
        ben.locator("[data-copy]").click()
        ben.get_by_text("Synced · revision 1").wait_for()

        if os.environ.get("CEREBRO_TEST_REPLAYS") == "1":
            ada.locator("#comment-refresh").click()
            ada.locator("#comment-text").fill("Question <b>one</b>")
            ada.locator("#comment-post").click()
            ada.locator("[data-ok]").click()
            ada.locator("[data-comment-action=resolve]").wait_for()
            ben.locator("#comment-refresh").click()
            ben.locator("#comment-body").get_by_text("Question <b>one</b>", exact=True).wait_for()
            assert ben.locator("#comment-form,[data-comment-action]").count() == 0
        else:
            assert ada.locator("#comment-panel").count() == 0

        ada.reload()
        ada.locator("[data-role][aria-label='Role for ben']").select_option("editor")
        ada.get_by_text("Role changed.").wait_for()
        ben.locator("#refresh-sync").click()
        ben.locator("[data-remove]").wait_for()

        if os.environ.get("CEREBRO_TEST_REPLAYS") == "1":
            ben.locator("#comment-refresh").click()
            ben.locator("[data-comment-action=reply]").click()
            ben.locator("#comment-text").fill("Reply from editor")
            ben.locator("#comment-post").click()
            ben.locator("[data-ok]").click()
            ben.locator("#comment-body").get_by_text("Reply from editor", exact=True).wait_for()
            assert ben.locator("[data-comment-action=resolve]").count() == 0
            ada.locator("#comment-refresh").click()
            ada.locator("#comment-body").get_by_text("Reply from editor", exact=True).wait_for()
            ada.locator("[data-comment-action=resolve]").click()
            ada.locator("[data-ok]").click()
            ada.locator("[data-comment-action=reopen]").wait_for()
            ben.locator("#comment-refresh").click()
            ben.locator("#comment-current").wait_for()
            assert ben.locator("[data-comment-action=reply]").count() == 0
            print("Team viewer, editor reply and owner resolution passed")
            ada.locator("#replay-form button").click()
            ada.locator("#replay-body").get_by_text("Queued", exact=True).wait_for()
            proc.stdin.write(b"claim\n")
            proc.stdin.flush()
            assert proc.stdout.readline().strip() == b"verified"
            ada.locator("#replay-refresh").click()
            ada.get_by_text("Needs another reviewer", exact=True).wait_for()
            assert ada.locator("[data-replay-action=accepted]").count() == 0
            ben.locator("#replay-refresh").click()
            ben.locator("[data-replay-action=accepted]").click()
            ben.locator("[data-ok]").click()
            ben.locator("#replay-body").get_by_text("Accepted", exact=True).wait_for()
            with ben.expect_download() as event:
                ben.locator("[data-replay-action=export]").click()
            text = event.value.path().read_text()
            receipt = json.loads(text)
            assert receipt["schema"] == "cerebro-team-replay-v1"
            assert receipt["review"]["verdict"] == "accepted"
            assert receipt["result"]["fingerprint"] == receipt["method"]["expected"]
            assert all(field not in text for field in ["Tau <b>", "teamId", "projectId", "lease", "requester"])
            ben.set_viewport_size({"width":390,"height":844})
            assert ben.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
            print("Public analysis, independent review and receipt export passed")

        if os.environ.get("SHOT"):
            ada.wait_for_timeout(500)
            ada.screenshot(path=os.environ["SHOT"], full_page=True)

        ada.locator("#sign-out").click()
        ada.locator(".account-more summary").click()
        ada.locator("#recover-form [name=username]").fill("ada")
        ada.locator("#recover-form [name=code]").fill("WRONG-CODE")
        ada.locator("#recover-form [name=password]").fill(secrets.token_hex(20))
        ada.locator("#recover-form button").click()
        ada.get_by_text("Username or recovery code is incorrect.").wait_for()
        ada.locator("#recover-form [name=code]").fill(codes[0])
        ada.locator("#recover-form button").click()
        ada.get_by_text("7 unused recovery codes").wait_for()
        assert ada.evaluate("document.documentElement.scrollWidth <= innerWidth")
        ada.set_viewport_size({"width": 390, "height": 844})
        assert ada.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert not errors, errors
        browser.close()
        print("Accounts, recovery, team invitation, roles and sharing passed")
    finally:
        proc.terminate()
        proc.wait(timeout=60)
