# Research integration checks · December 29, 2026

[Pull request 27](https://github.com/alovladi007/CERBRO-OS/pull/27) integrated the research work into `main`. Each result below applies to the recorded source revision. These checks cover software behavior. They do not authorize clinical use, a production deployment or transfer of study data.

## Checks with restricted local inputs

At [37cf6d9](https://github.com/alovladi007/CERBRO-OS/commit/37cf6d9020f03d80cbcc2044ed7abd78b5a49480), tree `dcb31baeeeb7e9618e4502306b9553f84c78124a`, all [27 checks with local inputs](PRIVATE-QUALIFICATION-120.json) passed. Hashes for all 1,530 tracked files matched before and after the run. The runner recorded 297.579 seconds and a peak of 262,472 KiB. The check selection has SHA-256 `7e304cfd563b292baf50db831be9f44b50679c4f162c814dc0fe49dff5d9dc27`. The public report omits input paths and recordings. See the [private qualification procedure](PRIVATE-QUALIFICATION.md).

[Six browser tests failed](https://github.com/alovladi007/CERBRO-OS/actions/runs/52577392584) on this revision. They covered accounts, team comments, protocol signoff, the NIfTI cohort search, a Dallas study count and a hidden neonatal control.

## Browser corrections and regression tests

At [71c2fa8](https://github.com/alovladi007/CERBRO-OS/commit/71c2fa82178a7a2873b876f4a23be8463b3af06d), tree `3ec61b3537ed3a04402c06849cc257d921bfc62f`, all [73 Chromium suites](https://github.com/alovladi007/CERBRO-OS/actions/runs/52579000232) passed in sequence. [Hosted Node tests](https://github.com/alovladi007/CERBRO-OS/actions/runs/52579000034) passed 1,035 of 1,038 tests on each of Node 20 and 22 with three optional skips. A separate PostgreSQL job ran 47 tests. [Hosted Python and encoder tests](https://github.com/alovladi007/CERBRO-OS/actions/runs/52579000068) passed 1,105 routine methods and skipped 27 checks requiring local inputs.

| Local check on 71c2fa8 | Coverage | Retries |
| --- | --- | ---: |
| [Node 24.24.0](NODE-QUALIFICATION-121.json) | 1,038 tests across 189 files, including the walking dataset, static install and rollback, and PostgreSQL | 0 |
| [Python 3.12.16](PYTHON-QUALIFICATION-121.json) | 1,022 routine checks across 148 suites plus 83 encoder checks across 10 suites. The 27 private checks were skipped. | 0 |
| [Chromium](BROWSER-QUALIFICATION-121.json) | All 73 routine scripts across 73 attempts, excluding the separate external recording test and optional paths | 0 |

Two audits of the local Chromium history produced byte-identical results. The auditor checked its recorded runtime, browser and source and linked the Python summary. The installed package versions differed from the hosted browser configuration. The hosted run above provides separate evidence for its own environment.

The offline npm install omitted the optional database driver. The local Node run used an existing dependency tree checked against the same lockfile, PostgreSQL 17.9 and 17.12 backup tools. The Node audit checked the ledger against a saved prefix from the first 12 files and the final verification receipt. The Python audit checked the suite selections and declared skips for both environments. Running each audit twice gave byte-identical reports. The audits checked the recorded evidence without rerunning the suites.

The private and routine runs used different commits. A release decision needs checks on the exact revision and the selected host. See [test discovery](CI-QUALIFICATION.md) and [the remaining decisions](ROADMAP.md).

## Initial integration on main

All six hosted jobs succeeded at [5605081](https://github.com/alovladi007/CERBRO-OS/commit/56050811be8f793fdc826894764db49bb41bb6f7). They covered [Node 20, Node 22 and PostgreSQL](https://github.com/alovladi007/CERBRO-OS/actions/runs/52583853292), [the two research pipelines](https://github.com/alovladi007/CERBRO-OS/actions/runs/52583853279) and [the browser benchmark](https://github.com/alovladi007/CERBRO-OS/actions/runs/52583853508). This was the initial integration revision, before the separate rebuild results and local probability review interface.
