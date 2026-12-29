"""Generated controls, file-time accounting and optional original-inventory reproduction."""
from collections import Counter
from fractions import Fraction
from hashlib import sha256
from itertools import combinations, product
import json
from math import ceil, floor
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"scripts"))
import chb_enrichment as audit
from chb_enrichment import np

PUBLISHED = ROOT/"docs/CHB-ENRICHMENT-RESULTS.json"


def example():
    return [audit.File(str(i),600*(i+1),n,n) for i,n in enumerate([0,2,1,0,0])]


class Sampling(unittest.TestCase):
    def test_all_pairs_are_distinct_and_positive_negative_order_is_fixed(self):
        data = example()
        (eligible,uniform,balanced,observed),(a,b) = audit.designs(data)
        self.assertEqual(eligible,(5,2,9000,3))
        self.assertEqual(uniform,(2,Fraction(4,5),3600,Fraction(6,5)))
        self.assertEqual(balanced,(2,1,3500,Fraction(3,2)))
        self.assertEqual(observed,(2,1,1800,2))
        self.assertEqual(a,{0:3,1:3,2:3,3:1})
        self.assertEqual(b,{1:3,2:3})
        revised,second = audit.designs(data[::-1])
        self.assertEqual(revised[:3],(eligible,uniform,balanced))
        self.assertEqual(revised[-1],(2,1,4800,1))
        self.assertEqual(second,(a,b))
        for bad in [[],[data[0]],[data[1],data[2]]]:
            with self.assertRaises(ValueError):
                audit.designs(bad)

    def test_distribution_agrees_with_exact_joint_enumeration_including_ties(self):
        _,groups = audit.designs(example())
        draws = sorted(a+b for a,b in product(*(list(h.elements()) for h in groups)))
        mean = Fraction(sum(draws),len(draws))
        r = audit.event_distribution(groups,mean,3)
        self.assertEqual(r["median"],draws[ceil(.5*len(draws))-1])
        self.assertEqual(r["interval95"],[draws[ceil(p*len(draws))-1] for p in (.025,.975)])
        self.assertEqual(r["probabilityAtLeastObserved"],sum(x>=3 for x in draws)/len(draws))
        self.assertEqual(r["distinctTotals"],len(set(draws)))
        with self.assertRaises(ValueError):
            audit.event_distribution(groups,mean+1,3)
        gap = audit.event_distribution([Counter({0:1,10:1})],5,10)
        self.assertEqual((gap["median"],gap["distinctTotals"],gap["probabilityAtLeastObserved"]),(0,2,.5))

    def test_rate_is_ratio_of_totals_not_average_of_person_rates(self):
        a = (audit.File("x",600,1,1),audit.File("y",600,0,0))
        b = (audit.File("z",3600,1,1),audit.File("w",7200,0,0))
        rows = [audit.designs(files)[0] for files in (a,b)]
        _,_,secs,events = audit.add(row[0] for row in rows)
        self.assertAlmostEqual(3600*events/secs,.6)
        self.assertNotAlmostEqual(3600*events/secs,(3+1/3)/2)
        intervals = audit.participant_mix([rows[0]]*8+[rows[1]]*7)
        for k in audit.CONTRASTS[:-1]:
            self.assertEqual(intervals[k],[0,0])
        self.assertEqual(intervals["rateRatio"],[1,1])
        with self.assertRaises(ValueError):
            audit.participant_mix(rows)

    def test_alarm_cap_against_all_short_binary_trigger_sequences(self):
        # Enumerate every post-warmup high/low pattern, observing the actual half-open clipping.
        for n in range(15):
            best = 0
            for pattern in product([0,1],repeat=n):
                spans = []
                consecutive = 0
                for t,high in enumerate(pattern,61):
                    consecutive=consecutive+1 if high else 0
                    if consecutive<3 or t==60+n:
                        continue
                    stop=min(t+5,60+n)
                    if spans and t<=spans[-1][1]:
                        spans[-1][1]=stop
                    else:
                        spans.append([t,stop])
                best=max(best,len(spans))
            self.assertEqual(audit.alarm_cap(60+n),best)
        for t in (0,-10,2.5,True):
            with self.assertRaises(ValueError):
                audit.alarm_cap(t)

    def test_bounds_use_full_clock_and_exclude_unmatchable_warmup_references(self):
        observed = dict(events=3,matched=2,missed=1,alarms=3,falseAlarms=1,exposure=dict(seconds=3600))
        missing = [audit.File("a",63,1,0),audit.File("b",64,2,2),audit.File("c",70,1,1)]
        result = audit.unobserved_bounds(observed,missing,3797)
        self.assertEqual(result["additionalMatchCap"],2)
        self.assertEqual(result["additionalAlarmCap"],3)
        self.assertEqual(result["sensitivity"],[2/7,4/7])
        self.assertEqual(result["precision"],[2/6,4/5])
        self.assertEqual(result["falseAlarmsPerHour"],[3600/3797,14400/3797])
        with self.assertRaises(ValueError):
            audit.unobserved_bounds(observed,missing,3796)
        with self.assertRaises(ValueError):
            audit.unobserved_bounds(dict(observed,matched=3),missing,3797)

    def test_local_only_missing_or_modified_metadata_cannot_trigger_fetch(self):
        with TemporaryDirectory() as tmp, patch.object(audit.source,"build_opener") as client:
            base = Path(tmp)
            with self.assertRaises(ValueError):
                audit.report(base)
            (base/"SHA256SUMS.txt").write_bytes(b"tampered")
            with self.assertRaises(ValueError):
                audit.report(base)
            client.assert_not_called()
            self.assertEqual((base/"SHA256SUMS.txt").read_bytes(),b"tampered")

    def test_public_aggregate_and_protocol_pins(self):
        raw = PUBLISHED.read_bytes()
        self.assertEqual(sha256(raw).hexdigest(),"a9000a2da695a3ec9bf7dc1fb7530d81620699b6958248a6adb3fcb6d1bbbfda")
        r = json.loads(raw)
        self.assertEqual(r["protocolCommit"],"b4c009b8e5c451621aead2382d841c55178245c7")
        for path,name in [("docs/CHB-ENRICHMENT-PLAN.md","protocolSha256"),
                          ("docs/CHB-SIGNAL-RESULTS.json","signalAggregateSha256"),
                          ("scripts/chb_signal_source.py","selectorSha256"),
                          ("scripts/chb_enrichment.py","scriptSha256")]:
            self.assertEqual(sha256((ROOT/path).read_bytes()).hexdigest(),r[name])
        self.assertNotRegex(raw.decode(),r"chb\d\d|\.edf|personId|latencies")
        full = r["designs"]["eligible"]
        selected = r["designs"]["observed"]
        self.assertEqual((full["files"],full["events"],full["seconds"]),(473,128,2083599))
        for key in r["missing"]:
            self.assertEqual(full[key],selected[key]+r["missing"][key])
            self.assertAlmostEqual(selected[key]/full[key],r["observedFractions"][key])
        for value in r["designs"].values():
            self.assertAlmostEqual(value["eventsPerHour"],3600*value["events"]/value["seconds"])
        self.assertAlmostEqual(r["contrast"]["rateRatio"]["estimate"],
                               r["observedFractions"]["events"]/r["observedFractions"]["seconds"])
        self.assertAlmostEqual(sum(r["contrast"][k]["estimate"] for k in audit.CONTRASTS[:3]),
                               r["contrast"]["netDifference"]["estimate"])
        self.assertEqual(r["performanceOuterBounds"]["sensitivity"],[4/128,115/128])

    @unittest.skipUnless(os.getenv("CHB_ANNOTATIONS_DIR"),"optional private summary cache")
    def test_replay_and_independent_sampling_calculations(self):
        directory = Path(os.environ["CHB_ANNOTATIONS_DIR"])
        r=json.loads(PUBLISHED.read_bytes())
        reproduction=audit.report(directory)
        self.assertEqual({k:v for k,v in r.items() if k!="software"},
                         {k:v for k,v in reproduction.items() if k!="software"})
        people = audit.inventory(directory)
        distributions = [np.array([1.]),np.array([1.])]
        people_rows = []
        for files in people:
            every_pair = list(combinations(files,2))
            matched = [pair for pair in every_pair if sum(bool(x.events) for x in pair)==1]
            for i,sample in enumerate((every_pair,matched)):
                counts = [a.events+b.events for a,b in sample]
                probabilities = np.bincount(counts)/len(counts)
                distributions[i] = np.convolve(distributions[i],probabilities)
            # Rebuild expected counts and times by averaging over observed pair enumerations.
            first = next(pair for pair in matched if files[0] in pair)
            row=[]
            for sample in [[files],every_pair,matched,[first]]:
                row.append((sum(sum(f.seconds for f in pair) for pair in sample)/len(sample),
                            sum(sum(f.events for f in pair) for pair in sample)/len(sample)))
            people_rows.append(row)
        for name,probs in zip(("uniformPairs","balancedPairs"),distributions):
            actual = r["designs"][name]["eventCountDesign"]
            self.assertAlmostEqual(probs[17:].sum(),actual["probabilityAtLeastObserved"])
            self.assertEqual(np.searchsorted(probs.cumsum(),[.025,.975]).tolist(),actual["interval95"])
        generator = np.random.Generator(np.random.PCG64(358917))
        draws = []
        for indices in generator.integers(0,15,size=(10000,15)):
            rates = []
            for numbers in zip(*(people_rows[i] for i in indices)):
                seconds,events=zip(*numbers)
                rates.append(3600*sum(events)/sum(seconds))
            a,b,c,d=rates
            draws.append((*rates,b-a,c-b,d-c,d-a,d/a))
        for key,series in zip(audit.NAMES+audit.CONTRASTS,zip(*draws)):
            reference = r["designs"].get(key) or r["contrast"][key]
            ordered=sorted(series)
            for p,endpoint in zip((.025,.975),reference["mixInterval95"]):
                position=p*9999
                lo,hi=floor(position),ceil(position)
                self.assertAlmostEqual(endpoint,ordered[lo]+(position-lo)*(ordered[hi]-ordered[lo]))


if __name__=="__main__":
    unittest.main()
