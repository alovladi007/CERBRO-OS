"""Bounded range recovery for pinned, public EEGMMIDB and Sleep-EDF Expanded files."""
from hashlib import sha256
from http.client import IncompleteRead
import re
from time import sleep
from urllib.request import HTTPRedirectHandler, Request, build_opener

from physionet_fetch import ensure

BASE = "https://physionet-open.s3.amazonaws.com/"
ALLOWED = re.compile(
    r"(?:eegmmidb/1\.0\.0/(?:SHA256SUMS\.txt|S[0-9]{3}/S[0-9]{3}R[0-9]{2}\.edf)"
    r"|sleep-edfx/1\.0\.0/(?:SHA256SUMS\.txt|sleep-(?:cassette|telemetry)/[A-Z0-9]+-(?:PSG|Hypnogram)\.edf))"
)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def read_verified(url, digest, limit, opener=None, *, timeout=60):
    """Resume short reads from the official S3 origin. Return only digest-verified bytes."""
    ensure(url.startswith(BASE) and ALLOWED.fullmatch(url[len(BASE):]), "Unexpected release URL")
    ensure(re.fullmatch("[a-f0-9]{64}", digest) and 0 < limit <= 60_000_000,
           "Invalid digest or download limit")
    client = opener or build_opener(NoRedirect())
    payload = bytearray()
    total = None
    stalls = 0
    for _ in range(128):
        start = len(payload)
        request = Request(url)
        if start:
            request.add_header("Range", f"bytes={start}-")
        try:
            with client.open(request, timeout=timeout) as response:
                length = int(response.headers.get("Content-Length", "0"))
                ensure(0 < length <= limit, "Invalid download length")
                if start:
                    expected = f"bytes {start}-{total-1}/{total}"
                    ensure(response.status == 206 and length == total-start
                           and response.headers.get("Content-Range") == expected,
                           "Unexpected download range")
                else:
                    ensure(response.status == 200, "Unexpected download status")
                    total = length
                while len(payload) < total:
                    try:
                        piece = response.read(min(262144, total-len(payload)))
                    except IncompleteRead as incomplete:
                        payload.extend(incomplete.partial)
                        break
                    if not piece:
                        break
                    payload.extend(piece)
        except OSError:
            if stalls >= 5:
                raise
        if total and len(payload) >= total:
            ensure(len(payload) == total and sha256(payload).hexdigest() == digest,
                   "Release digest mismatch")
            return bytes(payload)
        if len(payload) == start:
            ensure(stalls < 5, "Repeated empty responses")
            sleep(2 ** stalls)
            stalls += 1
        else:
            stalls = 0
    raise ValueError("Incomplete download")
