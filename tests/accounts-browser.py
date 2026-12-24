"""Two people use accounts, recovery codes and a shared team in the real application."""
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
from playwright.sync_api import sync_playwright

server = """
import { createServer } from './server/server.mjs';
const port = 4701;
const sync = { directory:process.env.TEST_STORE, key:process.env.TEST_KEY,
  registration:true,  origin:'http://127.0.0.1:'+port };
const server = createServer({log:false, sync});
server.listen(port, '127.0.0.1', () => console.log('ready'));
process.on('SIGTERM', async () => { await server.drain(); process.exit(0); });
"""
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    proc = subprocess.Popen(["node", "--input-type=module", "-e", server],
                            cwd=Path(__file__).resolve().parents[1], stdout=subprocess.PIPE,
                            env={**os.environ, "TEST_STORE": tmp, "TEST_KEY": secrets.token_hex(32)})
    try:
        assert proc.stdout.readline().strip() == b"ready"
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"), args=["--no-sandbox"])
        def person(name, password):
            page = browser.new_context(viewport={"width": 1280, "height": 900}, accept_downloads=True).new_page()
            page.set_default_timeout(15000)
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("console", lambda m: errors.append(m.text) if "Content Security Policy" in m.text else None)
            page.goto(BASE + "/app/#account")
            page.locator("#account-form [name=username]").fill(name)
            page.locator("#account-form [name=password]").fill(password)
            page.locator("#account-form [value=register]").click()
            page.locator(".recovery-codes").wait_for()
            codes = page.locator(".recovery-codes").inner_text().split()
            assert len(codes) == 8
            page.locator("#codes-done").click()
            page.locator("#sign-out").wait_for()
            return page, codes

        BASE, errors, first = "http://127.0.0.1:4701", [], secrets.token_hex(20)
        ada, codes = person("ada", first)
        ben, _ = person("ben", secrets.token_hex(20))

        ada.locator("#team-create [name=name]").fill("Tau <b>lab</b>")
        ada.locator("#team-create button").click()
        ada.get_by_role("heading", name="Tau <b>lab</b>").wait_for()  # shown as text, never as markup
        ada.locator("[data-invite-role]").select_option("viewer")
        ada.locator("[data-invite]").click()
        code = ada.locator(".recovery-codes").inner_text()
        ada.locator("#invite-done").click()
        assert ada.locator(".recovery-codes").count() == 0
        ada.locator("[data-share]").first.click()
        ada.locator("#share-go").click()
        ada.locator("[data-remove]").wait_for()

        ben.locator("#team-join [name=code]").fill(code)
        ben.locator("#team-join button").click()
        ben.locator("[data-copy]").wait_for()
        assert ben.locator("[data-remove]").count() == 0 and ben.locator("[data-share]").count() == 0
        ben.locator("[data-copy]").click()
        ben.get_by_text("Synced · revision 1").wait_for()

        ada.reload()
        ada.locator("[data-role][aria-label='Role for ben']").select_option("editor")
        ada.get_by_text("Role changed.").wait_for()
        ben.locator("#refresh-sync").click()
        ben.locator("[data-remove]").wait_for()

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
        proc.wait(timeout=10)
