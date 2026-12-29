import csv
from hashlib import md5, sha256
import io
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import zipfile

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import cork_acquire as signal
import cork_continuity as study
import cork_source as source


def fixtures():
    rows = []
    for person in range(53):
        for epoch in range(1, 4+(person < 10)):
            rows.append(dict(person=person, epoch=epoch, grade=1+(person % 4), hz=200 if person < 25 else 256,
                             sha256=sha256(f"toy-{person}-{epoch}".encode()).hexdigest(), explicitTiming=False,
                             rail=0, flatInput=0, flatLead=0, rejected=0, invalidMinutes=0, ties=0,
                             minutes=60, adjacent=60*epoch, shuffled=120, rmsMedian=1.2*epoch))
    return rows


def csv_table(rows, metadata=False):
    stream = io.StringIO()
    writer = csv.writer(stream)
    names = ["file_ID", "baby_ID", "epoch_number", "grade"]
    if metadata:
        names += ["sampling_freq", "reference", "EEG_quality_comment", "seizures_YN", "seizures_comment"]
    writer.writerow(names)
    for row in rows:
        person, epoch, hz = row["person"], row["epoch"], row["hz"]
        body = [f"ID{person:02}_epoch{epoch}", f"ID{person:02}", epoch, row["grade"]]
        if metadata:
            body.extend([hz, source.REFERENCE[hz], "", "", ""])
        writer.writerow(body)
    return stream.getvalue().encode()


def toy_edf(hz, timekeeping):
    channels = 8+int(timekeeping)
    header = bytearray(b" "*(channels+1)*256)
    def put(start, value):
        header[start:start+len(value)] = value
    put(0, b"0")
    put(184, str(len(header)).encode())
    if timekeeping:
        put(192, b"EDF+C")
    put(236, b"3600")
    put(244, b"1")
    put(252, str(channels).encode())
    sizes = [16, 80, 8, 8, 8, 8, 8, 80, 8, 32]
    for i, name in enumerate(signal.INPUTS + (["EDF Annotations"] if timekeeping else [])):
        fields = [name, "", "uV", "-32768", "32767", "-32768", "32767", "", str(hz if i < 8 else 8), ""]
        for j, content in enumerate(fields):
            put(256+sum(sizes[:j])*channels+i*sizes[j], content.encode())
    offset = len(header)
    width = 8*hz + 8*int(timekeeping)
    header.extend(bytes(3600*width*2))
    values = np.frombuffer(header, dtype="<i2", offset=offset).reshape(3600, width)
    raw = values[:, :8*hz].reshape(3600, 8, hz)
    base = np.rint(20*np.sin(2*np.pi*7*np.arange(hz)/hz)).astype(np.int16)
    for i in range(8):
        raw[:, i, :] = (i+1)*base[None, :]*(np.arange(3600) % 60 + 1)[:, None]
    if timekeeping:
        labels = values[:, -8:].view("S16").reshape(-1)
        for i in range(3600):
            labels[i] = f"+{i}\x14\x14".encode()
    return header, raw, values


def release():
    text = (ROOT/"web/lib/cork-continuity-evidence.mjs").read_text().strip()
    if not text.startswith("export const corkContinuity = ") or not text.endswith(";"):
        raise ValueError("Invalid evidence module")
    return json.loads(text.split(" = ", 1)[1][:-1])


class SourceTests(unittest.TestCase):
    def test_official_byte_ranges_only(self):
        def mock_part(status=206, description=None, data=b"abcdef", encoding="identity"):
            response = io.BytesIO(data)
            response.status = status
            response.headers = {"Content-Encoding": encoding,
                                "Content-Range": description or f"bytes 19-24/{source.PINS[source.ZIP][0]}"}
            with patch.object(source, "build_opener") as builder:
                builder.return_value.open.return_value = response
                payload = source.get_part(source.ZIP, 19, 6)
                request = builder.return_value.open.call_args.args[0]
                self.assertEqual(request.get_header("Range"), "bytes=19-24")
                self.assertEqual(request.full_url, "https://zenodo.org/records/7477575/files/EDF_format.zip?download=1")
                return payload
        self.assertEqual(mock_part(), b"abcdef")
        for args in [dict(status=200), dict(description="bytes 19-24/42"), dict(description="bytes 18-23/1645625204"),
                     dict(encoding="gzip"), dict(data=b"abcde"), dict(data=b"abcdefg")]:
            with self.assertRaises((ValueError, OSError)):
                mock_part(**args)
        with self.assertRaises(ValueError):
            source.get_part("invalid.zip", 0, 1)
        with self.assertRaises(ValueError):
            source.get_part(source.ZIP, 0, source.LIMIT+1)

    def test_table_reconciliation_does_not_depend_on_row_order(self):
        rows = fixtures()
        a, b = csv_table(rows), csv_table(list(reversed(rows)), True)
        self.assertEqual(len(source.align(a, b)), 169)
        for broken in [b.replace(b"ID00_epoch1", b"ID00_epoch3"), b.replace(b"ID00_epoch1", b"ID55_epoch1"),
                       b.replace(b"C3-C4", b"FCz"), b.replace(b"grade", b"number"), b.splitlines()[0]]:
            with self.assertRaises(ValueError):
                source.align(a, broken)
        for changed in [{"hz": 256}, {"grade": 2}, {"epoch": 6}]:
            corrupt = [dict(rows[0], **changed), *rows[1:]]
            with self.assertRaises(ValueError):
                source.align(a, csv_table(corrupt, True))
        with self.assertRaises(ValueError):
            source.check_table(source.META, b)
        with self.assertRaises(ValueError):
            next(source.blocks("unrelated.zip"))

    def test_zip_local_central_crc_digest_and_truncation(self):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("one", b"payload")
            z.writestr("two", b"tiny"*100, compress_type=zipfile.ZIP_DEFLATED)
        data = buf.getvalue()
        # Force headers, compressed bytes and directory records across tiny chunk boundaries.
        def replay(raw, digest_from):
            checked = []
            stream = source.Stream(raw[i:i+7] for i in range(0, len(raw), 7))
            digest = source.read_zip(stream, lambda k, v: checked.append((k, bytes(v))),
                                     (len(digest_from), md5(digest_from, usedforsecurity=False).hexdigest()))
            return digest, checked
        self.assertEqual(replay(data, data), (sha256(data).hexdigest(), [(b"one", b"payload"), (b"two", b"tiny"*100)]))
        central = data.index(b"PK\x01\x02")
        for bad in [data[:30], data[:-1], data.replace(b"payload", b"changed"), data+b"extra",
                    data[:central]+data[central:].replace(b"two", b"one")]:
            with self.assertRaises(ValueError):
                replay(bad, bad)
        with self.assertRaisesRegex(ValueError, "changed archive"):
            replay(data, data.replace(b"one", b"two"))

    def test_unsafe_or_changed_summary_never_loads(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            bad = root/"bad.json"
            bad.write_text("{}")
            bad.chmod(0o600)
            with self.assertRaisesRegex(ValueError, "commitment"):
                study.read(bad)
            link = root/"symlink"
            link.symlink_to(bad)
            with self.assertRaisesRegex(ValueError, "Unsafe"):
                study.read(link)
            root.chmod(0o755)
            with self.assertRaisesRegex(ValueError, "private"):
                study.read(bad)


class SignalTests(unittest.TestCase):
    def test_both_clocks_calibration_common_reference_and_rejections(self):
        for hz, explicit in [(200, False), (256, True)]:
            data, raw, _ = toy_edf(hz, explicit)
            parsed, timing = signal.layout(data, hz)
            self.assertEqual(timing, explicit)
            self.assertEqual(parsed["C3"][4], 1)
            clean = signal.measure(data, hz, 1, 2)
            self.assertEqual(clean["minutes"], 60)
            self.assertEqual(clean["adjacent"], 660)
            raw += np.arange(hz, dtype=np.int16)[None, None, :]
            self.assertEqual(clean, signal.measure(data, hz, 1, 2))
            raw[0, 0, :] = 27
            raw[60, 0, 3] = -32768
            raw[120, signal.INPUTS.index("F3")] = raw[120, signal.INPUTS.index("C3")]
            view = signal.measure(data, hz, 1, 2)
            self.assertEqual((view["flatInput"], view["rail"], view["flatLead"]), (1, 1, 1))
            self.assertEqual((view["invalidMinutes"], view["rejected"], view["minutes"]), (3, 3, 57))
            self.assertEqual(view["adjacent"], 627)

    def test_reject_wrong_clock_units_ambiguous_channels_and_gaps(self):
        data, _, values = toy_edf(200, True)
        with self.assertRaises(ValueError):
            signal.layout(data, 256)
        with self.assertRaises(ValueError):
            signal.layout(memoryview(data)[:-1].tobytes(), 200)
        for offset, text in [(192, b"EDF+D"), (244, b"2"), (256, b"X3"), (256+96*9, b"?V")]:
            saved = data[offset:offset+len(text)]
            data[offset:offset+len(text)] = text
            with self.assertRaises(ValueError):
                signal.layout(data, 200)
            data[offset:offset+len(text)] = saved
        values[10, -8:] = values[11, -8:]
        with self.assertRaisesRegex(ValueError, "interruption"):
            signal.layout(data, 200)

    def test_band_rms_support_and_independent_seconds(self):
        for hz in (200, 256):
            t = 2*np.pi*np.arange(hz)/hz
            x = np.array([3+2*np.sin(t), 4*np.cos(30*t), np.cos(31*t), 5*np.sin(40*t)+7*np.cos(2*t)])
            np.testing.assert_allclose(signal.band_rms(x), np.array([2, 4, 0, 7])/np.sqrt(2), atol=1e-12)
            x[0] = 50
            self.assertAlmostEqual(signal.band_rms(x)[1], 4/np.sqrt(2))

    def test_boundaries_ties_gain_permutation_and_rejected_seconds(self):
        base = np.tile(np.arange(60.), 60)
        base[12] = 11
        invalid = np.zeros(3600, dtype=bool)
        invalid[60] = True
        a = signal.temporal(base, invalid, 23, 2)
        b = signal.temporal(base*7, invalid, 23, 2)
        self.assertEqual(a["ties"], 1)
        self.assertEqual(a["invalidMinutes"], 1)
        self.assertEqual(a["adjacent"], 58*11)
        for k in ["adjacent", "shuffled", "minutes"]:
            self.assertEqual(a[k], b[k])
        self.assertEqual(a["rmsMedian"]*7, b["rmsMedian"])
        self.assertEqual(signal.adjacent(np.arange(60) % 5 == 0), 0)
        flags = np.zeros(60, dtype=bool)
        flags[:6] = flags[-6:] = True
        self.assertEqual(signal.adjacent(flags), 10)  # No wrapping.
        with self.assertRaises(ValueError):
            signal.adjacent(np.ones(60, dtype=bool))


class ContinuityTests(unittest.TestCase):
    def test_hour_validation_and_full_frame(self):
        rows = fixtures()
        self.assertEqual(len(study.verify(rows)), 53)
        with self.assertRaises(ValueError):
            study.verify(rows[:-1])
        for patch in [dict(rejected=1), dict(rail=1), dict(grade=0), dict(person=100), dict(minutes=61),
                      dict(invalidMinutes=1), dict(ties=1), dict(adjacent=661), dict(shuffled=-1),
                      dict(rmsMedian=np.inf), dict(rmsMedian=-2), dict(hz=201), dict(sha256="changed"),
                      dict(epoch=True), dict(explicitTiming=1), dict(note="private")]:
            with self.assertRaises(ValueError):
                study.check_hour(dict(rows[0], **patch))
        for patch in [dict(hz=256), dict(sha256=rows[1]["sha256"]), dict(epoch=2)]:
            with self.assertRaises(ValueError):
                study.verify([dict(rows[0], **patch), *rows[1:]])

    def test_identical_people_in_both_grade_groups_remain_paired_on_every_resample(self):
        people = list(range(53))
        rows = []
        for row in fixtures():
            m = 1+row["person"] % 4
            same = row["epoch"] == 1
            rows.append(dict(row, grade=1 if same else 2, adjacent=60*(m + (not same))))
        boot = study.Bootstrap(53)
        comparison = study.comparison(rows, people, boot, minimum=10, controls=True)
        self.assertEqual(comparison["support"]["both"], 53)
        self.assertEqual(comparison["support"]["grade1"]["hours"], 53)
        self.assertEqual(comparison["support"]["grades23"]["hours"], 116)
        m = comparison["measures"]["observed"]
        self.assertAlmostEqual(m["difference"]["value"], 1)
        np.testing.assert_allclose(m["difference"]["bootstrap95"], [1, 1], atol=1e-12)
        self.assertEqual(study.comparison(rows, people, boot, minimum=5, paired=True)["measures"]["observed"], m)
        self.assertAlmostEqual(m["grade1"]["value"], np.mean([1+p % 4 for p in people])-2.2)

    def test_missing_support_first_ordinal_and_complete_hour_rules(self):
        rows = fixtures()
        # The first hour for each of the first four people is unusable. Never promote epoch two to first.
        for row in rows:
            if row["person"] < 4 and row["epoch"] == 1:
                row.update(minutes=44, ties=16)
            if row["person"] == 4 and row["epoch"] == 1:
                row.update(minutes=45, ties=15)
        result = study.summarize(rows)
        self.assertEqual(result["coverage"]["eligible"]["hours"], 165)
        self.assertEqual(result["coverage"]["quality"]["ties"], 79)
        self.assertEqual(result["sensitivity"]["first"]["support"]["grade1"]["people"], 13)
        self.assertEqual(result["sensitivity"]["complete"]["support"]["grade1"]["hours"],
                         result["primary"]["support"]["grade1"]["hours"]-1)
        self.assertEqual(result["sensitivity"]["paired"]["status"], "insufficientPeople")
        self.assertNotIn("measures", result["sensitivity"]["paired"])
        no_reference = study.summarize([dict(r, grade=3) for r in rows])
        self.assertEqual(set(no_reference), {"coverage", "primary"})
        self.assertEqual(no_reference["primary"]["status"], "insufficientPeople")
        mostly_one = [dict(row, grade=4 if row["person"] < 4 else 1 if row["grade"] == 4 else row["grade"])
                      for row in rows]
        self.assertEqual(set(study.summarize(mostly_one)["grade4"]), {"status", "support"})

    def test_sparse_resamples_and_control_rates(self):
        single = np.full(53, np.nan)
        single[1] = 1
        point, draws = study.Bootstrap(53).means(single)
        result = study.estimate(point, draws)
        self.assertEqual(point, 1)
        self.assertGreater(result["undefinedDraws"], 500)
        self.assertIsNone(result["bootstrap95"])
        self.assertAlmostEqual(study.NULL_PAIRS, 2.2)
        r = dict(fixtures()[0], minutes=45, adjacent=99, shuffled=45, rmsMedian=2.8)
        np.testing.assert_allclose(study.metrics(r), [0, -1.2, 1.2, 2.8], atol=1e-15)
        with self.assertRaises(ValueError):
            study.metrics(dict(r, minutes=44))

    def test_public_aggregate_only(self):
        report = release()
        self.assertEqual(report["protocol"], source.PROTOCOL)
        self.assertEqual(sha256((ROOT/"docs/CORK-CONTINUITY-PLAN.md").read_bytes()).hexdigest(), source.PROTOCOL_SHA)
        self.assertEqual(report["files"], {**source.TABLES, source.ZIP: study.ARCHIVE_SHA})
        self.assertNotRegex(json.dumps(report), r'ID\d\d|file_ID|baby_ID|_epoch|seizures_|EEG_quality|/workspace|rmsMedian')
        c = report["coverage"]
        self.assertEqual(c["all"]["people"], 53)
        self.assertEqual(c["all"]["hours"], 169)
        self.assertEqual(c["seconds"], 608400)
        self.assertEqual(c["inputMeasurements"], 1091174400)
        self.assertEqual(c["eligible"], {"people": 53, "hours": 169, "minutes": 10075})
        self.assertEqual(c["quality"]["rejected"], 1176)
        self.assertEqual(sum(g["hours"] for g in c["rates"].values()), 169)
        self.assertEqual(c["inputMeasurements"], sum(int(k)*g["hours"]*3600*8 for k, g in c["rates"].items()))
        q = c["quality"]
        self.assertEqual(q["minutes"] + q["invalidMinutes"] + q["ties"], 169*60)
        self.assertEqual(c["availableSeconds"] + q["rejected"], 608400)
        self.assertEqual(c["eligibleBipolarSeconds"], c["eligible"]["minutes"]*360)
        primary = report["primary"]
        self.assertEqual(primary["status"], "reported")
        for group in [primary, *report["sensitivity"].values()]:
            support = group["support"]
            self.assertEqual(support["either"]+support["both"], support["grade1"]["people"]+support["grades23"]["people"])
            if group["status"] == "reported":
                for metric in group["measures"].values():
                    self.assertAlmostEqual(metric["grades23"]["value"]-metric["grade1"]["value"],
                                           metric["difference"]["value"])
            else:
                self.assertNotIn("measures", group)
        for k in ("grade1", "grades23", "difference"):
            m = primary["measures"]
            self.assertAlmostEqual(m["observed"][k]["value"]-m["shuffled"][k]["value"],
                                   m["observedMinusShuffled"][k]["value"])

    @unittest.skipUnless(os.environ.get("CEREBRO_CORK_SUMMARIES"), "private hourly Cork summaries not supplied")
    def test_private_replay(self):
        from collections import defaultdict
        import statistics
        path = Path(os.environ["CEREBRO_CORK_SUMMARIES"])
        report = release()
        self.assertEqual(study.run(path), report)
        # Independent verification of the primary contrast using per-person lists and inclusive quantiles.
        by_grade = {1: defaultdict(list), 2: defaultdict(list)}
        rows = study.read(path)
        people = sorted({r["person"] for r in rows})
        for r in rows:
            if r["minutes"] < 45 or r["grade"] == 4:
                continue
            by_grade[min(r["grade"], 2)][r["person"]].append(r["adjacent"]/r["minutes"] - 2.2)
        groups = [{p: statistics.fmean(data) for p, data in g.items()} for g in by_grade.values()]
        base, target = (statistics.fmean(d.values()) for d in groups)
        expected = report["primary"]["measures"]["observed"]["difference"]
        self.assertAlmostEqual(target - base, expected["value"])
        draws = np.random.default_rng(53169).choice(people, size=(10000, 53), replace=True)
        values = []
        for draw in draws.tolist():
            a, b = ([group[p] for p in draw if p in group] for group in groups)
            if a and b:
                values.append(statistics.fmean(b)-statistics.fmean(a))
        self.assertEqual(len(values), 10000-expected["undefinedDraws"])
        intervals = statistics.quantiles(values, n=40, method="inclusive")
        np.testing.assert_allclose([intervals[0], intervals[-1]], expected["bootstrap95"], atol=1e-12, rtol=0)


if __name__ == "__main__":
    unittest.main()
