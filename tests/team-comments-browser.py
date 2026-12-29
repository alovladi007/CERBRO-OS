"""Generated in-memory team discussion behind the real view and confirmation dialog."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread

from browser_wait import until
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SETUP = """async()=>{
  const {commentPanel,wireComments}=await import('./js/views/team-comments.mjs');
  const teams=[{id:'t',name:'Signal <img src=x>',role:'editor'},
    {id:'viewer',name:'Observer',role:'viewer'},{id:'owner',name:'Owner',role:'owner'},
    {id:'empty',name:'New team',role:'owner'}];
  const projects=[{id:'one',teamId:'t',name:'Noise pilot',revision:3},
    {id:'two',teamId:'t',name:'Second project',revision:4},
    {id:'three',teamId:'viewer',name:'Read project',revision:4},
    {id:'four',teamId:'owner',name:'Team project',revision:4},
    {id:'personal',name:'Personal copy',revision:7}];
  const screen=document.querySelector('main');
  screen.innerHTML=commentPanel(teams,projects);
  const row=(id,text,extra={})=>({id,parentId:null,revision:4,current:true,author:'Colleague',mine:false,
    createdAt:'2026-01-01T10:00:00Z',text,protocol:null,resolvedAt:null,
    canResolve:true,canReply:true,canDelete:true,...extra});
  const target={index:7,title:'Thresholds <script>',version:2};
  const state=window.mockDiscussion={reads:[],actions:[],posts:[
    row('a','Original finding <img src=x>',{author:'Researcher',mine:true,protocol:target}),
    row('b','Second opinion',{parentId:'a',author:'Former member'}),
    row('c','Earlier note',{mine:true,current:false,revision:2}),
    row('d','Independent question'),
  ]};
  const client={
    async comments(team,id) {
      state.reads.push([team,id]);
      const p=projects.find(p=>p.id===id && p.teamId===team);
      if (!p) throw Error('Wrong project');
      if (state.hold) await new Promise(resolve=>{state.release=resolve;});
      if (state.deny) throw Object.assign(Error('Forbidden'),{status:403});
      return {project:{name:p.name,revision:4,hash:'a'.repeat(64)},canWrite:true,targets:[target],
        comments:id==='two'?[]:structuredClone(state.posts)};
    },
    async commentAction(team,id,action,data) {
      state.actions.push({team,id,action,data});
      if (state.conflict) throw Object.assign(Error('Old revision'),{status:409});
      if (action==='post') state.posts.push(row('new'+state.actions.length,data.text,
        {mine:true,author:'Researcher',parentId:data.parentId,protocol:data.protocolIndex===7?target:null}));
      else if (action==='remove') state.posts=state.posts.filter(post=>post.id!==data.id);
      else state.posts.find(post=>post.id===data.id).resolvedAt=action==='resolve'?'2026-01-02T00:00:00Z':null;
      return {ok:true};
    }
  };
  wireComments(screen,teams,projects,client);
}"""


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    assert page.locator("#comment-panel").evaluate("el=>el.scrollWidth<=el.clientWidth+1")


def dialog_transitions(page):
    # Close events are queued. Reopen in the same task and deliver the first close
    # while the second confirmation is still awaiting an explicit decision.
    result=page.evaluate("""async()=>{
      const {confirmDialog}=await import('./js/ui.mjs');
      const dialog=document.querySelector('#dialog');
      const closed=()=>new Promise(resolve=>dialog.addEventListener('close',()=>resolve(),{once:true}));
      const first=confirmDialog('Discard this draft?');
      const firstClose=closed();
      dialog.querySelector('[data-cancel]').click();
      const cancelled=await first;
      const decisions=[];
      const next=confirmDialog('Post the next comment?').then(answer=>decisions.push(answer));
      await firstClose;
      // Run after every listener on the old close event has returned.
      await new Promise(requestAnimationFrame);
      const waiting=dialog.open && decisions.length===0;
      const secondClose=closed();
      const ok=dialog.querySelector('[data-ok]');
      ok.click();
      ok.click();
      await secondClose;
      await next;
      return {cancelled,waiting,decisions,open:dialog.open};
    }""")
    assert result=={"cancelled":False,"waiting":True,"decisions":[True],"open":False},result


def review(page,base):
    page.goto(base+"app/#library")
    page.locator("#lib-q").wait_for()
    dialog_transitions(page)
    page.evaluate(SETUP)
    refresh=page.locator("#comment-refresh")
    hide=page.locator("#comment-hide")
    teams=page.locator("#comment-team")
    project=page.locator("#comment-project")
    message=page.locator("#comment-message")
    body=page.locator("#comment-body")
    field=page.locator("#comment-text")
    post=page.locator("#comment-post")
    protocol=page.locator("#comment-protocol")
    confirm=page.locator("#dialog [data-ok]")
    root=page.locator('[data-comment-kind="root"]').filter(has_text="Original finding")
    other=page.locator('[data-comment-kind="root"]').filter(has_text="Independent question")
    assert page.evaluate("mockDiscussion.reads.length===0")
    expect(project.locator("option")).to_have_count(2)
    assert "Personal copy" not in project.inner_text()
    assert hide.is_disabled()
    fits(page)
    refresh.press("Enter")
    expect(body).to_contain_text("Original finding")
    expect(project.locator("option:checked")).to_have_text("Noise pilot · revision 4")
    assert not page.locator("#comment-panel img, #comment-panel script").count()
    assert not other.locator('[data-comment-action="remove"],[data-comment-action="resolve"]').count()
    assert field.get_attribute("maxlength")=="2000" and post.is_disabled()
    protocol.select_option("7")
    field.fill("  New finding <svg>  ")
    post.press("Enter")
    expect(page.locator("#dialog-body")).to_contain_text("Thresholds <script>")
    page.keyboard.press("Escape")
    expect(page.locator("#dialog")).to_be_hidden()
    assert page.evaluate("mockDiscussion.actions.length===0")
    expect(field).to_have_value("  New finding <svg>  ")
    post.press("Enter")
    expect(page.locator("#dialog")).to_be_visible()
    page.locator("#dialog [data-cancel]").press("Enter")
    assert page.evaluate("mockDiscussion.actions.length===0")
    expect(field).to_have_value("  New finding <svg>  ")
    post.press("Enter")
    expect(page.locator("#dialog")).to_be_visible()
    confirm.press("Enter")
    expect(message).to_contain_text("Comment posted")
    expect(body.get_by_text("New finding <svg>",exact=True)).to_have_count(1)
    assert page.evaluate("mockDiscussion.actions.length===1")
    first=page.evaluate("mockDiscussion.actions[0]")
    assert first=={"team":"t","id":"one","action":"post","data":{
        "revision":4,"hash":"a"*64,"text":"New finding <svg>","parentId":None,"protocolIndex":7}}
    assert not body.locator("svg").count()
    root.locator('[data-comment-action="reply"]').press("Enter")
    expect(field).to_be_focused()
    assert protocol.is_disabled()
    field.fill("Reply sentinel")
    post.press("Enter")
    confirm.press("Enter")
    expect(message).to_contain_text("Reply posted")
    assert page.evaluate("mockDiscussion.actions[1].data")=={
        "revision":4,"hash":"a"*64,"text":"Reply sentinel","parentId":"a","protocolIndex":None}
    fits(page)

    for action,notice in (("resolve","Thread closed"),("reopen","Thread reopened")):
        root.locator('[data-comment-action="'+action+'"]').press("Enter")
        confirm.press("Enter")
        expect(message).to_contain_text(notice)
        if action=="resolve":
            assert not root.locator('[data-comment-action="reply"]').count()
    page.locator("#comment-earlier summary").press("Enter")
    older=page.locator("#comment-earlier")
    expect(older.locator("button")).to_have_count(1)
    older.locator('[data-comment-action="remove"]').press("Enter")
    confirm.press("Enter")
    expect(older).to_have_count(0)
    assert page.evaluate("mockDiscussion.actions.at(-1).data")=={"revision":4,"hash":"a"*64,"id":"c"}
    root.locator('[data-comment-action="remove"]').press("Enter")
    expect(page.locator("#dialog-body")).to_contain_text("Replies will remain")
    confirm.press("Enter")
    missing=body.locator('[data-comment-thread="orphan"]')
    expect(missing).to_contain_text("Original comment unavailable")
    expect(missing).to_contain_text("Reply sentinel")
    expect(missing).to_contain_text("Former member")
    assert not missing.locator('[data-comment-action="reply"]').count()
    hide.press("Enter")
    expect(body).to_be_empty()
    expect(refresh).to_be_focused()
    assert page.evaluate("""async()=>{
      const {store}=await import('./js/store.mjs');
      return !store.exportJSON().includes('Reply sentinel') &&
        !JSON.stringify(localStorage).includes('Reply sentinel');
    }""")

    page.evaluate("mockDiscussion.hold=true")
    refresh.press("Enter")
    until(page, "typeof mockDiscussion.release==='function'", timeout=45000)
    project.select_option("1")
    page.evaluate("mockDiscussion.hold=false;mockDiscussion.release()")
    expect(body).to_be_empty()
    refresh.press("Enter")
    expect(body).to_contain_text("No comments on this revision")
    assert page.evaluate("mockDiscussion.reads.at(-1)")==["t","two"]
    before=page.evaluate("mockDiscussion.reads.length")
    teams.select_option("1")
    expect(body).to_be_empty()
    assert page.evaluate("mockDiscussion.reads.length")==before
    refresh.press("Enter")
    expect(body).to_contain_text("View only")
    assert not body.locator("form,button").count()
    teams.select_option("2")
    refresh.press("Enter")
    expect(other.locator('[data-comment-action="resolve"]')).to_have_count(1)
    expect(other.locator('[data-comment-action="remove"]')).to_have_count(1)
    page.evaluate("mockDiscussion.conflict=true")
    field.fill("Not confirmed")
    post.press("Enter")
    confirm.press("Enter")
    expect(message).to_contain_text("thread changed")
    assert post.is_disabled() and field.get_attribute("readonly") is not None
    page.evaluate("mockDiscussion.deny=true")
    refresh.press("Enter")
    expect(body).to_be_empty()
    expect(message).to_contain_text("Unable to open")
    teams.select_option("3")
    assert project.is_disabled() and refresh.is_disabled()
    fits(page)


def run():
    handler=partial(Quiet,directory=ROOT/"web")
    with ThreadingHTTPServer(("127.0.0.1",0),handler) as server:
        Thread(target=server.serve_forever,daemon=True).start()
        base=f"http://127.0.0.1:{server.server_port}/"
        try:
            with sync_playwright() as api:
                browser=api.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                    args=["--no-sandbox","--disable-gpu","--disable-dev-shm-usage","--renderer-process-limit=1"])
                for width in (1360,360):
                    page=browser.new_page(viewport={"width":width,"height":920},service_workers="block")
                    errors=[]
                    page.on("pageerror",lambda e:errors.append(str(e)))

                    def guard(route):
                        if route.request.method=="GET" and route.request.url.startswith(base) and "/api/" not in route.request.url:
                            route.continue_()
                        else:
                            errors.append("Unexpected request")
                            route.abort()

                    page.route("**/*",guard)
                    page.set_default_timeout(45000)
                    review(page,base)
                    assert not errors,errors
                    page.close()
                    print(width,"verified",flush=True)
                browser.close()
        finally:
            server.shutdown()


if __name__=="__main__":
    run()
