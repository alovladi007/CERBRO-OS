"""Explicit, serial, anonymous retrieval of the pinned public CAMRI mouse images. No validation or analysis."""
import json
import os
from pathlib import Path
import sys
import time
from urllib.request import HTTPRedirectHandler, build_opener

sys.path.insert(0, str(Path(__file__).resolve().parent))
import camri_inventory as src

BASE = "https://s3.amazonaws.com/openneuro.org/ds002868/"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def fetch(name, declaration):
    src.check(src.NII.fullmatch(name))
    url = BASE+name
    size = declaration[0]
    for attempt in range(3):
        try:
            with build_opener(NoRedirect()).open(url, timeout=35) as response:
                src.check(response.status == 200 and response.url == url)
                data = response.read(size+1)
            src.image_digest(data, declaration)
            return data
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2*(attempt+1))


def acquire(root):
    _, images, _ = src.inventory(root)
    folder = root/"payload"
    folder.mkdir(mode=0o700, exist_ok=True)
    src.private(folder)
    allowed = {Path(path).name for path in images}
    src.check(all(entry.name in allowed for entry in folder.iterdir()))
    counts = {"reused":0, "downloaded":0, "unavailable":0}
    for path, declaration in images.items():
        file = folder/Path(path).name
        if file.exists() or file.is_symlink():
            src.image_digest(src.read_file(file, declaration[0]), declaration)
            counts["reused"] += 1
            continue
        try:
            data = fetch(path, declaration)
        except OSError:
            counts["unavailable"] += 1
            if counts["unavailable"] == 3:
                break
            continue
        src.write_new(folder, file.name, data)
        counts["downloaded"] += 1
    counts["unattempted"] = len(images)-sum(counts.values())
    if not counts["unavailable"]:
        src.cache(root, images)
    return counts


if __name__ == "__main__":
    os.umask(0o077)
    try:
        src.check(len(sys.argv) == 3 and sys.argv[1] == "--fetch-public-ds002868")
        result = acquire(Path(sys.argv[2]))
        print(json.dumps(result, sort_keys=True))
        sys.exit(1 if result["unavailable"] else 0)
    except Exception:
        sys.exit("Acquisition stopped. Check the pinned inventory and private destination.")
