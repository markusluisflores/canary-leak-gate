# Canary Leak Gate

A Playwright fixture and CI gate that plants fake personal data (email, phone, SIN-format number,
postal code, name) in an end-to-end flow and fails the run if it finds any of it, including hashed
or encoded forms it reads, in a captured request to a host that
[`privacy.policy.yml`](privacy.policy.yml) does not allow. Not every send is captured. It runs
against a bundled demo lender and five fake vendors; it is not a package you can install into
another app. Capture was measured before it was built: see the
[capture matrix](docs/spikes/capture-matrix.md).

**[Evidence site](https://markusluisflores.github.io/canary-leak-gate/)** ·
[red CI run](https://github.com/markusluisflores/canary-leak-gate/actions/runs/51232104986)
(leaks turned on) ·
[green CI run](https://github.com/markusluisflores/canary-leak-gate/actions/runs/51239291910)
(leaks off) · Recording pending.

<!-- prettier-ignore-start -->
<!-- results:start -->

**29 of 29 seeded leaks inside the encoding matrix were found, and 0 of 6 outside it.**
**Sealed hold-out, scored once: 8 of 8 leaks found.**

- **Inside the matrix, by category:** ai-prompt 2 of 2, body-type 2 of 2, embedded-base64 1 of 1, encoded 5 of 5, escaping 2 of 2, hashed 4 of 4, header 2 of 2, plain 3 of 3, structure 3 of 3, vendor-shape 5 of 5.
- **Hold-out:** 13 entries (8 leaks and 5 controls), scored 2026-12-24, violations on 0 of the controls; 3 of the 5 could hardly be reported by any detector. A small sample: no category has more than 2 leaks, so it is not evidence that a category is covered.
- **Controls:** violations on 0 of 16 in the catalogue run. Weak evidence: 9 of them could hardly fail.
- **Declared blind spots (12):** 8 missed as declared, 3 not exercised, 1 caught although declared.
- **Sources:** [catalogue run #3](https://github.com/markusluisflores/canary-leak-gate/actions/runs/51231955539) of 2026-12-23 and the [hold-out run](https://github.com/markusluisflores/canary-leak-gate/actions/runs/51495111578). The entries were written blind, but by this project, on fake vendors.

<!-- results:end -->
<!-- prettier-ignore-end -->

## Status

v1 is done. There is no freeze: work continues whenever there is a reason to.

## Run it

Needs Git and Node 26, in PowerShell:

```powershell
git clone https://github.com/markusluisflores/canary-leak-gate.git
npm --prefix canary-leak-gate ci
npm --prefix canary-leak-gate run try
```

The last command installs Playwright's Chromium if it is missing and runs the gate on the demo
flow with no leak turned on, so it passes. To see it fail, put
`["leak-adpixel-google-hashed-email"]` in `canary-leak-gate\gate-leaks.json` and run the last
command again.

## Prior art

The matching method is not new: chained decoding and hashing of planted values comes from
Englehardt et al. (2018) and Leaky Forms (2022). Leaky Forms' detector, `LeakDetector.py`, covers
more encodings than this one.
[Blacklight](https://themarkup.org/blacklight),
[TrackHAR](https://github.com/tweaselORG/TrackHAR) and
[playwright-privacy-guard](https://github.com/leonkrix/playwright-privacy-guard) each did parts of
this first. See [related tools](docs/related-tools.md) for the one-line difference with each.

The name has nothing to do with AWS CloudWatch Synthetics "canaries", which are scheduled
synthetic-monitoring scripts. Here a canary is a planted fake value.

## Limits

- **Browser-side only.** Server-side forwarding is invisible to it. Canada's Privacy Commissioner
  [found in 2023](https://www.priv.gc.ca/en/opc-actions-and-decisions/investigations/investigations-into-businesses/2023/pipeda-2023-001/)
  that Home Depot had sent Meta the hashed email addresses and purchase details of in-store
  customers who asked for an e-receipt; nothing a browser-side gate watches would have shown that.
- It finds the values it planted, not any personal data, and only in the flows a test runs.
- **Not seen, as measured:** sends from `pagehide` or `visibilitychange` during a same-origin
  navigation (the fake vendor received 10 of 10, capture saw 0 of 10; a declared blind spot),
  requests from a `SharedWorker`, the contents of a disk-picked file inside `FormData`,
  `fetchLater()` with capture on, and WebSocket
  frames, headers and cookies. A WebSocket's connection URL is scanned,
  except a `SharedWorker`'s, or one opened while the page is leaving.
- **Service workers** are blocked, so their traffic is not tested.
- **Dedicated Web Worker** requests are seen, so that declared blind spot reads "caught although declared",
  not missed.
- **Storage is not checked:** what a page writes to `localStorage`, IndexedDB or cookies is out of
  scope. Only requests are inspected.
- **Not read:** compressed bodies, a hash of a hash, host names, among others.
- **A captured request body over 1 MiB fails the run with exit 3**, even when nothing leaked.
- **Capture changes CORS behaviour:** with it on, Chromium can send a request that a failed
  preflight would have stopped, so the gate can report a send that production would block.

Not legal advice, and not a compliance certificate. [The full list of limits](docs/limits.md) has
what was measured.

## The gate and the capture matrix

- **Capture was measured before it was built.** In Chromium, Playwright's plain request events
  lose `Blob` and `File` request bodies; a pass-through route keeps them
  ([capture matrix](docs/spikes/capture-matrix.md), with its gaps).
- **Completeness is checked.** The demo's vendors record what they receive. A request they got and
  capture did not fails the run, except the declared sends that request capture cannot hold.
- **Vendor-normalised forms** (trimmed and lowercased email, E.164 phone, compact postal code) are
  searched plain, hex, and hashed with MD5, SHA-1, SHA-256 or SHA-512, inside up to three layers of
  URL, base64, hex or JSON.
- **Policy per data type and host**, denying by default. Exit codes: 0 clean, 1 violations,
  2 invalid input, 3 capture incomplete or internal error. Violations become annotations and a job summary.

```mermaid
flowchart LR
  FLOW[Playwright flow with planted values] --> CAP[capture: route and request events]
  CAP --> CHECK[completeness check]
  SINK[fake vendors' records] --> CHECK
  CHECK --> SCAN[detector]
  SCAN --> POLICY[privacy.policy.yml]
  POLICY --> OUT[exit code, annotations, findings JSON]
```

In this repository the `gate` and `catalogue` workflows run on pull requests but are not required
checks.

## Contributing and licence

[CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) · MIT.
