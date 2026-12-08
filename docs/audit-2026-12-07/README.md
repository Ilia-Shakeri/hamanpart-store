# Repository audit and repair, 2026-12-07

Started from `883f91c`. [BASELINE.md](BASELINE.md) is the report written before any edit. [ledger.json](ledger.json) holds each finding with its status and closure.

## Score

| Domain | Weight | Baseline | Round 1 | Final |
| --- | --- | --- | --- | --- |
| Storefront, customer and checkout | 15 | 3.8 | 13.4 | 15.0 |
| Admin roles and workflows | 10 | 3.6 | 9.5 | 10.0 |
| Persian RTL design, accessibility, responsiveness, motion | 15 | 1.9 | 11.9 | 15.0 |
| API, orders, inventory and database | 20 | 13.3 | 20.0 | 20.0 |
| Security, authentication and privacy | 20 | 11.7 | 20.0 | 20.0 |
| Tests and maintainability | 10 | 1.7 | 7.5 | 10.0 |
| Performance, build, CI and operations | 7 | 2.5 | 6.0 | 6.0 |
| Documentation and file integrity | 3 | 1.2 | 3.0 | 3.0 |
| **Total of 100** | 100 | **39.6** | **91.3** | **99.0** |

The checks and weights did not change between rounds. The final deductions are two half points: the new CI steps had not run on GitHub when this was written (P06), and the Linux service files have been read but not started (P07).

## Findings

162 findings stood at the baseline: 32 P2 and 130 P3. 158 closed, 2 owner decision, 1 needs Linux host, 1 left as is. Two later verification rounds found 37 more, none above P2, and all are repaired.

| Not closed | Why |
| --- | --- |
| HP-091 | One unpaid order can hold all stock for 24 hours. Listed as a launch gate in deploy/README.md; a cap changes documented behaviour. |
| HP-104 | Directives, backup service and timer added and reviewed; not started on a Linux host. |
| HP-155 | The formatter script stays because the Figma hook calls it; AGENTS.md now says not to run it. |
| HP-160 | File left in place and listed in docs/README.md. |

## Verification

| Check | Result |
| --- | --- |
| Clean install, build, typecheck of code and tests | pass, 0 advisories |
| Backend tests | 109 of 109, from 48 |
| Frontend tests | 362 of 362, from 110, also in shuffled order |
| Started server, development and production | pass |
| Journeys in Chromium and WebKit | guest order with a lost reply gives one order; eight buyers for three units give three orders; expired sessions, two tabs, pre-launch closure |
| Accessibility scan at 320, 390, 768 and 1440 | no reachable violations |
| Database from `883f91c` | opens in the new code, and back in the old code for rollback |

## Not verified here

Firefox, Safari itself, Windows, screen readers, physical phones, the Linux service and proxy files, and the public demo address.

## Removed file

`src/product-detail.css`: no file imported it after the stylesheets were consolidated.
