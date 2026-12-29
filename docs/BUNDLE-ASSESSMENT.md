# Signed review of a reproduced calculation

Two people can reproduce the same number and still disagree about what it means. The assessment records that difference. Each review refers to an exact [project bundle](PROJECT-BUNDLE.md), its protocol and the ordered saved calculations. A decision attaches to a run, including the installed recipe and source, rather than a displayed row number alone.

## Coordinator

1. Review the export preview for disclosure, choose the calculations and save the bundle. Keep the original. Give each reviewer the same file and communicate the displayed SHA-256 separately through a trusted channel. Do not derive the expected digest from the received file.
2. Record each expected reviewer fingerprint independently before opening returned assessments. Use separate browser profiles under the respective reviewers’ control. Keep the reviewers' responses separate until both have returned theirs.
3. In **Library → Project review bundle**, supply the original digest, reopen the bundle and expand **Check returned decisions**. Choose a signed file and its expected fingerprint. Optionally supply both fields for a second review. Verify.
4. Review the decision for each calculation. Two identical concerns still need follow-up. Different concerns count as a disagreement even if both would delay the study. One review gives no agreement estimate. Preserve the original receipts and record any resolution separately. If a method or source changes, export and review a new bundle.

## Reviewer

1. Compare the separately received digest with the original bundle by entering it before opening the file. Review the protocol, results, disclosures, exclusions and failure statements. The app replays installed calculations. Check data permissions and original observations separately.
2. Expand **Record and sign decisions**. Show your fingerprint and communicate it separately. The browser keeps a non-exportable signing key for this profile and origin, shared with [literature screening](INDEPENDENT-SCREENING.md). Clearing site data removes the key. A replacement key requires a new fingerprint check. Reuse of a fingerprint can link reviews across projects.
3. Select one category per run. Use **Unable to assess** when evidence is insufficient. If several issues apply, record the most important one and discuss the others through an approved channel. Confirm the decisions and sign. Changing a selection clears the confirmation.
4. Save the receipt alongside your original copy and return only through an approved channel. There is no automatic transmission or project import.

## What the file establishes

The signed payload contains the bundle and protocol digests, the ordered run digests and decision codes, a purpose tag and a local timestamp. The packet includes the public key and an ECDSA P-256 signature. It omits source text, private key material and narrative comments. Each original JSON file is limited to 8 KiB and up to eight runs. Edits, an unknown field, duplicate keys, a reordered run, a reused reviewer key or a mismatched bundle fail verification.

A separately checked fingerprint links the signature to a key. The clock is untrusted. Distinct keys can belong to one person. No identity verification, professional qualification, human independence, authorization to disclose data or clinical approval is inferred. Reproduction of arithmetic alone cannot adjudicate study design.

The automated exercise in `tests/public-comparison-browser.py` uses isolated browser profiles. It checks consent, export, re-verification, a conflicting pair of decisions, a repeated key and stale state at two widths. It cannot substitute for a pilot with independent researchers.

## Check an existing decision on protocol wording

After replaying a bundle in **Library → Reproducibility bundle**, open **Check a signed protocol against this bundle**. First confirm the bundle SHA-256 and the two public key fingerprints through a channel separate from the files. Use the same [signed decision](PROTOCOL-SIGNOFF.md) the reviewer sent back, with the original signed request inside it. Choose the file on this page and enter the author's and reviewer's distinct fingerprints. Do not upload either party's private key.

An exact match requires both signatures, the request link, the assigned keys, the template, version, title, section labels, order and every value. The bundle stores a flat, public projection and omits empty optional fields. The checker restores those fields in template order and computes the signed text digest. The flat protocol digest in the bundle represents a different object. The exporter trims surrounding whitespace, normalizes Unicode and converts line endings. The checker never modifies the signed wording. If the texts differ even in these details, no decision is applied.

Endorsement, a request for revisions and declined endorsement are distinct results. Read the reason on demand and keep it private. A protocol endorsement covers the text only. For example, changing one run while keeping the same numbered protocol leaves the text match intact but invalidates an earlier calculation assessment. Different people can share identical numbered text. Check provenance, research approval, authorship and reviewer independence separately.

The page discards the comparison when a fingerprint, file or bundle digest changes. **Clear decision** also clears the selected file and fingerprints. The check adds nothing to the project, does not attach the decision to an export and never changes the results of the separate calculation assessments.

The [automated comparison tests](../tests/bundle-protocol.test.mjs) exercise all templates, normalization, changed runs, version changes and stale inputs. The [browser scenario](../tests/public-comparison-browser.py) uses local keys and tests both phone and desktop layouts.
