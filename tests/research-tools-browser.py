from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from pathlib import Path
from tempfile import TemporaryDirectory
import os
import json

tmp=TemporaryDirectory()
root=Path(tmp.name)
(root/'app').symlink_to(Path(__file__).resolve().parents[1]/'web/app',target_is_directory=True)
(root/'lib').symlink_to(Path(__file__).resolve().parents[1]/'web/lib',target_is_directory=True)
(root/'smoke.html').write_text('<main></main><script type="module">\nimport * as routes from \'./app/js/views/research-tools.mjs\';\nimport {store} from \'./app/js/store.mjs\';\nawait store.load();\nif(!store.project.papers.length)store.update(p=>p.papers.push({key:\'1\',title:\'Study A\',url:\'https://example.org/a\'}));\nroutes[location.hash.slice(1)](document.querySelector(\'main\'));\n</script>\n')
s=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=root));Thread(target=s.serve_forever,daemon=True).start()
with sync_playwright() as w:
 b=w.chromium.launch(executable_path=os.environ.get('CHROMIUM_BIN'),args=['--no-sandbox'])
 p=b.new_page()
 def go(route):
  p.goto('about:blank');p.goto(f'http://127.0.0.1:{s.server_port}/smoke.html#{route}');p.locator('main button').first.wait_for()
 go('journal')
 for key,v in {'citation':'Example','n0':'1','n1':'10','n2':'3','n3':'10','outcome':'Adverse event at one year'}.items():p.locator('[name='+key+']').fill(v)
 p.get_by_text('Calculate effects').click();assert 'Number needed: 5' in p.locator('[role=status]').inner_text()
 go('review')
 for k,v in [('first','include'),('second','exclude'),('resolution','include')]:p.locator('[name='+k+']').select_option(v)
 p.locator('[name=reason]').fill('Population meets protocol');p.get_by_text('Save record').click();p.get_by_text('Saved locally',exact=False).wait_for();p.reload();p.locator('[name=reason]').wait_for();assert p.locator('[name=reason]').input_value()=='Population meets protocol'
 p.evaluate("""async () => {
   const {store}=await import('/app/js/store.mjs');
   await store.update(p=>{
     p.papers.push({key:'2',title:'Study B',url:'https://example.org/b'});
     p.pairedReview.push({key:'2',first:'include',second:'include'});
   });
 }""")
 go('journal')
 for key in ['1','2']:
  p.locator('[data-included]').select_option(key)
  for index,value in enumerate(['2','20','4','20']):
   p.locator('[name=n'+str(index)+']').fill(value)
  p.locator('[name=outcome]').fill('Adverse event at one year')
  p.get_by_text('Calculate effects').click()
  p.get_by_text('Save appraisal to study').click()
  p.get_by_text('Saved to study',exact=False).wait_for()
 p.reload()
 p.locator('[data-pool] input').nth(1).wait_for()
 for box in p.locator('[data-pool] input').all():box.check()
 p.get_by_text('Pool selected risk differences').click()
 p.get_by_text('Common-effect risk difference: -10.00',exact=False).wait_for()
 with p.expect_download() as download:p.get_by_text('Export synthesis and source records').click()
 artifact=json.loads(Path(download.value.path()).read_text())
 assert artifact['analysis']['k']==2 and abs(artifact['analysis']['estimate']+.1)<1e-12
 assert artifact['studies'][0]['review']['reason']=='Population meets protocol'
 go('ml');p.locator('textarea').fill('outcome,risk\n1,0.9\n0,0.1');p.get_by_text('Estimate intervals').click();assert p.locator('tbody tr').count()==5
 go('landscape');p.locator('input').set_input_files({'name':'example.maf','mimeType':'text/plain','buffer':b'Hugo_Symbol\tTumor_Sample_Barcode\tVariant_Classification\tTranscript_ID\tProtein_position\nTP53\tA\tMissense\tTX1\t175\nTP53\tB\tMissense\tTX2\t99'});p.get_by_text('TP53',exact=True).wait_for()
 p.locator('[data-protein] canvas').wait_for()
 p.locator('[data-protein] select').select_option(label='TP53 / TX2')
 assert '1–99' in p.locator('[data-caption]').inner_text()
 go('oncology')
 p.route('https://clinicaltrials.gov/api/v2/studies?**',lambda route:route.fulfill(json={'totalCount':1,'studies':[{'protocolSection':{'identificationModule':{'nctId':'NCT12345678','briefTitle':'Example biomarker study'}}}]}))
 p.locator('[name=tumour]').fill('lung');p.locator('[name=marker]').fill('EGFR');p.get_by_text('Find trials').click();p.get_by_text('NCT12345678 — Example biomarker study').wait_for()
 with p.expect_download():p.get_by_text('Export tumour-board research brief').click()
 b.close()
s.shutdown()
tmp.cleanup()
print('All five browser workflows passed')
