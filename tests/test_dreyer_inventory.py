"""Directory-only tests. Construct artificial ZIP members without raw events or signals."""
import io
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from zipfile import ZipInfo, ZIP_DEFLATED

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import dreyer_inventory as audit


def generated():
    entries = []
    for group, size in zip("ABC", (60, 21, 6)):
        for i in range(1, size+1):
            alias = group+str(i+100)
            tails = ["CE_baseline", "OE_baseline", "R1_acquisition", "R2_acquisition"]
            tails += [f"R{k}_onlineT" for k in range(3, 5 if group == "A" and i == 2 else 7)]
            for tail in tails:
                f = ZipInfo(f"BCI Database/Signals/DATA {group}/{alias}/{alias}_{tail}.gdf")
                f.header_offset = 100*len(entries)
                f.file_size, f.compress_size = 40, 20
                f.compress_type = ZIP_DEFLATED
                f.CRC = len(entries)
                entries.append(f)
    return entries


class DirectoryOnly(unittest.TestCase):
    def test_census_omits_subjects_and_never_reads_payload(self):
        entries = generated()+[ZipInfo("excluded.csv")]
        counts = audit.summarize(entries)
        source = Path(__file__).resolve().parents[1]/"web/lib/dreyer-inventory-evidence.mjs"
        published = json.loads(source.read_text().split("export const evidence = ")[1].rstrip(";\n"))
        for key, group in counts.items():
            self.assertEqual(group, published[key])
            self.assertEqual(group["missingMotorSlots"], 2)
        self.assertFalse(published["signalsVerified"])
        self.assertNotIn("A101", json.dumps(counts))

    def test_invalid_or_duplicated_gdf_fails(self):
        for field, value in (("header_offset", 0), ("CRC", 0), ("filename", "../file.gdf"),
                             ("flag_bits", 1), ("compress_size", 0)):
            entries = generated()
            setattr(entries[-1], field, value)
            with self.assertRaises(ValueError):
                audit.summarize(entries)
        with self.assertRaises(ValueError):
            audit.summarize(generated()[:-1])

    def test_network_must_honor_exact_bounded_range_before_reading(self):
        with patch.object(audit, "build_opener") as opener:
            response = opener.return_value.open.return_value.__enter__.return_value
            for status, header in ((200, ""), (206, "bytes 0-10/20")):
                response.status = status
                response.headers = {"Content-Range":header}
                with self.assertRaises(ValueError):
                    audit.fetch()
            response.read.assert_not_called()
        for data in (b"",bytes(audit.SIZE-audit.START),bytes(audit.SIZE-audit.START+1)):
            with self.assertRaises(ValueError):
                audit.checked(data)

    def test_virtual_directory_cannot_seek_into_signals(self):
        d = audit.Directory(b"tail")
        self.assertEqual(d.seek(-4,io.SEEK_END),audit.SIZE-4)
        self.assertEqual(d.tell(),audit.SIZE-4)
        self.assertEqual(d.read(),b"tail")
        with self.assertRaises(ValueError):
            d.seek(0)
