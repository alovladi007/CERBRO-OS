"""Generated scripts exercise the qualification runner. No browser or real files required."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import os
import shutil
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = """import os,sys
from pathlib import Path
from browser_wait import fixture
p=Path.cwd().parent
assert Path(sys.argv[0]).name==Path(__file__).name and fixture==1
assert os.getenv('CHROMIUM_EXECUTABLE')==os.getenv('CHROMIUM_BIN')==str(p/'bin/fixture')
assert not any(x in os.environ for x in ['CEREBRO_TEST_REPLAYS','SLEEP_PRIVATE','PHANTOM_NPZ','DATABASE_URL','PYTHONPATH'])
with (p/'visits').open('a') as f: f.write(Path(__file__).stem+'\\n')
if (p/'early').exists(): sys.exit(0)
if (p/'error').exists(): raise RuntimeError('protected-identifier')
"""


class BrowserQualification(unittest.TestCase):
    def setUp(self):
        scratch=TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        home=self.home=Path(scratch.name).resolve()
        src=self.src=home/'candidate'
        self.state=home/'ledger'
        tests=src/'tests'
        for d in [tests,src/'scripts',src/'integrations/tiny',self.state,home/'bin']:
            d.mkdir(mode=0o700,parents=True)
        for tool in ('node','fixture'):
            p=home/'bin'/tool
            p.write_text('generated')
            p.chmod(0o700)
        self.env=dict(HOME=str(home),PATH=str(home/'bin'),CHROMIUM_BIN=str(home/'bin/fixture'),
                      DATABASE_URL='protected-identifier',SLEEP_PRIVATE='protected-identifier',
                      PHANTOM_NPZ='protected-identifier',PYTHONPATH='protected-identifier',CEREBRO_TEST_REPLAYS='1')
        for script in ('browser_qualification.py','qualification_resume.py','qualification.py'):
            shutil.copyfile(ROOT/'scripts'/script,src/'scripts'/script)
        (tests/'browser_wait.py').write_text('fixture=1')
        for label in ('alpha','beta'):
            (tests/(label+'-browser.py')).write_text(SCRIPT)
        (tests/'phantom-review-browser.py').write_text("import os\npath=os.environ['PHANTOM_NPZ']\nraise AssertionError()")
        (tests/'local.test.mjs').touch()
        (src/'integrations/tiny/example.test.mjs').touch()
        stub="import unittest\nclass Local(unittest.TestCase):\n    def test_check(self): pass\n"
        (tests/'test_one.py').write_text(stub)
        (tests/'test_two.py').write_text(stub+'import torch\n')
        (src/'package.json').write_text(json.dumps(dict(scripts=dict(test='node --test tests/*.test.mjs integrations/*/*.test.mjs'))))
        def git(*args):
            return subprocess.check_output(['git','-C',str(src),'-c','core.hooksPath=/dev/null',
                '-c','user.name=Fixture','-c','user.email=fixture@example.invalid',*args],
                env=dict(PATH=os.defpath,GIT_CONFIG_NOSYSTEM='1',GIT_CONFIG_GLOBAL=os.devnull),
                stderr=subprocess.DEVNULL,timeout=30).decode().strip()
        git('init','-q')
        git('add','.')
        git('commit','-qm','check')
        self.commit,self.tree=git('rev-parse','HEAD','HEAD^{tree}').splitlines()
        shutil.copytree(src, home/'archive',ignore=shutil.ignore_patterns('.git'))

    def run_cli(self,expected,action='start',head=None,*args,archive=False):
        root=self.home/'archive' if archive else self.src
        cmd=[sys.executable,'-I','-B',str(root/'scripts/browser_qualification.py'),action,
             str(self.state),'--commit',self.commit,'--tree',self.tree,*args]
        if archive:
            cmd.append('--archive')
        if head:
            cmd.extend(['--checkpoint-sha256',head])
        p=subprocess.run(cmd,capture_output=True,text=True,env=self.env,timeout=45)
        self.assertEqual(p.stderr,'')
        self.assertNotIn(str(self.home),p.stdout)
        self.assertNotIn('protected-identifier',p.stdout)
        data=json.loads(p.stdout)
        self.assertEqual(expected,data['status'],data)
        self.assertEqual(p.returncode,{'complete':0,'paused':2}.get(expected,1))
        return data

    def test_partial_discovery_resume_metadata_and_strict_verification(self):
        a=self.run_cli('paused','start',None,'--only','tests/beta-browser.py')
        self.assertEqual(a['unverified'],['tests/alpha-browser.py'])
        self.assertEqual(a['privateFixturesRun'],0)
        head=a['checkpointSha256']
        b=self.run_cli('complete','resume',head,archive=True)
        self.assertEqual(b['creditedSuites'],2)
        self.assertEqual(b['outcomes'],{'passed':2})
        self.run_cli('hold','verify',head)
        c=self.run_cli('complete','verify',b['checkpointSha256'])
        self.assertEqual(c['attemptsThisInvocation'],0)
        self.assertEqual((self.home/'visits').read_text().splitlines(),['beta-browser','alpha-browser'])

    def test_exit_without_proof_and_failed_runs_remain_in_history(self):
        (self.home/'early').touch()
        a=self.run_cli('paused','start',None,'--max-suites','1')
        self.assertEqual(a['outcomes'],{'no-proof':1})
        self.assertEqual(a['creditedSuites'],0)
        (self.home/'early').unlink()
        (self.home/'error').touch()
        b=self.run_cli('failed','resume',a['checkpointSha256'])
        self.assertEqual(b['outcomes'],{'no-proof':1,'failed':2})
        (self.home/'error').unlink()
        c=self.run_cli('complete','resume',b['checkpointSha256'])
        self.assertTrue(all(x['recovered'] for x in c['previousFailures']))
        self.assertEqual(c['attempts'],5)
        self.assertEqual(c['creditedSuites'],2)

    def test_external_scripts_and_duplicate_paths_are_rejected(self):
        for i,files in enumerate((['tests/phantom-review-browser.py'],['tests/alpha-browser.py']*2,['../other.py'])):
            self.state=self.home/str(i)
            self.state.mkdir(mode=0o700)
            self.run_cli('hold','start',None,'--only',*files)
        self.assertFalse((self.home/'visits').exists())

    def test_missing_checkpoint_and_branches_are_blocked(self):
        a=self.run_cli('paused','start',None,'--min-free-mib',str(2**52))
        self.assertEqual(a['reason'],'disk-floor')
        self.assertFalse((self.home/'visits').exists())
        self.run_cli('hold','resume')
        self.run_cli('hold','resume','f'*64)
        self.run_cli('hold','start')
        head=a['checkpointSha256']
        self.run_cli('paused','verify',head)
        (self.home/'bin/fixture').write_text('different')
        self.run_cli('hold','resume',head)
        (self.home/'bin/fixture').write_text('generated')
        (self.src/'tests/browser_wait.py').write_text('fixture=2')
        self.run_cli('hold','resume',head)
        self.assertFalse((self.home/'visits').exists())

    def test_conflicting_browser_paths_and_edited_ledger_cannot_earn_credit(self):
        self.env['CHROMIUM_EXECUTABLE']=str(self.home/'bin/node')
        self.run_cli('hold')
        del self.env['CHROMIUM_EXECUTABLE']
        a=self.run_cli('complete')
        evidence=self.state/'qualification.json'
        evidence.write_bytes(evidence.read_bytes().replace(b'passed',b'failed'))
        self.run_cli('hold','verify',a['checkpointSha256'])
        self.assertEqual(len((self.home/'visits').read_text().splitlines()),2)


if __name__=='__main__':
    unittest.main()
