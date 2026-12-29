"""Sequential public input verification for the Cork NICU continuity protocol. No saved waveforms."""
import csv
from hashlib import md5, sha256
from http.client import HTTPException
import io
from pathlib import Path
import re
import struct
from time import sleep
from urllib.error import HTTPError
from urllib.request import build_opener, HTTPRedirectHandler, Request
import zlib

PROTOCOL = "ceee196c4114fc428c4ba659b040aa814b557955"
PROTOCOL_SHA = "318f2f4dea5dd592903a194cd0ff18acdcc19ab4cfbb0c4252d39ac1056ca712"
ROOT = Path(__file__).resolve().parents[1]
BASE = "https://zenodo.org"
ZIP = "EDF_format.zip"
GRADES, META = "eeg_grades.csv", "metadata.csv"
PINS = {
    ZIP: (1645625204, "9fd511aae0b425a7100ee1e13f5a0aea"),
    GRADES: (3584, "7806e87338413c33ac3b78b487e2442d"),
    META: (14417, "ca857b9cef1d560201c102068b833bc4"),
}
TABLES = {
    GRADES: "6d6517c2239492428fc619a80b07779797a593c71b1a52b23359cfc65246a9fc",
    META: "02ae0defdc60bac356b4865b71330d5e584b428dcbe877add8825bb8a8695e55",
}
# Metadata calls the documented C3/C4 average “C3-C4”. Verify both acquisition pairs.
REFERENCE = {200: "C3-C4", 256: "FCz"}
LIMIT = 36*1024*1024


def require(condition, message):
    if not condition:
        raise ValueError(message)


def private(path):
    path = path.resolve()
    require(path.is_dir() and not path.is_relative_to(ROOT) and not path.stat().st_mode & 0o077,
            "Use a private directory outside the repository")
    return path


class DirectOnly(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def get_part(name, start, length, alternative=0):
    require(name in PINS and 0 <= start < start+length <= PINS[name][0] and length <= LIMIT,
            "Invalid source or byte interval")
    paths = (f"records/7477575/files/{name}?download=1", f"api/records/7477575/files/{name}/content",
             f"records/7477575/files/{name}")
    end = start+length-1
    headers = {"Accept-Encoding": "identity"}
    if name == ZIP:
        headers["Range"] = f"bytes={start}-{end}"
    request = Request(BASE+"/"+paths[alternative], headers=headers)
    with build_opener(DirectOnly()).open(request, timeout=150) as response:
        require(response.headers.get("Content-Encoding", "identity") == "identity", "Unexpected encoding")
        if name == ZIP:
            expected = f"bytes {start}-{end}/{PINS[ZIP][0]}"
            require(response.status == 206 and response.headers.get("Content-Range") == expected,
                    "Invalid archive range")
        else:
            require(response.status == 200, "Invalid metadata response")
        data = response.read(length+1)
    if len(data) != length:
        raise OSError("Truncated official response")
    return data


def blocks(name):
    require(name in PINS, "Unknown source")
    total = PINS[name][0]
    offset = 0
    while offset < total:
        for attempt in range(9):
            size = min(total-offset, (16 >> min(attempt//3, 2))*1024*1024)
            try:
                data = get_part(name, offset, size, (0, 1, 2)[attempt % 3])
                break
            except (OSError, HTTPException) as exc:
                if isinstance(exc, HTTPError) and exc.code in (401, 403):
                    raise
                if attempt == 8:
                    raise
                sleep(65 if isinstance(exc, HTTPError) and exc.code == 429 else 2+attempt)
        yield data
        offset += size
        del data


def check_table(name, data):
    require(name in TABLES and (len(data), md5(data, usedforsecurity=False).hexdigest()) == PINS[name]
            and sha256(data).hexdigest() == TABLES[name], "Unexpected metadata content")


def metadata(root):
    tables = []
    for name in TABLES:
        path = private(root)/name
        require(not path.is_symlink(), "Unsafe metadata source")
        if not path.exists():
            payload = b"".join(blocks(name))
            check_table(name, payload)
            with path.open("xb") as f:
                f.write(payload)
        require(path.is_file() and path.stat().st_size == PINS[name][0] and not path.stat().st_mode & 0o077,
                "Invalid private table")
        data = path.read_bytes()
        check_table(name, data)
        tables.append(data)
    return align(*tables)


def align(grades, metadata):
    merged = {}
    for source, payload in enumerate((grades, metadata)):
        rows = csv.reader(io.StringIO(payload.decode("utf-8-sig"), newline=""), strict=True)
        names = ["file_ID", "baby_ID", "epoch_number", "grade"]
        if source:
            names.extend(["sampling_freq", "reference", "EEG_quality_comment", "seizures_YN", "seizures_comment"])
        require(next(rows, None) == names, "Wrong table schema")
        seen = set()
        for row in rows:
            require(len(row) == len(names), "Invalid table width")
            name, key, number, grade = row[:4]
            require(re.fullmatch(r"ID[0-9]{2}", key) and re.fullmatch("[1-5]", number)
                    and name == f"{key}_epoch{number}" and grade in ("1", "2", "3", "4")
                    and name not in seen, "Invalid, duplicate or mismatched record")
            seen.add(name)
            if not source:
                merged[name] = dict(person=int(key[2:]), epoch=int(number), grade=int(grade))
            else:
                require(name in merged and merged[name]["grade"] == int(grade) and row[4] in ("200", "256")
                        and row[5] == REFERENCE[int(row[4])], "Inconsistent metadata")
                merged[name]["hz"] = int(row[4])
        require(len(seen) == 169, "Incomplete tables")
    people = {row["person"] for row in merged.values()}
    require(len(people) == 53, "Incorrect subject coverage")
    for person in people:
        group = [r for r in merged.values() if r["person"] == person]
        require(len({r["hz"] for r in group}) == 1 and 1 <= len(group) <= 5, "Acquisition changed within person")
    return merged


class Stream:
    def __init__(self, chunks):
        self.iterator = iter(chunks)
        self.view = memoryview(b"")
        self.position = 0
        self.md5 = md5(usedforsecurity=False)
        self.sha = sha256()

    def take(self, n):
        require(0 <= n <= LIMIT, "Oversized ZIP read")
        result = bytearray()
        while n:
            if not self.view:
                item = next(self.iterator, b"")
                require(0 < len(item) <= LIMIT, "Truncated ZIP or oversized block")
                self.view = memoryview(item)
            part = self.view[:n]
            self.md5.update(part)
            self.sha.update(part)
            self.position += len(part)
            self.view = self.view[len(part):]
            result.extend(part)
            n -= len(part)
        return result

    def finish(self, commitment):
        require(not self.view and next(self.iterator, None) is None
                and (self.position, self.md5.hexdigest()) == commitment, "Incomplete or changed archive")
        return self.sha.hexdigest()


def inflate(stream, method, compressed, expected):
    require(method in (0, 8) and 0 <= compressed <= LIMIT and 0 <= expected <= LIMIT, "Unsupported ZIP member")
    if method == 0:
        require(compressed == expected, "Bad stored member size")
        return stream.take(compressed)
    data = bytearray()
    decoder = zlib.decompressobj(-15)
    while compressed:
        n = min(262144, compressed)
        data.extend(decoder.decompress(stream.take(n), expected+1-len(data)))
        compressed -= n
        require(len(data) <= expected and not decoder.unconsumed_tail and not decoder.unused_data,
                "Unexpected DEFLATE size")
    require(decoder.eof and len(data) == expected, "Corrupt DEFLATE member")
    return data


def read_zip(stream, visit, commitment):
    """Restricted small-member ZIP reader. Check local/central records and never extract paths."""
    entries = {}
    while True:
        offset = stream.position
        signature = stream.take(4)
        if signature == b"PK\x01\x02":
            break
        require(signature == b"PK\x03\x04", "Expected ZIP local header")
        _, flag, method, _, _, crc, packed, size, n, extra = struct.unpack("<5H3L2H", stream.take(26))
        require(0 < n <= 256 and not flag & ~0x806 and len(entries) < 512, "Unsupported ZIP flags or name")
        name = bytes(stream.take(n))
        stream.take(extra)
        require(name not in entries and b"\0" not in name, "Duplicate or invalid ZIP member")
        raw = inflate(stream, method, packed, size)
        require(zlib.crc32(raw) == crc, "ZIP CRC mismatch")
        entries[name] = (flag, method, crc, packed, size, offset)
        visit(name, raw)
        del raw
    start, count = offset, len(entries)
    while signature == b"PK\x01\x02":
        fields = struct.unpack("<6H3L5H2L", stream.take(42))
        _, _, flag, method, _, _, crc, packed, size, n, extra, comment, disk, _, _, local = fields
        name = bytes(stream.take(n))
        stream.take(extra+comment)
        require(disk == 0 and entries.pop(name, None) == (flag, method, crc, packed, size, local),
                "ZIP directory does not match local headers")
        signature = stream.take(4)
    length = stream.position - start - 4
    require(signature == b"PK\x05\x06" and not entries, "Incomplete central directory")
    *directory, comment = struct.unpack("<4H2LH", stream.take(18))
    require(directory == [0, 0, count, count, length, start], "Invalid ZIP end record")
    stream.take(comment)
    return stream.finish(commitment)


def process(chunks, roster, measure, progress):
    measured = {}
    def visit(name, raw):
        if name == b"EDF_format/" or name.startswith(b"__MACOSX/") or name == b"EDF_format/.DS_Store":
            return
        match = re.fullmatch(rb"EDF_format/(ID[0-9]{2}_epoch[1-5])\.[Ee][Dd][Ff]", name)
        require(match, "Unexpected archive member")
        code = match[1].decode("ascii")
        require(code in roster and code not in measured, "Unmatched waveform")
        item = roster[code]
        result = measure(raw, item["hz"], item["person"], item["epoch"])
        measured[code] = {**item, "sha256": sha256(raw).hexdigest(), **result}
        progress(len(measured))
    archive_hash = read_zip(Stream(chunks), visit, PINS[ZIP])
    require(set(measured) == set(roster) and len({r["sha256"] for r in measured.values()}) == 169,
            "Incomplete or duplicated waveforms")
    return dict(protocol=PROTOCOL, archive=archive_hash, files=TABLES,
                hours=[measured[key] for key in sorted(measured)])
