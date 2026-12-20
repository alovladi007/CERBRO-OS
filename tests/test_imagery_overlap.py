"""Generated feature rows only. No release files, EEG samples or network access."""
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import imagery_overlap as check

REPLAY = """
import {evaluate} from './web/lib/motor-imagery.mjs';
import {pairExport,switchRule} from './web/lib/imagery-overlap.mjs';
import {evidence} from './web/lib/motor-imagery-evidence.mjs';
import {readFileSync} from 'node:fs';
const {train,test}=JSON.parse(readFileSync(0,'utf8'));
const {overlap,models}=evaluate(train,test);
const ref={...evidence,test:test.length,models,exploratory:{transitions:overlap.transitions}};
console.log(JSON.stringify({models,report:pairExport(overlap,ref),rule:switchRule(evidence,'post')}));
"""


def example(seed, ntest):
    rng = np.random.default_rng(seed)
    def person():
        rows = []
        direction = rng.normal(.4, .7)
        for run in (4, 8, 12):
            prev = 0
            labels = [-1, 1]*7+[int(rng.choice([-1, 1]))]
            rng.shuffle(labels)
            for i, label in enumerate(labels):
                post = rng.normal([direction*label, 0, -.2*label], 1).tolist()
                pre = rng.normal([prev*.5, 0, 0], 1).tolist()
                rows.append(dict(run=run, label=label, pre=pre, post=post, sequence=[prev, i+1]))
                prev = label
        return rows
    return [person() for _ in range(30)], [person() for _ in range(ntest)]


class PairedReplay(unittest.TestCase):
    def test_independent_solver_matches_browser_on_generated_cohorts(self):
        for seed, n in ((371, 20), (7231, 23), (91, 43)):
            with self.subTest(seed=seed):
                train, test = example(seed, n)
                raw = subprocess.check_output(["node", "--input-type=module", "-e", REPLAY],
                    cwd=check.ROOT, input=json.dumps(dict(train=train, test=test)), text=True)
                js = json.loads(raw)
                ref = check.reference()
                ref.update(test=n, models=js["models"], exploratory=dict(transitions=js["report"]["transitions"]))
                report = check.checked_report(train, test, ref)
                self.assertEqual(report, js["report"])
                for name, rows in report["pairs"].items():
                    self.assertEqual(sum(sum(r.values()) for r in rows), n*(15 if name=="personalization" else 45))
                self.assertEqual(js["rule"]["lost"], 1366-786)
                self.assertEqual(js["rule"]["corrected"], 235)
                ref["models"]["post"]["confusion"][0][0] += 1
                with self.assertRaisesRegex(ValueError, "Confusion mismatch"):
                    check.checked_report(train, test, ref)

    def test_public_opposite_rule_matches_published_margins(self):
        ref = check.reference()
        t = ref["exploratory"]["transitions"]
        for key, values in (("pre", (773, 187, 593, 238)), ("post", (786, 235, 580, 190))):
            both, fix, loss, wrong = values
            self.assertEqual((both, fix), (t["switch"][key], t["repeat"][key]))
            self.assertEqual((both+loss, fix+wrong), (t["switch"]["total"], t["repeat"]["total"]))
            self.assertEqual(ref["testTrials"]-sum(values), 127)
            self.assertEqual(int(np.trace(ref["models"][key]["confusion"]))-both-fix, 79 if key=="pre" else 80)

    def test_compare_rejects_extra_or_ambiguous_content(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/"check.json"
            path.write_text('{"a":1}')
            check.check_export(path, {"a": 1})
            for txt in ('{"a":true}', '{"a":0}', '{"a":1,"a":1}', '{"a":1,"id":0}', ' '*16385):
                path.write_text(txt)
                with self.assertRaises(ValueError):
                    check.check_export(path, {"a": 1})
            link = Path(tmp)/"alias"
            link.symlink_to(path)
            with self.assertRaises(ValueError):
                check.check_export(link, {"a": 1})
