"""Generated walk controls only. No cohort calculation or external acquisition."""
from copy import deepcopy
from hashlib import sha256
import json
import math
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import circuit_diffusion_verify as verify
from verify_atlas_alignment import permutations as alignment_orders


def series(rows, t):
    """Independent reference from a Poisson series in source-by-target order."""
    transition = rows/rows.sum(axis=1, keepdims=True)
    term = np.eye(len(rows))
    total = term.copy()
    for i in range(1, 97):
        term = (term @ transition)*(t/i)
        total += term
    return math.exp(-t)*total


def generated():
    n, seed = 12, 76093
    labels = [prefix+str(j) for prefix in "lr" for j in range(n//2)]
    atlas = {"labels": labels}
    graphs = {}
    for key, multiplier in (("fmri", 3), ("alpha", 7)):
        edges = []
        g = np.zeros((n, n))
        for i in range(n):
            for j in range(i+1, n):
                x = ((i*multiplier+j*5+i*j) % 14-3)/10
                edges.append(x)
                g[i, j] = g[j, i] = max(0, x)
        graphs[key] = g
        atlas[key] = edges
    pin = verify.atlas_pin(atlas)
    config = verify.Atlas(n, seed, pin, "l", "r")
    metadata = dict(doi="generated", attribution="Numerical control only", license="generated")
    source = dict(**metadata, studies={"demo-full": dict(sessions=121, edges=n*(n-1)//2, atlas=atlas)})
    rows = []
    for t in (0, .25, 1, 4, 16):
        record = dict(t=t, meanTV=None)
        maps = {}
        for key, g in graphs.items():
            p = series(g, t)
            record[key] = p.ravel().tolist()
            total = 0.0
            for v in np.diag(p):
                total += float(v)/n
            record[key+"Self"] = total
            if t:
                # Condition directly on 1 - self, unlike the verifier's explicit off-diagonal sum.
                other = p/(1-np.diag(p)[:, None])
                np.fill_diagonal(other, 0.0)
                maps[key] = other
        if t:
            record["meanTV"] = float(abs(maps["alpha"]-maps["fmri"]).sum()/(2*n))
        if t == 1:
            shuffled = []
            for order in alignment_orders(n//2, seed, 999):
                eeg = maps["alpha"][order, :][:, order]
                shuffled.append(float(abs(eeg-maps["fmri"]).sum()/(2*n)))
        rows.append(record)

    def quantile(p):
        ranked = sorted(shuffled)
        k, r = divmod(998*p, 1)
        return ranked[int(k)]*(1-r)+ranked[int(k)+1]*r

    ref = dict(draws=999, distances=shuffled, lower=quantile(.025), median=quantile(.5), upper=quantile(.975))
    positive = {key: int(np.count_nonzero(g)//2) for key, g in graphs.items()}
    study = dict(pin=pin, seed=seed, n=n, times=rows, positive=positive, reference=ref)
    return source, config, dict(**metadata, schema="cerbro-circuit-diffusion-v1", protocol=verify.PLAN,
                                studies=dict(demo=study))


class CircuitControls(unittest.TestCase):
    def test_two_nodes_analytic_and_semigroup(self):
        kernels = verify.eigen_kernels(verify.graph([5.0], 2))
        for t, p in kernels.items():
            stay = (1+math.exp(-2*t))/2
            np.testing.assert_allclose(p, [[stay, 1-stay], [1-stay, stay]], atol=1e-14, rtol=0)
            if t >= 1:
                np.testing.assert_allclose(p, np.linalg.matrix_power(kernels[t/4], 4), atol=1e-14, rtol=0)
            if t:
                np.testing.assert_array_equal(verify.conditional(p), [[0, 1], [1, 0]])

    def test_heterogeneous_strengths_orientation_and_ties(self):
        adjacency = verify.graph([1, 3, -2], 3)
        np.testing.assert_array_equal(adjacency, [[0, 1, 3], [1, 0, 0], [3, 0, 0]])
        degree = adjacency.sum(axis=0)
        for t, p in verify.eigen_kernels(adjacency).items():
            prob = -math.expm1(-2*t)/2
            np.testing.assert_allclose(p[:, 0], [1-prob, prob/4, 3*prob/4], atol=1e-14, rtol=0)
            self.assertAlmostEqual(p[0, 1], prob)
            np.testing.assert_allclose(p @ degree, degree, atol=1e-13, rtol=0)
            np.testing.assert_allclose(p*degree, (p*degree).T, atol=1e-14, rtol=0)
            np.testing.assert_allclose(p, series(adjacency, t).T, atol=1e-14, rtol=0)
            if t:
                np.testing.assert_allclose(verify.conditional(p)[:, 0], [0, .25, .75], atol=1e-14, rtol=0)
        tied = verify.eigen_kernels(verify.graph([4, 4, 0], 3))[1]
        self.assertAlmostEqual(tied[1, 0], tied[2, 0])
        self.assertAlmostEqual(verify.conditional(tied)[1, 0], .5)

    def test_disconnected_components_can_have_disjoint_destinations(self):
        a = verify.eigen_kernels(verify.graph([1, 0, 0, 0, 0, 1], 4))
        b = verify.eigen_kernels(verify.graph([0, 1, 0, 0, 1, 0], 4))
        for t in (.25, 1, 4, 16):
            x, y = verify.conditional(a[t]), verify.conditional(b[t])
            self.assertAlmostEqual(verify.distance(x, y), 1.)
            self.assertEqual(verify.distance(x, x), 0.)

    def test_graph_shape_nonfinite_and_isolated_nodes(self):
        for values, n in [([], 1), ([1], 3), ([1, 2], 2), ([True], 2), (["1"], 2), ([None], 2),
                          ([math.nan], 2), ([math.inf], 2), ([10**500], 2), ([1], 2.0)]:
            with self.assertRaises(ValueError):
                verify.graph(values, n)
        with self.assertRaisesRegex(ValueError, "1 nonpositive"):
            verify.graph([1, 0, -3], 3)
        with self.assertRaisesRegex(ValueError, "2 nonpositive"):
            verify.graph([-1], 2)
        with self.assertRaises(ValueError):
            verify.conditional(np.eye(4))
        for g in (np.eye(2), np.array([[0., 1.], [2., 0.]]), np.zeros((3, 3)), -np.ones((2, 2))):
            with self.assertRaises(ValueError):
                verify.eigen_kernels(g)

    def test_labels_and_js_precision_fingerprint(self):
        data = dict(labels=["lA", "lB", "lC", "rA", "rB", "rC"], fmri=[-.0, 1e-6], alpha=[-9e-7, .0012345])
        raw = b'{"labels":["lA","lB","lC","rA","rB","rC"],"fmri":[0,0.000001],"alpha":[-9e-7,0.0012345]}'
        self.assertEqual(verify.atlas_pin(data), sha256(raw).hexdigest())
        data["alpha"][0] = 1.25e-7
        with self.assertRaises(ValueError):
            verify.atlas_pin(data)

    def test_both_hemispheres_share_one_independent_order_per_draw(self):
        for m, seed in [(3, 17), (34, 76091), (74, 76093)]:
            expected = alignment_orders(m, seed, 30)
            for p, q in zip(verify.permutations(m, seed, 30), expected, strict=True):
                self.assertEqual(p.tolist(), q)
                np.testing.assert_array_equal(p[:m]+m, p[m:])
                self.assertEqual(sorted(p), list(range(2*m)))
        for args in [(2, 1, 1), (4, 0, 1), (4, 2**32, 1), (4, True, 1), (4, 3, 0), (4, 3, 1000)]:
            with self.assertRaises(ValueError):
                next(verify.permutations(*args))

    def test_strict_json_and_frozen_metadata(self):
        for raw in [b'{"x":1,"x":2}', b'{"x":NaN}', b'{"x":Infinity}', b'[false,"', b'\xff']:
            with self.assertRaises(ValueError):
                verify.parse(raw)
        self.assertEqual(verify.PLAN, "11e57790d7db917c3b0b80608a7c07319777afd9")
        for rel, expected in verify.PINS.items():
            self.assertEqual(sha256((verify.ROOT/rel).read_bytes()).hexdigest(), expected)


class ReportChecks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source, cls.spec, cls.data = generated()

    def verify(self, data):
        return verify.verify_report(data, self.source, {"demo": self.spec})

    def test_complete_generated_report_and_compact_receipt(self):
        raw = (json.dumps(self.data, separators=(",", ":"), allow_nan=False)+"\n").encode()
        with TemporaryDirectory() as tmp, patch.object(verify, "pinned", return_value=self.source), \
                patch.dict(verify.ATLASES, {"demo": self.spec}, clear=True):
            path = Path(tmp)/"generated.json"
            path.write_bytes(raw)
            receipt = verify.verify(path)
            self.assertEqual(list(Path(tmp).iterdir()), [path])
        self.assertEqual(receipt["nodeOutputSha256"], sha256(raw).hexdigest())
        self.assertLess(receipt["maxAbsoluteError"], 1e-12)
        self.assertLess(receipt["maxPoissonTailBound"], 1e-40)
        study = receipt["studies"]["demo"]
        self.assertEqual(study["probabilitiesChecked"], 2*5*12*12)
        self.assertEqual(study["distancesChecked"], 999)
        self.assertEqual(set(study["maxAbsoluteErrors"]), {"mass", "probability", "semigroup", "self",
                                                            "meanTV", "shuffle", "quantile"})
        self.assertNotIn("distances", study)
        self.assertLess(len(json.dumps(receipt)), 3000)

    def test_atlas_order_data_and_scope_must_match_exactly(self):
        for edit in (lambda d: d["labels"].reverse(),
                     lambda d: d["labels"].__setitem__(0, d["labels"][1]),
                     lambda d: d["alpha"].__setitem__(0, .0001)):
            data = deepcopy(self.source)
            edit(data["studies"]["demo-full"]["atlas"])
            with self.assertRaises(ValueError):
                verify.check_atlas(data, "demo", self.spec)
        for edit in (dict(license="other"), dict(protocol="new"), dict(schema="old"), dict(doi="unknown"),
                     dict(attribution="none"), dict(studies={}), dict(extra=True)):
            with self.assertRaises(ValueError):
                self.verify({**self.data, **edit})

    def test_study_input_and_every_timepoint_must_reconcile(self):
        for modify in (lambda r: r.update(n=14), lambda r: r.update(seed=76091), lambda r: r.update(pin=""),
                       lambda r: r["positive"].update(alpha=True), lambda r: r["positive"].update(fmri=0),
                       lambda r: r["times"].reverse(), lambda r: r["times"].pop(),
                       lambda r: r["times"][0].update(meanTV=0), lambda r: r["times"][2].update(t=True),
                       lambda r: r["times"][1].update(alphaSelf=-.001),
                       lambda r: r["times"][3].update(fmriSelf=.42),
                       lambda r: r["times"][4].update(meanTV=.99),
                       lambda r: r["times"][2]["alpha"].pop(), lambda r: r["times"][1].update(privateRows=[])):
            data = deepcopy(self.data)
            modify(data["studies"]["demo"])
            with self.assertRaises(ValueError):
                self.verify(data)

    def test_preserved_mass_does_not_excuse_wrong_distribution_or_axis(self):
        data = deepcopy(self.data)
        row = data["studies"]["demo"]["times"][1]
        row["fmri"][2], row["fmri"][3] = row["fmri"][3], row["fmri"][2]
        with self.assertRaisesRegex(ValueError, "probability"):
            self.verify(data)
        data = deepcopy(self.data)
        row = data["studies"]["demo"]["times"][2]
        row["alpha"] = np.array(row["alpha"]).reshape(12, 12).T.ravel().tolist()
        with self.assertRaises(ValueError):
            self.verify(data)
        for wrong in (0.0, -1e-16, 1.2, math.nan, "0", True):
            data = deepcopy(self.data)
            data["studies"]["demo"]["times"][0]["alpha"][0] = wrong
            with self.assertRaises(ValueError):
                self.verify(data)

    def test_ordered_distances_and_quantiles_are_independently_checked(self):
        data = deepcopy(self.data)
        values = data["studies"]["demo"]["reference"]["distances"]
        j = next(k for k, v in enumerate(values) if abs(v-values[0]) > 1e-8)
        values[j], values[0] = values[0], values[j]
        with self.assertRaisesRegex(ValueError, "shuffle"):
            self.verify(data)
        for key, value in (("lower", 0), ("median", .1), ("upper", 1), ("draws", 998), ("distances", [])):
            data = deepcopy(self.data)
            data["studies"]["demo"]["reference"][key] = value
            with self.assertRaises(ValueError):
                self.verify(data)

    def test_zero_time_roundoff_is_allowed_only_for_the_mean(self):
        data = deepcopy(self.data)
        initial = data["studies"]["demo"]["times"][0]
        initial["alphaSelf"] = 1.0000000000000022
        self.verify(data)
        initial["alpha"][1] = 1e-16
        with self.assertRaisesRegex(ValueError, "identity"):
            self.verify(data)


if __name__ == "__main__":
    unittest.main()
