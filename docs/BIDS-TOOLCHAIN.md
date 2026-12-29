# Checking the released BIDS validator stack

On December 29, 2026 the offline checker matched the released validator
wheel, Deno executable and five local Python files used by the
[CAMRI verification command](CAMRI-VALIDATION.md). **All 53 project
files in the source map matched the tagged validator source.** The
JavaScript schema and mapped JSON agreed after one numeric spelling
difference. A second execution with the expected report digest
reproduced the [complete receipt](BIDS-TOOLCHAIN.json) byte for byte.

This is a separate check of the retained software after validation.
The [tool](../scripts/bids_toolchain.py) reads public code and package
files. It never imports the scientific pipeline, runs Deno or the
validator, opens a research input, changes a study or issues a
processing approval.

## What was checked

| Component | Verification |
| --- | --- |
| Earlier report | Exact SHA-256 of the [CAMRI output](CAMRI-VALIDATION.json) and agreement of all three software hashes and version fields |
| Local Python launcher | Byte checks for the original launcher, inventory helper and three local BIDS modules in the reviewed import path |
| Native runtime | Exact Deno 2.5.6 executable SHA-256 under the original protocol |
| Released wheel | Exact SHA-256 from the [PyPI publication record](https://pypi.org/project/bids-validator-deno/3.1.1/#files), eight unique members, and matching size and SHA-256 for all seven files covered by the internal RECORD |
| Release source | [Tag 3.1.1](https://github.com/bids-standard/bids-validator/releases/tag/3.1.1) resolving to `cee84e101e6d1433530d329756a80ae933a58c2e`, exact build and dependency lock bytes, and source map comparison with 53 upstream project blobs |
| Schema | Release lock resolution of `@bids/schema` 2.0.1, mapped JSON and the literal in the distributed JavaScript, both implementing BIDS 1.11.2 |
| Checker context | CPython version and hash of the current checker executable. These do not reconstruct the original host or its shared libraries. |

The path-bound digest for the 53 project files hashes the sorted ASCII
path, a NUL and the binary SHA-256 of each body. These entries cover
`deno.json` and the project's own mapped `src/` files. They include the
[CLI entry point](https://github.com/bids-standard/bids-validator/blob/cee84e101e6d1433530d329756a80ae933a58c2e/src/api/app.ts),
[schema loader](https://github.com/bids-standard/bids-validator/blob/cee84e101e6d1433530d329756a80ae933a58c2e/src/setup/loadSchema.ts)
and [NIfTI header reader](https://github.com/bids-standard/bids-validator/blob/cee84e101e6d1433530d329756a80ae933a58c2e/src/files/nifti.ts).
Third-party dependency source files are outside this count. The outer
wheel, JavaScript and source map hashes cover the distributed bytes.
The release loader supports an environment override. The pinned CAMRI
launcher uses a clean environment without `BIDS_SCHEMA` or a custom
schema argument. The distribution's stock Python wrapper was not used.

## Numeric spelling discrepancy

The first static comparison stopped because the JSON serializer kept a
whole-valued decimal where the JavaScript bundler emitted an integer.
The only such difference was the expression fixture
`meta.expression_tests[76].result[0]`. The source contains `1.0`
and the emitted literal contains `1`. These denote the same JavaScript
number. The checker requires exactly that source value and type at this
specific location before normalizing it. It does not coerce booleans or
other fields. It checks both original byte digests independently.

For this exact wheel, the checker finds a single bounded literal
between known bundle markers. It converts the data syntax to JSON
without executing JavaScript, rejects duplicate keys, sorts object
keys and compares compact ASCII JSON. Input hashes are verified before
decoding. The decoder applies to this pinned artifact alone. An updated
release needs a new review.

The older dataset declaration **BIDS 1.0.1** and the embedded target
**BIDS 1.11.2** still differ. The check cannot explain differences from
older validation reports, independently rebuild the wheel, authenticate
a user, verify all dependencies against their upstream sources, or
prove which bytes executed at an earlier time. It neither replaces
the complete validation nor changes any OpenNeuro intake hold.

## Repeat offline

Use the original release wheel and native binary described in
[the frozen plan](CAMRI-VALIDATION-PLAN.md). Supply the absolute path
of a trusted Git repository with the official validator tag and objects
available locally. No checkout switch is needed. The checker disables
Git network protocols, lazy fetching and object replacement. Use one
CPU, a trusted environment and a separate private report path.

```sh
umask 077
taskset -c "$CPU" "$PY" -I -B scripts/bids_toolchain.py \
  "$VALIDATOR_GIT" "$VALIDATOR_WHEEL" "$CEREBRO_CAMRI_DENO" \
  --expect-report d2208cafa1f735bbb0f51e8faadf6bb15cbbf2b72442a554587ac4ddd08e9b5b \
  > "$REPORT"
python3 -B -m unittest discover -s tests -p test_bids_toolchain.py
```

The first command requires an exact match including the checker
interpreter. A different CPython build can have a different executable
hash. Without `--expect-report` a successful run emits its observed
receipt for separate review, with all component pins still enforced.
Exit 1 or a missing report leaves the match unverified. A hash can
identify a reviewed set of bytes. It cannot replace trusting the
source of the expected commitments. The [fixture tests](../tests/test_bids_toolchain.py)
cover changed wheel records, source tags, runtime bytes, file aliases,
schema data, decimal handling and failure redaction.
