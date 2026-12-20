"""Consolidate reviewed aggregate checkpoints from prior EEG runs. Offline only."""
import argparse
from contextlib import ExitStack
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from replay_eeg import GROUPS, ensure, lock, private, verify


def collect(group, destination, sources):
    ensure(group in GROUPS and sources, "Choose a report group and at least one input folder")
    sources = [private(s) for s in sources]
    destination.mkdir(mode=0o700, exist_ok=True)
    destination = private(destination)
    roots = [destination, *sources]
    ensure(len(set(roots)) == len(roots), "Use distinct folders")
    result = {}
    with ExitStack() as stack:
        for root in sorted(roots):
            stack.enter_context(lock(root))
        temp = Path(stack.enter_context(TemporaryDirectory(dir=destination)))
        for key in GROUPS[group]:
            name = key+".json"
            existing = [p/name for p in roots if (p/name).exists() or (p/name).is_symlink()]
            # Validate every copy, including the destination, before installing anything.
            for report in existing:
                verify(key, report)
            if not existing:
                result[key] = "absent"
            elif existing[0].parent == destination:
                result[key] = "verified"
            else:
                candidate = temp/name
                with existing[0].open("rb") as source, candidate.open("xb") as out:
                    out.write(source.read(262145))
                verify(key, candidate)
                result[key] = "copied"
        for key, action in result.items():
            if action == "copied":
                os.link(temp/(key+".json"), destination/(key+".json"))
    return dict(group=group, reports=result, allReportsPresent="absent" not in result.values())


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("group", choices=GROUPS)
    parser.add_argument("destination", type=Path)
    parser.add_argument("sources", type=Path, nargs="+")
    print(json.dumps(collect(**vars(parser.parse_args())), sort_keys=True))
