"""Generated NIfTI streams and control failures only. No release cache required or used."""
import gzip
from hashlib import md5, sha1, sha256
import json
import os
from pathlib import Path
import random
import struct
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import nibabel as nib
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import aneurysm_reader_check as study

DTYPES = ("u1","i1","u2","i2","u4","i4","u8","i8","f4","f8")


def compressed(dtype="u1", order="<", *, missing=False, oblique=False, shape=(3,4,5),
               positive=(1,4,59), extension_size=16, position=2.0):
    header = nib.Nifti1Header(endianness=order)
    header.set_data_shape(shape)
    header.set_data_dtype(np.dtype(dtype))
    transform = np.diag([1.25,1.5,-2.,1.])
    transform[0,3] = position
    if oblique:
        a = .375
        transform[:2,:2] = np.array([[np.cos(a), -np.sin(a)],[np.sin(a),np.cos(a)]]) @ transform[:2,:2]
    header.set_qform(transform, code=1)
    header.set_sform(transform, code=1)
    header["xyzt_units"] = 0 if missing else 2
    header["scl_slope"], header["scl_inter"] = 1.,0.
    header["vox_offset"] = 352 if missing else 352 + extension_size
    prefix = header.binaryblock
    if missing:
        # Deliberately malformed tail. Neither runtime can ever decode these labels.
        return gzip.compress(prefix+bytes(4)+b"forbidden",mtime=0)
    opaque = random.Random(20).randbytes(extension_size-8)
    blocks = struct.pack(order+"ii",extension_size,55)+opaque
    points = np.zeros(int(np.prod(shape)),np.dtype(order+dtype))
    points[list(positive)] = 1
    return gzip.compress(prefix+bytes([1,0,0,0])+blocks+points.tobytes(),mtime=0)


class ReaderControls(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.inputs = {}

    def put(self, key, raw):
        path = study.source.private_path(self.root,key)
        path.write_bytes(raw)
        path.chmod(0o600)
        self.inputs[key] = study.Object(len(raw),sha256(raw).hexdigest(),study.identity(path.stat()))
        return self.inputs[key]

    def test_generated_both_orders_all_encodings_and_irregular_chunking(self):
        keys = []
        for dtype in DTYPES:
            for order in ("<",">"):
                key = order+dtype
                keys.append(key)
                self.put(key,compressed(dtype,order,oblique=True))
        # Gzip input spans many pipe writes, including a long opaque region.
        self.put("split",compressed("f8",">",shape=(1,100,100),positive=range(3000),extension_size=131072))
        keys.append("split")
        with study.Bridge() as bridge:
            for key in keys:
                item = self.inputs[key]
                prefix, meta, unused = study.python_mask(self.root,key,item,decode=False)
                self.assertIsNone(unused)
                bridge.compare(b"H",self.root,key,item,prefix,meta)
            for key in keys:
                prefix, meta, labels = study.python_mask(self.root,key,self.inputs[key],decode=True)
                self.assertEqual(len(labels),3000 if key=="split" else 3)
                bridge.compare(b"P",self.root,key,self.inputs[key],prefix,meta,labels)

    def test_generated_inventory_keeps_missing_units_out_of_both_payloads(self):
        good, excluded = compressed(), compressed(missing=True)
        for i in range(198):
            self.put(str(i),good if i<151 else excluded)
        visits = {v:[str(i) for i in range(v,v+3)] for v in range(0,198,3)}
        with patch.object(study.reference,"payload",wraps=study.reference.payload) as decoder:
            counts = study.comparison(self.root,visits,self.inputs)
            self.assertEqual(decoder.call_count,151)
        self.assertEqual(counts,{"checkedHeaders":198,"excludedNoUnits":47,"eligible":151,"framedBlocks":151,
                                 "matchingFullGrids":151,"matchingOrderedForegrounds":151})

    def test_incomplete_or_conflicting_headers_stop_before_all_label_reads(self):
        self.put("a",compressed())
        self.put("b",compressed(position=2.01))
        with patch.object(study.reference,"payload",side_effect=AssertionError("payload")):
            with self.assertRaisesRegex(study.Blocked,"coverage"):
                study.comparison(self.root,{"x":["a"]},self.inputs)
            with self.assertRaisesRegex(study.Blocked,"visitGrid"):
                study.comparison(self.root,{"x":["a","b"]},self.inputs)

    def test_child_independently_rejects_bad_exclusion_and_same_count_wrong_index(self):
        item = self.put("x",compressed())
        prefix, meta, labels = study.python_mask(self.root,"x",item,decode=True)
        with self.assertRaises(study.Blocked):
            with study.Bridge() as bridge:
                bridge.excluded(prefix)
        labels[0] = 2
        with self.assertRaises(study.Blocked):
            with study.Bridge() as bridge:
                bridge.compare(b"P",self.root,"x",item,prefix,meta,labels)

    def test_child_rejects_wrong_dtype_and_volume_after_parsing(self):
        item = self.put("x",compressed())
        prefix, meta, _ = study.python_mask(self.root,"x",item,decode=False)
        for byte in (4,143):
            packet = bytearray(study.expectation(prefix,meta,None))
            packet[byte] ^= 1
            with patch.object(study,"expectation",return_value=packet):
                with self.assertRaises(study.Blocked):
                    with study.Bridge() as bridge:
                        bridge.compare(b"H",self.root,"x",item,prefix,meta)

    def test_bounded_reads_recheck_input_bytes_file_identity_and_permissions(self):
        item = self.put("x",compressed(extension_size=65536))
        with study.verified_stream(self.root,"x",item.size,previous=item) as (stream, _):
            self.assertEqual(len(stream.read(item.size)),study.CHUNK)
            self.assertGreater(stream.remaining,0)
        wrong = study.Object(item.size,"0"*64,item.identity)
        with self.assertRaisesRegex(study.Blocked,"sourceChanged"):
            with study.verified_stream(self.root,"x",item.size,previous=wrong):
                pass
        path = study.source.private_path(self.root,"x")
        with self.assertRaisesRegex(study.Blocked,"sourceChanged"):
            with study.verified_stream(self.root,"x",item.size,previous=item):
                path.write_bytes(b"a"*item.size)
        other = study.source.private_path(self.root,"z")
        os.link(path,other)
        with self.assertRaisesRegex(study.Blocked,"permissions"):
            with study.verified_stream(self.root,"x",item.size):
                pass
        other.unlink()
        path.chmod(0o644)
        with self.assertRaisesRegex(study.Blocked,"permissions"):
            with study.verified_stream(self.root,"x",item.size):
                pass
        other.symlink_to(path)
        with self.assertRaises(OSError):
            with study.verified_stream(self.root,"z",item.size):
                pass

    def test_generated_closed_inventory_checks_content_listings_and_combined_commitment(self):
        info, groups, spec = {}, {}, {}
        visits, records = {}, []
        for key in study.source.PINS:
            self.put("metadata/"+key,b"generated manifest")
        for i in range(242):
            key = "artifact-" + str(i)
            data = bytes([i])*23
            self.put(key,data)
            digest = sha256(data).hexdigest()
            records.append([key,digest])
            if i < 2:
                info[key] = (23,digest)
            elif i < 4:
                groups[key] = (23,sha1(b"blob 23\0"+data,usedforsecurity=False).hexdigest())
            else:
                spec[key] = (23,md5(data,usedforsecurity=False).hexdigest())
                if i >= 44:
                    visits[i] = [key]
        combined = sha256(study.source.canonical(records)).hexdigest()
        with patch.multiple(study.source,INFO=info,GROUPS=groups), \
                patch.object(study.source,"inventory",return_value=(spec,visits,{},{})), \
                patch.object(study.source,"release_info"), \
                patch.multiple(study,INPUTS=combined,MASK_BYTES=198*23):
            actual, items = study.verify_inputs(self.root)
            self.assertEqual(actual,visits)
            self.assertEqual(len(items),242)
            with patch.object(study,"INPUTS","0"*64):
                with self.assertRaisesRegex(study.Blocked,"sourceInventory"):
                    study.verify_inputs(self.root)
            self.put("artifact-240",bytes(23))
            with self.assertRaisesRegex(study.Blocked,"sourceHash"):
                study.verify_inputs(self.root)
            self.put("extra",b"unreviewed")
            with self.assertRaisesRegex(study.Blocked,"contents"):
                study.verify_inputs(self.root)

    def test_current_methods_and_exact_browser_fixture_are_required_before_access(self):
        lock, hashes = study.method_lock()
        self.assertEqual(study.initial.digest(ROOT/"docs/ANEURYSM-READER-PLAN.md"),study.PLAN_SHA)
        self.assertEqual(study.initial.digest(ROOT/"docs/ANEURYSM-EXTENSIONS-RESULTS.json"),study.FOLLOWUP)
        self.assertEqual(len(hashes),len(study.FILES))
        path = self.root/"simulated-receipt"
        receipt = {"schema":"cerebro-mask-worker-controls-v1","engine":"Chromium","version":"0.0.0",
            "status":"passed","readerSha256":hashes[study.READER],"legacySha256":study.masks.MASK_SHA,
            "fixtureSha256":hashes[study.BROWSER]}
        path.write_text(json.dumps(receipt))
        self.assertEqual(study.browser_check(path,hashes),"0.0.0")
        with patch.object(study.source,"storage",side_effect=AssertionError("unexpected input")):
            with self.assertRaisesRegex(study.Blocked,"codeLock"):
                study.run(self.root,path,"0"*64)
            for name in receipt:
                path.write_text(json.dumps({**receipt,name:"wrong"}))
                with self.assertRaisesRegex(study.Blocked,"browser"):
                    study.run(self.root,path,lock)


if __name__ == "__main__":
    unittest.main()
