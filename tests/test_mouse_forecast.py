"""Offline qualification of licensing, grouping and forecast math."""
import hashlib
import sys
from pathlib import Path
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import dandi_public as d
import mouse_forecast as m


class StudyTests(unittest.TestCase):
    def test_pins(self):
        lock = d.load_lock()
        self.assertEqual(set(lock), set(d.RELEASES))
        entries = [a for s in lock.values() for a in s["assets"]]
        self.assertEqual(len({a["sha256"] for a in entries}), 55)
        self.assertEqual(sum(a["bytes"] for a in entries), 287994176)

    def test_rights_and_integrity(self):
        n = "000292"
        v, _, count, size, subjects = d.RELEASES[n]
        meta = dict(access=[dict(status="dandi:OpenAccess")], license=["spdx:CC0-1.0"],
                    id=f"DANDI:{n}/{v}", doi=f"10.48324/dandi.{n}/{v}",
                    assetsSummary=dict(species=[dict(identifier=d.MOUSE)], numberOfBytes=size,
                                       numberOfFiles=count, numberOfSubjects=subjects))
        d.check_release(n, meta)
        for change in [dict(license=["spdx:CC-BY-4.0"]), dict(id="draft"),
                       dict(access=[dict(status="dandi:EmbargoedAccess")]),
                       dict(assetsSummary={**meta["assetsSummary"], "species":[]})]:
            with self.assertRaises(ValueError):
                d.check_release(n, {**meta, **change})
        with self.assertRaises(ValueError):
            d.checked(b"xyz", dict(bytes=3, sha256=hashlib.sha256(b"abc").hexdigest()))
        with self.assertRaises(ValueError):
            d.blob_url("../bad")
        with self.assertRaises(ValueError):
            d.data_root(d.ROOT / "web")

    def test_cortical_ids_from_same_day_stay_together(self):
        a = m.group_key("000292", "a", "2020-02-10T11:00:00-05:00")
        b = m.group_key("000292", "b", "2020-02-10T19:00:00-05:00")
        self.assertEqual(a, b)
        self.assertNotEqual(a, m.group_key("000292", "c", "2020-02-11T11:00:00-05:00"))
        self.assertEqual(m.group_key("001544", "d", None), "d")

    def test_padding(self):
        np.testing.assert_array_equal(m.trim_padding(np.array([1.,2.,np.nan])), [1.,2.])
        for x in [[1.,np.nan,2.],[np.nan],[1.,np.inf]]:
            with self.assertRaises(ValueError):
                m.trim_padding(np.array(x))

    def test_direct_forecast_reference(self):
        rng = np.random.default_rng(12)
        a = np.cumsum(rng.normal(size=1000))
        g, count = m.sweep_stats(a, 10000)
        x = np.array([a[t-39:t] - a[t] for t in range(39,len(a)-20,5)])
        y = np.array([[a[t+5]-a[t],a[t+20]-a[t]] for t in range(39,len(a)-20,5)])
        self.assertEqual(count, len(x))
        w = m.fit([g])
        ref = np.linalg.lstsq(np.vstack([x,np.eye(39)*np.sqrt(len(x)*m.RIDGE)*np.std(a)]),
                              np.vstack([y,np.zeros((39,2))]), rcond=None)[0]
        np.testing.assert_allclose(w, ref, atol=1e-9)
        np.testing.assert_allclose(m.evaluate(g,w)[0], np.mean((y-x@w)**2,axis=0)/np.var(a))
        np.testing.assert_allclose(m.sweep_stats(3*np.repeat(a,2)+17,20000)[0], g, atol=1e-12)

    def test_group_and_calibration_boundaries(self):
        rng = np.random.default_rng(11)
        groups = np.stack([m.sweep_stats(rng.normal(size=500),10000)[0] for _ in range(4)])
        with patch.object(m, "fit", wraps=m.fit) as fit:
            m.cross_validate(groups)
            for i, call in enumerate(fit.call_args_list):
                np.testing.assert_array_equal(call.args[0], np.delete(groups, i, axis=0))
        a = rng.normal(size=1000)
        with patch.object(m, "fit", wraps=m.fit) as fit:
            m.calibrate(a, 10000)
            a[500:] *= 3
            m.calibrate(a, 10000)
            np.testing.assert_array_equal(fit.call_args_list[0].args[0],fit.call_args_list[1].args[0])
