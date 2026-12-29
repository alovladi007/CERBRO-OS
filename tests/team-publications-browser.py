"""Generated account exercise. CEREBRO_TEST_REPLAYS=1 selects disposable PostgreSQL.
The routine file-store case verifies that sharing alone never offers publication review.
"""
from hashlib import sha256
import json
import os
from pathlib import Path
import secrets
import subprocess
import tempfile

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "http://127.0.0.1:4793"
LOCAL = "local-analysis-only-719"
TEAM = "Generated research group"
SERVER = """
import { createServer } from './server/server.mjs';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
const sync = {key:randomBytes(32).toString('hex'),registration:true,origin:process.env.TEST_ORIGIN};
let cluster, server;
try {
  if (process.env.CEREBRO_TEST_REPLAYS === '1') {
    const {startPostgres,unavailable} = await import('./tests/postgres-fixture.mjs');
    if (unavailable) throw Error(unavailable);
    const {PostgresStore} = await import('./server/sync-postgres.mjs');
    cluster = startPostgres();
    sync.databaseUrl = await cluster.database();
    sync.store = await PostgresStore.connect({databaseUrl:sync.databaseUrl,key:sync.key});
  } else sync.directory = process.env.TEST_STORE;
  server = createServer({log:false,sync,cacheBytes:4*1024*1024});
  server.listen(Number(new URL(sync.origin).port),'127.0.0.1');
  await once(server,'listening');
  const stopped = Promise.race([once(process.stdin,'end'),once(process,'SIGTERM')]);
  process.stdin.resume();
  console.log(cluster ? 'postgres' : 'file');
  await stopped;
} finally {
  try { if (server?.listening) await server.drain(); else await sync.store?.close(); }
  finally { cluster?.stop(); }
}
"""


def fingerprint(project):
    # Generated projects contain only strings, arrays, objects and small integers.
    data = json.dumps(project, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return sha256(data.encode()).hexdigest()


def profile(browser, errors, name, password, *, register=True, width=1280):
    page = browser.new_page(viewport={"width": width, "height": 910}, service_workers="block",
                            accept_downloads=True)
    page.set_default_timeout(60000)
    page.on("pageerror", lambda _: errors.append("uncaught page error"))

    def guard(route):
        request = route.request
        if request.url.startswith(ORIGIN + "/") and LOCAL not in (request.post_data or ""):
            route.continue_()
        else:
            errors.append("unexpected request or local-only data")
            route.abort()

    page.route("**/*", guard)
    page.goto(ORIGIN + "/app/#account")
    form = page.locator("#account-form")
    form.locator("[name=username]").fill(name)
    form.locator("[name=password]").fill(password)
    form.locator("[value=register]" if register else "[value=login]").click()
    if register:
        page.locator("#codes-done").click()
    page.locator("#sign-out").wait_for()
    return page


def join(owner, member, role):
    owner.locator("[data-invite-role]").select_option(role)
    owner.locator("[data-invite]").click()
    code = owner.locator(".recovery-codes").inner_text()
    owner.locator("#invite-done").click()
    member.locator("#team-join [name=code]").fill(code)
    member.locator("#team-join button").click()
    member.locator("[data-copy]").wait_for()
    owner.reload()
    owner.locator("#pub-panel").wait_for()


def choose(page, selector):
    options = page.locator(selector).locator('option:not([disabled]):not([value=""])')
    expect(options).to_have_count(1)
    page.locator(selector).select_option(options.first.evaluate("o => o.value"))


def submit(page, selector, action):
    with page.expect_response(lambda r: r.request.method == "POST"
                              and r.url.startswith(ORIGIN + "/api/sync/publications/")
                              and r.url.endswith("/" + action)) as event:
        page.locator(selector).click()
    assert event.value.ok, (action, event.value.status)
    return event.value.request.post_data_json


def publish(owner, revision):
    expected = owner.evaluate("""async ([version,local]) => {
      const {store} = await import('./js/store.mjs');
      const {projectForSync} = await import('./js/sync-project.mjs');
      const {createRun} = await import('./js/provenance.mjs');
      const run = await createRun('generated', {local}, {n:1});
      if (!await store.update(p => {
        p.notes = 'Generated <em>text</em> for review ' + version;
        p.protocols = [{id:'sample',template:'generic',title:'Review <em>plan</em>',
          version,question:'How many observations?',analysis:'Count version ' + version},
          {id:'portable',template:'review',title:'Revisión — 東京',version,
           question:'How many swaps were recovered?',selection:'Two reviewers'}];
        p.runs.push(run);
      })) throw Error('Unable to save the generated project.');
      return projectForSync(store.project);
    }""", [revision - 1, LOCAL])
    assert "runs" not in expected and LOCAL not in json.dumps(expected)
    owner.locator("#pub-team").select_option("0")
    choose(owner, "#pub-local")
    choose(owner, "#pub-reviewer")
    expect(owner.locator("#pub-reviewer option:checked")).to_contain_text("pubeditor")
    owner.locator("#pub-preview").click()
    preview = owner.locator("#pub-preview-body")
    expect(preview).to_contain_text(fingerprint(expected))
    assert json.loads(preview.locator("pre").text_content()) == expected
    expect(preview.locator("pre em")).to_have_count(0)
    expect(owner.locator("#pub-confirm")).not_to_be_checked()
    expect(owner.locator("#pub-publish")).to_be_disabled()
    owner.locator("#pub-confirm").check()
    posted = submit(owner, "#pub-publish", "publish")
    assert posted["project"] == expected and posted["baseRevision"] == revision - 1
    owner.get_by_text(f"Synced · revision {revision}", exact=True).wait_for()
    return expected


def inspect(page, count, revision, project, *, verdict="pending", can_decide=False):
    page.locator("#pub-team").select_option("0")
    choose(page, "#pub-project")
    page.locator("#pub-list").click()
    entries = page.locator("[data-pub-open]")
    expect(entries).to_have_count(count)
    index = count + 1 - revision  # The first ordinary share created revision 1.
    entries.nth(index).click()
    detail = page.locator("#pub-detail")
    expect(detail).to_have_attribute("data-revision", str(revision))
    expect(detail).to_have_attribute("data-current", "true" if index == 0 else "false")
    expect(detail).to_have_attribute("data-retired", "false")
    expect(detail).to_have_attribute("data-decision", verdict)
    snapshot = page.locator("#pub-snapshot")
    expect(snapshot).to_be_visible()
    assert json.loads(snapshot.text_content()) == project
    expect(snapshot.locator("em")).to_have_count(0)
    expect(page.locator("#pub-decide")).to_have_count(int(can_decide))
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert page.locator("#pub-panel").evaluate("e => e.scrollWidth <= e.clientWidth + 1")


def exported(page, project, revision, verdict=None):
    with page.expect_download() as event:
        page.locator("#pub-export").click()
    text = event.value.path().read_text(encoding="utf-8")
    data = json.loads(text)
    assert LOCAL not in text and data["project"] == project
    release = data["release"]
    assert release["projectHash"] == fingerprint(project) and release["revision"] == revision
    for key, field in [("teamId", "team"), ("projectId", "project"), ("id", "release")]:
        expect(page.locator(f"#pub-{field}-id")).to_have_text(release[key])
    if verdict is None:
        assert release["decision"] is None
    else:
        assert release["decision"]["verdict"] == verdict
    return text


def compare_saved(page, text, message):
    box = page.locator("#pub-handoff")
    if not box.evaluate("e => e.open"):
        box.locator("summary").press("Enter")
    page.locator("#pub-record").set_input_files(
        {"name": "saved.json", "mimeType": "application/json", "buffer": text.encode("utf-8")})
    page.locator("#pub-verify-record").press("Enter")
    expect(page.locator("#pub-record-status")).to_contain_text(message)


def compare_offline(page, text, project):
    # Make a genuine portable bundle with a supported calculation, without
    # inserting a run or a protocol into the recipient's workspace.
    checked = page.evaluate("""async draft => {
      const {publicComparison} = await import('../lib/public-comparison.mjs');
      const {createRun} = await import('./js/provenance.mjs');
      const {makeProjectBundle,serializeBundle} = await import('../lib/project-bundle.mjs');
      const m = await publicComparison({study:'routing',variant:'imagery'});
      const run = await createRun('public-comparison',m.input,m.result,{methodVersion:m.methodVersion,resultData:m});
      const bundle = await makeProjectBundle({protocols:[draft],papers:[],runs:[run]},{
        protocol:0,doi:'10.13026/C28G6P',runs:[0],record:{limitations:'Generated test.',
          failures:'None.',edits:'None.',exclusions:'None.',instructions:'Check the count.'}});
      return {raw:serializeBundle(bundle),hash:bundle.sha256};
    }""", project["protocols"][1])
    requests = []

    def track(request):
        if request.url.startswith(ORIGIN + "/api/"):
            requests.append(request.method)

    page.on("request", track)
    page.context.set_offline(True)
    try:
        compare_saved(page, text, "match the opened record")
        bad = json.loads(text)
        bad["project"]["notes"] += " altered"
        compare_saved(page, json.dumps(bad, ensure_ascii=False, indent=2) + "\n", "Cannot verify")
        page.locator("#pub-protocol").select_option("1")
        page.locator("#pub-bundle").set_input_files(
            {"name": "bundle.json", "mimeType": "application/json", "buffer": checked["raw"].encode("utf-8")})
        control = page.locator("#pub-verify-bundle")
        expect(control).to_be_disabled()
        page.locator("#pub-expected").fill(checked["hash"])
        control.press("Enter")
        result = page.locator("#pub-bundle-status")
        expect(result).to_contain_text("Exact numbered text match")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        page.locator("#pub-protocol").select_option("0")
        expect(result).to_have_text("")
        control.press("Enter")
        expect(result).to_contain_text("template or text differs")
        page.locator("#pub-expected").fill("f" * 64)
        expect(result).to_have_text("")
        control.press("Enter")
        expect(result).to_contain_text("Cannot verify")
        page.locator("#pub-clear-files").press("Enter")
        expect(result).to_have_text("")
        expect(page.locator("#pub-record-status")).to_have_text("")
        expect(page.locator("#pub-record")).to_have_value("")
        expect(page.locator("#pub-expected")).to_have_value("")
        expect(control).to_be_disabled()
        expect(page.locator("#pub-choice")).to_have_value("")
        expect(page.locator("#pub-read")).not_to_be_checked()
        expect(page.locator("#pub-decide")).to_be_disabled()
        assert not requests
    finally:
        page.context.set_offline(False)
        page.remove_listener("request", track)


def prepare(editor, verdict):
    choice, read = editor.locator("#pub-choice"), editor.locator("#pub-read")
    decide = editor.locator("#pub-decide")
    expect(choice).to_have_value("")
    expect(read).not_to_be_checked()
    expect(decide).to_be_disabled()
    choice.select_option(verdict)
    expect(decide).to_be_disabled()
    read.check()
    expect(decide).to_be_enabled()


def decide(editor, project, revision, verdict):
    prepare(editor, verdict)
    posted = submit(editor, "#pub-decide", "decide")
    assert posted == {"revision": revision, "projectHash": fingerprint(project), "verdict": verdict}
    expect(editor.locator("#pub-status")).to_contain_text("Decision recorded")
    expect(editor.locator("#pub-decide")).to_have_count(0)


def exercise(browser, errors, postgres):
    owner = profile(browser, errors, "pubowner", secrets.token_hex(20))
    owner.locator("#team-create [name=name]").fill(TEAM)
    owner.locator("#team-create button").click()
    owner.get_by_role("heading", name=TEAM).wait_for()
    owner.locator("[data-share]").first.click()
    owner.locator("#share-go").click()
    owner.locator("[data-remove]").wait_for()
    if not postgres:
        expect(owner.locator("#pub-panel,#pub-preview,#pub-list")).to_have_count(0)
        return

    password = secrets.token_hex(20)
    editor = profile(browser, errors, "pubeditor", password, width=390)
    join(owner, editor, "editor")
    first = publish(owner, 2)
    inspect(owner, 1, 2, first)
    pending = exported(owner, first, 2)
    editor.reload()
    inspect(editor, 1, 2, first, can_decide=True)
    exported(editor, first, 2)
    compare_offline(editor, pending, first)
    prepare(editor, "changes-requested")
    editor.locator("#pub-clear").click()
    expect(editor.locator("#pub-snapshot,#pub-decide")).to_have_count(0)
    inspect(editor, 1, 2, first, can_decide=True)
    decide(editor, first, 2, "accepted")
    editor.reload()
    inspect(editor, 1, 2, first, verdict="accepted")
    compare_saved(editor, pending, "Outdated record")
    accepted = exported(editor, first, 2, "accepted")
    editor.locator("#sign-out").click()
    editor.locator("#account-form").wait_for()
    editor.close()

    # Never keep three profiles alive. A viewer can read the pending snapshot
    # but must not be offered as a reviewer or allowed to accept it.
    viewer = profile(browser, errors, "pubviewer", secrets.token_hex(20))
    join(owner, viewer, "viewer")
    second = publish(owner, 3)
    assert fingerprint(first) != fingerprint(second)
    viewer.reload()
    inspect(viewer, 2, 3, second)
    compare_saved(viewer, accepted, "Different team, project, release or revision")
    expect(viewer.locator("#pub-preview:enabled,#pub-publish:enabled")).to_have_count(0)
    exported(viewer, second, 3)
    viewer.close()

    # Sign in from a new profile with no local project or browser storage.
    editor = profile(browser, errors, "pubeditor", password, register=False, width=390)
    inspect(editor, 2, 2, first, verdict="accepted")
    compare_saved(editor, accepted, "Outdated record")
    historical = exported(editor, first, 2, "accepted")
    compare_saved(editor, historical, "historical record")
    inspect(editor, 2, 3, second, can_decide=True)
    expect(editor.locator("#pub-record-status")).to_have_text("")
    decide(editor, second, 3, "changes-requested")
    owner.reload()
    inspect(owner, 2, 3, second, verdict="changes-requested")
    exported(owner, second, 3, "changes-requested")
    inspect(owner, 2, 2, first, verdict="accepted")


def run():
    postgres = os.environ.get("CEREBRO_TEST_REPLAYS") == "1"
    keep = {"PATH", "LD_LIBRARY_PATH", "POSTGRES_TEST_BIN", "POSTGRES_TEST_TCP", "LANG", "LC_ALL"}
    env = {k: v for k, v in os.environ.items() if k in keep}
    with tempfile.TemporaryDirectory() as tmp:
        env.update(TEST_STORE=tmp, TEST_ORIGIN=ORIGIN, CEREBRO_TEST_REPLAYS="1" if postgres else "0")
        proc = subprocess.Popen(["node", "--v8-pool-size=1", "--input-type=module", "-e", SERVER], env=env,
                                cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        try:
            assert proc.stdout.readline().strip() == (b"postgres" if postgres else b"file")
            errors = []
            with sync_playwright() as tool:
                browser = tool.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                    args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--renderer-process-limit=2"])
                try:
                    expect.set_options(timeout=60000)
                    exercise(browser, errors, postgres)
                    assert not errors, errors
                finally:
                    browser.close()
        finally:
            proc.stdin.close()
            status = proc.wait(timeout=60)
        assert status == 0
    print("PostgreSQL team publication review verified" if postgres else "File store hides team publication review")


if __name__ == "__main__":
    run()
