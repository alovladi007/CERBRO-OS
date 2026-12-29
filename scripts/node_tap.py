"""Bounded, serial node:test invocation and strict success-only TAP 13 reader."""
from base64 import b64encode
import hashlib
import math
import os
import re
import secrets
import selectors
import signal
import subprocess
import time


LIMIT = 1024*1024
DIRECTIVE = re.compile(r"(?:^|\s)#\s*(?:skip|todo)\b", re.I)
NUMBER = r"(?:[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)"


def check(value):
    if not value:
        raise ValueError()


def parse(raw, proof, markers=()):
    """Require nested plans, numbered results, matching subtest names and the final runner counters."""
    check(0 < len(raw) <= LIMIT and raw.endswith(b"\n"))
    lines = raw.decode("utf-8").split("\n")[:-1]
    check(len(lines) >= 13 and lines[0] == "TAP version 13")
    check(lines.count("# "+proof) == 1 and not any(DIRECTIVE.search(line) for line in lines[:-8]))
    totals = {}
    for name, line in zip(("tests", "suites", "pass", "fail", "cancelled", "skipped", "todo"), lines[-8:-1], strict=True):
        match = re.fullmatch("# "+name+r" (0|[1-9][0-9]{0,5})", line)
        check(match)
        totals[name] = int(match[1])
    final = re.fullmatch("# duration_ms ("+NUMBER+")", lines[-1])
    check(final and math.isfinite(float(final[1])))
    check(totals["tests"] == totals["pass"] > 0 and
          all(totals[k] == 0 for k in ("fail", "cancelled", "skipped", "todo")))
    # Ignore only diagnostic comment lines. A second plan or summary is never a comment.
    content = []
    for line in lines[1:-8]:
        text = line.lstrip(" ")
        if text.startswith("# ") and not text.startswith("# Subtest: "):
            check(not re.match(r"# (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms)\b", text))
            continue
        content.append(line)
    cursor = 0
    names, top, types = [], [], []

    def scope(depth):
        nonlocal cursor
        check(depth <= 32)
        indent, number = "    "*depth, 0
        while cursor < len(content) and content[cursor].startswith(indent+"# Subtest: "):
            title = content[cursor][len(indent)+11:]
            check(title and len(title) <= 16384)
            cursor += 1
            if cursor < len(content) and content[cursor].startswith(indent+"    # Subtest: "):
                scope(depth+1)
            number += 1
            check(cursor+3 < len(content) and content[cursor] == f"{indent}ok {number} - {title}")
            check(content[cursor+1] == indent+"  ---")
            timing = re.fullmatch(indent+"  duration_ms: ("+NUMBER+")", content[cursor+2])
            check(timing and math.isfinite(float(timing[1])))
            cursor += 3
            kind = re.fullmatch(indent+"  type: '(test|suite)'", content[cursor])
            if kind:
                types.append(kind[1])
                cursor += 1
            check(cursor < len(content) and content[cursor] == indent+"  ...")
            cursor += 1
            names.append(f"{depth}:{number}:{title}\n")
            if not depth:
                top.append(title)
        check(number > 0 and cursor < len(content) and content[cursor] == f"{indent}1..{number}")
        cursor += 1

    scope(0)
    check(cursor == len(content) and len(names) == totals["tests"]+totals["suites"])
    if types:
        check(len(types) == len(names) and types.count("suite") == totals["suites"])
    check(all(any(name.startswith(marker) for name in top) for marker in markers))
    return dict(tests=totals["tests"], suites=totals["suites"],
                orderSha256=hashlib.sha256("".join(names).encode()).hexdigest())


def invoke(folder, root, node, path, env, heap, seconds, markers):
    # An empty module or early exit(0) can otherwise appear as one passing file in TAP.
    # Register a root after-hook inside the isolated test child and require its fresh marker.
    proof = "qualification-finished-"+secrets.token_hex(16)
    hook = ("if(process.env.NODE_TEST_CONTEXT){const {after}=await import('node:test');"
            "after(()=>console.log('"+proof+"'))}")
    uri = "data:text/javascript;base64,"+b64encode(hook.encode("ascii")).decode("ascii")
    args = [str(node), "--v8-pool-size=1", f"--max-old-space-size={heap}", "--test",
            "--test-concurrency=1", "--test-reporter=tap", "--import", uri, path]
    deadline = time.monotonic()+seconds
    raw = bytearray()
    try:
        with subprocess.Popen(args, cwd=root, env=env, pass_fds=(folder,), start_new_session=True,
                              stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as proc:
            try:
                with selectors.DefaultSelector() as selector:
                    selector.register(proc.stdout, selectors.EVENT_READ)
                    while True:
                        remaining = deadline-time.monotonic()
                        if remaining <= 0 or not selector.select(remaining):
                            raise TimeoutError()
                        chunk = os.read(proc.stdout.fileno(), 65536)
                        if not chunk:
                            break
                        raw.extend(chunk)
                        if len(raw) > LIMIT:
                            raise OverflowError()
                code = proc.wait(timeout=max(0, deadline-time.monotonic()))
            except BaseException:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                proc.wait()
                raise
    except (TimeoutError, subprocess.TimeoutExpired):
        return ("timeout" if seconds == 1200 else "time-limit"), None
    except KeyboardInterrupt:
        return "interrupted", None
    except OverflowError:
        return "output-limit", None
    except OSError:
        return "launch-error", None
    if code:
        return "failed", None
    try:
        return "passed", parse(raw, proof, markers)
    except ValueError:
        return "invalid-tap", None
