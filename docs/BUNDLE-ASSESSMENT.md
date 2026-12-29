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
