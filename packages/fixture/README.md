# @canary-leak-gate/fixture

Playwright fixture: plants canaries, captures request bodies, checks capture is complete, then
scans and evaluates the policy. Design: `docs/spikes/capture-matrix.md` ("Task 8 decision").

- `plant()` gives fresh fake values of the five types.
- Capture is a pass-through `context.route('**/*', route.fallback())` plus `context.on('request')`
  reads. No init-script wrapper. A request the route gets for a host that is not loopback is
  aborted, and any captured one fails the run (exit 3). This is not a guarantee that nothing leaves
  the machine: see "Hosts that are not loopback" in `docs/limits.md`.
- `openCapture` / `runFlow` wait `SETTLE_MS` (500 ms) before closing the context, then read the
  sink with `/__received?all=1` and `x-demo-dropped` before resetting it.
- `judge` throws `CaptureIncompleteError` (exit 3) when a sink record was not captured, the sink
  dropped a request, or any captured body is over 1 MiB. `exitCodeOfError` maps a `PolicyError`
  to 2 and anything else to 3.

## How the four uncaptured sends are exempted

Request capture cannot hold four declared sends. `removeDeclaredSend` removes **one** sink record
for the entry being played, never every record on a host, so a second record still fails:

| `via`           | Sink record removed                            | Identified by                                                                                  |
| --------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `serverForward` | the first party's onward call                  | entry's `expectedHost`, the relayed method, the vendor's base path                             |
| `webSocket`     | the frame                                      | `expectedHost`, method `WEBSOCKET`, the planned path                                           |
| `fetchLater`    | the queued request                             | `expectedHost`, the planned method and path                                                    |
| `unload`        | the send from `pagehide` or `visibilitychange` | `expectedHost`, method, path **and** the `x-demo-entry-id` header the sink stores as `entryId` |

Only the unload request carries a browser header. The other three have none to carry, so they are
matched on the entry the caller is playing (known to `runFlow`) plus host, method and path. Gap:
an ordinary uncaptured send with the same host, method and path as one of those three is
indistinguishable from it, and a single such stray in place of the declared send is not caught.
Two records still fail. Because a routed `fetchLater` never reaches the sink, its exemption stays
idle, and any other uncaptured send to the same host, method and path (a `SharedWorker`'s, say)
would be forgiven in its place.

Each WebSocket connection URL that Playwright reports is a captured request (method `GET`, no
headers or body, initiator `other`), scanned and judged by host like any other; one to a host that
is not loopback also fails the run. Frames, the declared `webSocket` blind spot, and handshake
headers and cookies are not scanned. `runFlow` also throws when the page
reports `error` for an entry; `blocked`, `unplayable` and `unsupported` come back in `results`.

## Reports

`toFindingsJson(run)` builds the published findings file (`src/report/findings.schema.json`; types in
`@canary-leak-gate/core`), `validateFindings` checks one, `toJobSummary` writes the markdown for
`GITHUB_STEP_SUMMARY` and `toAnnotations` the `::error` lines (10 at most, then a notice).

- Only policy violations are listed as `findings`.
- A catalogue run sets `entryId` on each request, so a finding on any host can be traced to the
  entry whose page load sent it (`requests[].entry_id`).
- A step's `to` is an index into `strings`, so a decoded string is stored once.
- Request ids must be unique over a run. Capture numbers them from `r1` in every context, so a run
  that joins several captures must renumber them, in `requests` and `violations` alike.
- `catalogueResult` derives a catalogue entry's outcome and result from what was observed, and
  throws for a finding on a blind spot that reached no sink.

## Sends made as the page is left

A send from `pagehide` is not captured. With the route on (measured in Chromium 160), one that
needs a CORS preflight also never leaves the browser, so a leak sent that way neither reaches the
vendor during a test run nor shows in it. The demo's unload entry is one of these and reads
"not exercised". It is played with a `fetch` with `keepalive`, not its `sendBeacon`, because only
a header can identify its sink record.
