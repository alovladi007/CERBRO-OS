"""Minimal, bounded read-only projections of the frozen Dallas tables."""
from csv import reader
from hashlib import sha256
from io import BytesIO, StringIO
import re
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from dallas_source import require

SALT = b"cerebro-dallas-forward-v1|"
ROSTER_FIELDS = ("participant_id", "AgeCog_W1", "AgeCog_W2", "CogW1toW2", "MRIW1toW2",
                 "CogW2toW3", "MRIW2toW3")
RECALL = "HopDelayRcll15"
HIPPO = ("LhHippocampusVol", "RhHippocampusVol")
BASE = "TotalIntracranialVol"
KEYS = ("S#", "Wave", "HasData")
WAVES = (1, 2, 3)


def identifier(text):
    match = re.fullmatch(r"(?:sub-)?([0-9]{1,16})(?:\.0+)?", text.strip())
    require(match is not None, "Ambiguous Dallas key")
    return str(int(match[1]))


def split(ids):
    """No timing, attendance or measurement values enter the split."""
    require(len(ids) > 0 and len(ids) == len(set(ids)), "Missing or duplicate Dallas identifier")
    order = sorted(ids, key=lambda key: sha256(SALT+key.encode("ascii")).digest())
    at = len(ids)*3//5
    return tuple(order[:at]), tuple(order[at:])


def roster(data):
    rows = reader(StringIO(data.decode("utf-8-sig")), delimiter="\t", strict=True)
    header = next(rows)
    require(all(header.count(k) == 1 for k in ROSTER_FIELDS), "Roster headings did not match")
    idcol = header.index("participant_id")
    records = [r for r in rows if r]
    require(all(len(r) == len(header) for r in records), "Malformed roster row")
    ids = [identifier(r[idcol]) for r in records]
    groups = split(ids)
    indices = {k: header.index(k) for k in ROSTER_FIELDS[1:]}
    return groups, {key: {k: r[i].strip() for k, i in indices.items()} for key, r in zip(ids, records)}


def _xml(archive, name):
    info = archive.getinfo(name)
    require(info.file_size <= 3_000_000 and info.flag_bits & 1 == 0, "Unexpected XML member")
    raw = archive.read(info)
    require(b"\0" not in raw and b"<!DOCTYPE" not in raw and b"<!ENTITY" not in raw, "Unsafe XML")
    return raw


def _book(archive):
    entries = archive.infolist()
    require(len(entries) <= 100 and len(set(archive.namelist())) == len(entries)
            and sum(item.file_size for item in entries) <= 40_000_000, "Unexpected workbook structure")
    rids = {}
    for link in ET.fromstring(_xml(archive, "xl/_rels/workbook.xml.rels")):
        require(link.get("Id") not in rids and link.get("TargetMode", "Internal") == "Internal",
                "External or duplicate workbook relationship")
        rids[link.get("Id")] = link.get("Target")
    named = {}
    for tab in ET.fromstring(_xml(archive, "xl/workbook.xml")).findall(".//{*}sheet"):
        name = tab.get("name")
        rid = tab.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id")
        target = rids.get(rid) or ""
        require(re.fullmatch(r"worksheets/sheet[0-9]+\.xml", target)
                and name not in named and "xl/"+target not in named.values(), "Ambiguous worksheet")
        named[name] = "xl/"+target
    ref = ET.fromstring(_xml(archive, "xl/sharedStrings.xml"))
    shared = ["".join(e.text or "" for e in item.iterfind(".//{*}t")) for item in ref]
    return named, shared


def _cell(cell, shared):
    require(cell.find("{*}f") is None, "A required workbook cell contains a formula")
    kind = cell.get("t", "n")
    raw = cell.findtext("{*}v", "")
    if kind == "s":
        require(re.fullmatch("[0-9]{1,7}", raw) and int(raw) < len(shared), "Invalid shared string")
        return shared[int(raw)].strip()
    if kind == "inlineStr":
        return "".join(v.text or "" for v in cell.iterfind(".//{*}t")).strip()
    require(kind in ("n", "str"), "Unexpected cell type")
    return raw.strip()


def _rows(raw, shared):
    previous = 0
    selected = set()
    for _, row in ET.iterparse(BytesIO(raw)):
        if not row.tag.endswith("}row"):
            continue
        number = int(row.get("r"))
        require(previous < number <= 5000 and (previous or number == 1), "Invalid worksheet row sequence")
        values = {}
        for c in row.findall("{*}c"):
            match = re.fullmatch(r"([A-Z]{1,3})([0-9]{1,5})", c.get("r", ""))
            require(match and int(match[2]) == number, "Invalid worksheet coordinate")
            col = match[1]
            if previous and col not in selected:
                continue
            require(col not in values, "Repeated worksheet cell")
            values[col] = _cell(c, shared)
        if number == 1:
            selected = yield values
        elif any(values.values()):
            yield values
        row.clear()
        previous = number


def failed_original(raw):
    sheets = {}
    with ZipFile(BytesIO(raw)) as archive:
        named, shared = _book(archive)
        require(set(named) == {f"WorkingMemory_W{w}" for w in WAVES}, "Original sheet names changed")
        for name, path in named.items():
            header = next(_rows(_xml(archive, path), shared))
            hits = sum(RECALL.casefold() in re.sub("[^a-z0-9]", "", v.casefold()) for v in header.values())
            require(hits == 0, "Original source failure no longer reproducible")
            sheets[name] = hits
    return {"linkedForecasts": "blocked", "required": RECALL, "matchingHeaders": sheets,
            "reason": "The named episodic file duplicates the working-memory object."}


def table(archive, book, name, wave, measures):
    named, shared = book
    require(name in named and name.endswith(f"-W{wave}"), "Worksheet or wave did not match")
    rows = _rows(_xml(archive, named[name]), shared)
    headings = next(rows)
    wanted = KEYS+tuple(measures)
    def cosmetic(label):
        return re.sub(r"[^#a-z0-9]", "", label.casefold())

    # Pin literal labels actually verified in this release and reject competing cosmetic aliases.
    for key in wanted:
        matches = [v for v in headings.values() if re.fullmatch(cosmetic(key)+r"(?:(?:wave|w)[123])?",
                                                               cosmetic(v))]
        require(matches == [key], "Missing or repeated heading")
    cols = {v: c for c, v in headings.items() if v in wanted}
    out = {}
    try:
        row = rows.send(set(cols.values()))
    except StopIteration:
        raise ValueError("Empty Dallas worksheet") from None
    while row is not None:
        key = identifier(row.get(cols["S#"], ""))
        require(key not in out, "Duplicate participant in a Dallas wave")
        require(re.fullmatch(rf"{wave}(?:\.0+)?", row.get(cols["Wave"], "")), "Conflicting wave labels")
        out[key] = tuple(row.get(cols[k], "") for k in ("HasData",)+tuple(measures))
        row = next(rows, None)
    return out


def project(raw, roster_ids, cognitive, waves=WAVES):
    tables, inventory = {}, {}
    with ZipFile(BytesIO(raw)) as archive:
        book = _book(archive)
        for wave in waves:
            specs = [("Episodic Memory", (RECALL,))] if cognitive else [("SubcorticalVolume", HIPPO)]
            if not cognitive and wave == 1:
                specs.append(("GlobalVariables", (BASE,)))
            for stem, measures in specs:
                name = f"{stem}-W{wave}"
                rows = table(archive, book, name, wave, measures)
                keys = set(rows)
                tables[stem, wave] = rows
                inventory[name] = {"fields": list(KEYS+measures), "rows": len(rows),
                                   "unmatchedWorkbook": len(keys-roster_ids),
                                   "unmatchedRoster": len(roster_ids-keys)}
    return tables, inventory
