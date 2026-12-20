"""Generate a browser allowlist of paired release checksums only."""
from pathlib import Path
import argparse
import json
from sleep_cassette import inventory


def module(index):
    pairs = sorted([s["PSG"][1], s["Hypnogram"][1]] for s in inventory(index).values())
    return ("// PhysioNet Sleep-EDF 1.0.0 (Kemp 2013, ODC-By 1.0). See docs/SLEEP-CASSETTE-PROTOCOL.md.\n"
            "export const pairs = new Map([\n"+",\n".join("  "+json.dumps(pair) for pair in pairs)+"\n]);\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("index", type=Path)
    print(module(parser.parse_args().index.read_bytes()), end="")
