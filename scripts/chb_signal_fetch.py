"""Stream one pinned public CHB-MIT object. No persistent signal cache."""
from hashlib import sha256
from http.client import IncompleteRead
import re
from time import sleep
from urllib.request import Request, HTTPRedirectHandler, build_opener

from chb_signal_source import require, source

BASES = ("https://physionet-open.s3.amazonaws.com/", "https://physionet.org/files/",
         "https://s3.amazonaws.com/physionet-open/")
BLOCK = 8 * 1024 * 1024
MAX_EDF = 256 * 1024 * 1024


class PublicRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, url):
        target = req.full_url.replace(BASES[1],BASES[0])
        if not req.full_url.startswith(BASES[1]+source.RELEASE) or url.split("?",1)[0] != target:
            return None
        return super().redirect_request(req,fp,code,msg,headers,url)


def download(path, digest, output, *, opener=None, progress=None):
    """Write to a caller-owned anonymous file. Validate the complete object before returning."""
    require(re.fullmatch(r"chb\d{2}/chb\d{2}[abc]?_\d+\+?\.edf(?:\.seizures)?", path)
            and path[:5] == path[6:11] and re.fullmatch(r"[a-f0-9]{64}",digest),
            "Invalid public source path or digest")
    limit = 65536 if path.endswith(".seizures") else MAX_EDF
    client = opener or build_opener(PublicRedirect())
    current = sha256()
    total = None
    offset = stalls = 0
    output.seek(0)
    output.truncate(0)
    for _ in range(512):
        start = offset
        base = BASES[stalls % len(BASES)]
        stop = min(total or limit, offset+BLOCK)-1
        request = Request(base+source.RELEASE+path, headers={"Range":f"bytes={start}-{stop}"})
        try:
            with client.open(request, timeout=90) as resp:
                length = int(resp.headers.get("Content-Length", "0"))
                if resp.status == 206:
                    matched = re.fullmatch(r"bytes (\d+)-(\d+)/(\d+)",resp.headers.get("Content-Range",""))
                    require(matched, "Missing range metadata")
                    low, high, size = map(int, matched.groups())
                    require(low==start and high==min(stop,size-1) and length==high-low+1,
                            "Unexpected byte range")
                else:
                    require(resp.status==200 and start==0, "Expected a resumed range")
                    size = length
                require(0 < length <= size <= limit and total in (None,size), "Inconsistent object length")
                total = size
                while offset < start+length:
                    try:
                        chunk = resp.read(min(65536, start+length-offset))
                    except IncompleteRead as err:
                        chunk = err.partial
                    if not chunk:
                        break
                    require(offset+len(chunk)<=start+length, "Unexpected trailing bytes")
                    output.write(chunk)
                    current.update(chunk)
                    offset+=len(chunk)
        except OSError:
            if stalls>=8 and offset==start:
                raise
        if progress:
            progress(offset,total)
        if offset==total:
            require(current.hexdigest()==digest,"Source object digest changed")
            output.flush()
            output.seek(0)
            return total
        stalls = stalls+1 if offset==start else 0
        require(stalls<9, "No transfer progress")
        if stalls:
            sleep(min(15,2**stalls))
    raise ValueError("Incomplete release object")
