# Capture matrix: what Playwright can see of an outgoing body

Spike for Task 2, run on 2026-12-14. Every cell below comes from a run of `spikes/capture/`, compared with what a local sink server actually received. Nothing is filled from documentation.

```powershell
# on a fresh clone, install both browsers first
npx playwright install chromium firefox
npx playwright test --config spikes/capture/playwright.config.ts
```

The run writes two reports per browser project, `test-results/capture-<project>.md` and `test-results/capture-close-<project>.md`; the tables here are copied from those reports.

| Item                                                | Value                                                             |
| --------------------------------------------------- | ----------------------------------------------------------------- |
| Playwright                                          | 1.66.0                                                            |
| Chromium (headless shell, what the gate and CI run) | 160.0.8195.19                                                     |
| Chromium (full build, new headless)                 | 160.0.8195.19, differences from the headless shell are noted below |
| Firefox (cross-check column only)                   | 162.0                                                             |
| Machine                                             | Windows 11, Node 26.13.1. Not run on Linux CI, and not run headed |
| Transport                                           | plain HTTP/1.1 between `*.localhost` hosts, cross-origin          |

The full Chromium build gave the same tables as the headless shell, with two exceptions: the matrix CDP columns were not run there, and the racing counts under "Closing straight after a send" differed.

Three capture methods were measured, never combined:

- **plain:** request events with nothing installed.
- **routed:** a pass-through route (`route.fallback()`), no wrapper.
- **wrapper:** the init script in `spikes/capture/wrapper.ts`, no route.

## Conclusions

1. **Plain request events lose `Blob` and `File` bodies in Chromium.** `request.postDataBuffer()` was empty for them on every API, inside `FormData` too, and for a file picked from disk. String and `ArrayBuffer` bodies were present, including 2 MiB strings and all 256 byte values.
2. **With a pass-through route, Chromium keeps them.** `route.request().postDataBuffer()` and the events' `postDataBuffer()` matched the sink in every matrix cell that was sent and in the other body rows, except a disk file inside `FormData` (partial). In the matrix, the bytes the sink received did not change. Routing has other side effects, listed below.
3. **The init-script wrapper is not used.** It matched in every matrix cell, but:
   - it missed form submits, and neither dedicated nor shared workers reported to it;
   - in Chromium, with it installed, the request events carried no body for any `fetch` in the other body rows, string and `ArrayBuffer` ones included;
   - in Firefox it stopped a `keepalive` `fetch` made just before a navigation, or in `beforeunload`, from being sent at all: the sink received 0 of 10 with it and 10 of 10 both plain and routed;
   - in Firefox it also missed sends from `pagehide` and `visibilitychange` that the sink received: `Blob` beacons and `keepalive` `fetch`, 0 of 10 each.
4. **Nothing sees a send made from `pagehide` or `visibilitychange` while Chromium navigates away.** The sink received 10 of 10; request events, CDP, `route` and the wrapper saw 0 of 10. This was measured with a navigation to another page on the same origin; `page.close()` and cross-origin navigations were not measured.
5. **`*.localhost` resolves in Chromium and Firefox under Playwright** with no launch flags. The two browsers used different loopback addresses (Chromium: ::1 (592 requests); Firefox: 127.0.0.1 (553 requests)), so a server must listen on both. **Node does not resolve it** on this machine (`dns.lookup` gives `ENOTFOUND`).

## Task 8 decision: route-based capture, no wrapper

This takes the fallback the plan allows for in place of the wrapper (design decision 11 leaves the choice to this matrix).

```mermaid
flowchart LR
  PAGE[page, frame or dedicated worker] --> NET[Chromium network stack]
  NET -->|interception on| EV["context.on('request'): URL, headers, postDataBuffer()"]
  EV --> CORE[detector]
  NET --> SINK[vendor sink]
  SHARED[shared worker] -. sends, but no request event .-> SINK
  SINK -. completeness cross-check .-> CORE
```

- Register a pass-through `context.route('**/*', (route) => route.fallback())` before the test's own code. Its only job is to turn interception on.
- Read URL, headers and body from `context.on('request')`, not from the route handler. A test's own `page.route` takes priority over the fixture's route: in the run, a request the test fulfilled never reached the handler, and the event still carried the body.
- Never use `route.fetch()` in the fixture: it sends from Node, which does not resolve `*.localhost`. (Inferred from the DNS result; `route.fetch` itself was not run.)
- Keep `serviceWorkers: 'block'`.
- Keep the vendor-sink completeness check. It is meant to turn the gaps below into a loud failure in the demo.
- Keep capture behind one interface, so another source can replace it.

The wrapper in `spikes/capture/wrapper.ts` stays as spike code.

### What routing changes

**In Chromium, a refused CORS preflight no longer stops the request.** A cross-origin `fetch` with a custom header was sent to a path whose `OPTIONS` the sink refuses:

| browser | pass | label | page fetch | OPTIONS at the sink | POST at the sink | request event | route handler |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Chromium | plain | fetch with a custom header, preflight refused | TypeError | yes | no | yes | - |
| Firefox | plain | fetch with a custom header, preflight refused | TypeError | yes | no | yes | - |
| Chromium | routed | fetch with a custom header, preflight refused | sent | no | yes | yes | called |
| Firefox | routed | fetch with a custom header, preflight refused | TypeError | yes | no | yes | called |
| Chromium | wrapper | fetch with a custom header, preflight refused | TypeError | yes | no | yes | - |
| Firefox | wrapper | fetch with a custom header, preflight refused | TypeError | yes | no | yes | - |

Plain, the `POST` was never sent and the page's `fetch` threw `TypeError`. With the route, no `OPTIONS` reached the sink, the `POST` did, and the page saw success. So under the gate a request that a real browser would block is sent: a flow can pass in the test and fail in production, and the gate can report a send that production would not make. This is a README limit. Firefox still sent the `OPTIONS` and held the `POST` back when routed. Why Chromium differs was not investigated.

A request event is not proof of a send: in every row above where the sink never got the `POST`, the event still fired.

In Chromium, routing also removed `fetchLater()` from the request events: the timer and navigation cases were seen plain and not seen routed.

### Closing straight after a send

Each send was made from `page.evaluate` without waiting for it, and the context was closed at once or after 500 ms. Each try had its own context, 20 tries per row:

| browser | pass | send | context.close() | sink received | request event | event seen when evaluate returned |
| --- | --- | --- | --- | --- | --- | --- |
| Chromium | plain | Blob beacon | at once | 20/20 | 20/20 | 20/20 |
| Chromium | plain | Blob beacon | after 500 ms | 20/20 | 20/20 | 20/20 |
| Chromium | plain | keepalive fetch | at once | 20/20 | 20/20 | 20/20 |
| Chromium | plain | keepalive fetch | after 500 ms | 20/20 | 20/20 | 20/20 |
| Chromium | plain | image | at once | 20/20 | 20/20 | 20/20 |
| Chromium | plain | image | after 500 ms | 20/20 | 20/20 | 20/20 |
| Chromium | plain | plain fetch | at once | 20/20 | 20/20 | 20/20 |
| Chromium | plain | plain fetch | after 500 ms | 20/20 | 20/20 | 20/20 |
| Chromium | routed | Blob beacon | at once | 0/20 | 20/20 | 0/20 |
| Chromium | routed | Blob beacon | after 500 ms | 20/20 | 20/20 | 0/20 |
| Chromium | routed | keepalive fetch | at once | 0/20 | 20/20 | 0/20 |
| Chromium | routed | keepalive fetch | after 500 ms | 20/20 | 20/20 | 0/20 |
| Chromium | routed | image | at once | 0/20 | 20/20 | 0/20 |
| Chromium | routed | image | after 500 ms | 20/20 | 20/20 | 0/20 |
| Chromium | routed | plain fetch | at once | 16/20 | 20/20 | 16/20 |
| Chromium | routed | plain fetch | after 500 ms | 20/20 | 20/20 | 11/20 |
| Firefox | plain | Blob beacon | at once | 20/20 | 19/20 | 0/20 |
| Firefox | plain | Blob beacon | after 500 ms | 20/20 | 20/20 | 0/20 |
| Firefox | plain | keepalive fetch | at once | 20/20 | 20/20 | 0/20 |
| Firefox | plain | keepalive fetch | after 500 ms | 20/20 | 20/20 | 0/20 |
| Firefox | plain | image | at once | 20/20 | 20/20 | 0/20 |
| Firefox | plain | image | after 500 ms | 20/20 | 20/20 | 0/20 |
| Firefox | plain | plain fetch | at once | 20/20 | 20/20 | 0/20 |
| Firefox | plain | plain fetch | after 500 ms | 20/20 | 20/20 | 0/20 |
| Firefox | routed | Blob beacon | at once | 0/20 | 19/20 | 0/20 |
| Firefox | routed | Blob beacon | after 500 ms | 20/20 | 20/20 | 0/20 |
| Firefox | routed | keepalive fetch | at once | 0/20 | 19/20 | 0/20 |
| Firefox | routed | keepalive fetch | after 500 ms | 20/20 | 20/20 | 0/20 |
| Firefox | routed | image | at once | 1/20 | 20/20 | 1/20 |
| Firefox | routed | image | after 500 ms | 20/20 | 20/20 | 0/20 |
| Firefox | routed | plain fetch | at once | 0/20 | 16/20 | 0/20 |
| Firefox | routed | plain fetch | after 500 ms | 20/20 | 20/20 | 0/20 |

Plain, the sink received every send. With the route, closing at once lost every Chromium `Blob` beacon, `keepalive` `fetch` and image, and some plain `fetch` calls; Firefox lost 79 of its 80 tries across the four. With a 500 ms wait the sink received all of them in both browsers. In Chromium the request event fired even for the sends that never arrived, and with the route it had often not arrived yet when `page.evaluate` returned.

**Wait rule for Task 8:** `runFlow` must not close the context straight after the flow's last action. Wait at least 500 ms first, and read the captures after that wait. Only 500 ms was tried, against an idle local sink on one machine, so it is not a proven minimum, and a loaded CI runner was not measured. `page.close()` and navigations were not measured here.

The completeness check cannot catch this: a send that never reached the sink is not in `received`, so there is nothing to compare and the check passes. A blind-spot entry lost this way would read "not exercised".

### Why CDP is not the capture source

In the matrix, CDP's `Network.getRequestPostData` recovered the `Blob` bodies with no route. Two results rule out a CDP session on the page as the source (tables below):

- **Dedicated worker:** the session saw no request from it, `string` or `Blob`, in any pass. The routed request events carried both bodies.
- **Send followed at once by a navigation** (`before-navigation` and `beforeunload`): the session saw the request 10 of 10 times, but the call returned no body in any of them, for string beacons, `Blob` beacons and `keepalive` strings alike. The routed request events carried the body 10 of 10 times.

Sessions attached to other targets, such as the worker itself, were not measured.

### What route-based capture does not see

| Gap                                                                                          | Measured                                                                         | Consequence                                                                                                         |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Send from `pagehide` or `visibilitychange` during a navigation (beacon or `keepalive` fetch) | Chromium: 0 of 10 seen, 10 of 10 received                                        | A real gap: analytics scripts do send at this moment. Must be a README limit. In the demo only the declared blind spot (`via: unload`) sends then |
| Request from a `SharedWorker` (string or `Blob` body)                                        | received, no request event and no handler call, in Chromium and Firefox          | README limit. It is not a catalogue blind spot: no entry uses it                                                    |
| File picked from disk, inside `FormData`                                                     | the multipart arrives without the file's contents (195 of 211 bytes)             | README limit. The same file sent as the bare body is captured. The wrapper did capture this case                    |
| `fetchLater()`                                                                               | not seen when routed (without routing, the timer and navigation cases were seen) | Already a declared blind spot                                                                                       |
| WebSocket frames                                                                             | only through `page.on('websocket')`, which the fixture does not subscribe to     | Already a declared blind spot                                                                                       |
| Server-side forwarding                                                                       | the browser sends nothing to the vendor                                          | Already a declared blind spot                                                                                       |
| Service worker                                                                               | never sent, because the fixture blocks service workers                           | Already a declared blind spot                                                                                       |

`ReadableStream` request bodies cannot be sent at all over HTTP/1.1: `fetch` and `sendBeacon` threw `TypeError`, and `XMLHttpRequest` sent the text `[object ReadableStream]`.

## Declared blind spots, by `via` channel

| `via`           | Sink received                     | Chromium, routed capture                | Expected outcome in the catalogue run                     |
| --------------- | --------------------------------- | --------------------------------------- | --------------------------------------------------------- |
| `serverForward` | yes                               | not seen                                | missed as declared                                        |
| `webSocket`     | yes                               | only via `framesent`                    | missed as declared                                        |
| `serviceWorker` | no when blocked; yes when allowed | when allowed, seen with body            | **not exercised**                                         |
| `webWorker`     | yes                               | **seen with body**, `string` and `Blob` | `blind-web-worker-sin` should be caught although declared |
| `fetchLater`    | yes                               | not seen                                | missed as declared                                        |

### Rule for a blind spot that is captured

The gate never drops a captured request to keep a blind spot blind, and the entry is not edited or reclassified.

A **finding**, in this rule, is a finding on the entry's `expectedHost` that the policy makes a violation. A finding anywhere else does not count: in `blind-server-forward-email` the page's own request to `api.prequal.localhost` carries the email, and that host is allowed to receive it.

The scorer gives every blind spot one of three outcomes. **Reached** means that the vendor sink has a record on the entry's `expectedHost`, not that capture saw a request: for `serverForward`, `webSocket` and `fetchLater` request capture sees nothing, so reading "reached" from captured requests would report them "not exercised".

1. **Not exercised:** nothing reached it. No claim is made either way.
2. **Missed as declared:** it was reached and there is no finding.
3. **Caught although declared:** it was reached and there is a finding. Proof lists it by name. It counts in neither recall nor the controls, and it does not fail the catalogue run.

The planned interfaces do not carry these outcomes yet. Task 10's `score(f: FindingsJson, cat)` gets no sink records, and neither Task 9's `RunInput` nor the findings JSON in seed 7.3 holds any. `CatalogueResult` has `expected: 'finding'|'none'|'miss'`, `actual: 'finding'|'none'` and `result: 'pass'|'fail'`, so "not exercised" reads the same as "missed as declared" (`miss`, `none`). "Caught although declared" can be read from `miss` with `finding`, but the type does not name it or say whether its `result` is `pass`.

For a captured blind spot this rule supersedes "verified missed" wherever it is written:

- seed AC2, "every blind spot verified missed" (also seed 5.4 and the Proof screen text in the seed);
- the design's Proof scoreboard, "known misses verified missed" (section 7.2);
- Task 10's test `blind spots are excluded from the denominator and verified missed`.

Those texts, Task 8's wrapper steps (`src/wrapper.ts`, the wrapper tests and the commit subject), Task 9's `RunInput` and `CatalogueResult`, and Task 10's `score` signature need a docs revision before Tasks 8 to 10.

`assertCaptureComplete(captured, received)` takes no entry, so its caller, which knows the entry, makes the exemption. It removes from `received` only the sink records that request capture cannot hold: the server's forward to the vendor, the WebSocket frame and the `fetchLater` send. It keeps the entry's other records, such as the first-party request in `blind-server-forward-email`, which the browser does send. A `webWorker` request is captured and is checked.

## Catalogue reclassification (plan step 3b)

None. The combinations of transport, body type and request part that the committed entries use were measured as follows, leaving out the `unrealisable` cookie entry and the declared `via` channels:

- bodies: in the matrix, sent and captured when routed;
- headers: the custom header and `Referer` rows;
- path and query on an image pixel: the image row;
- body-less `sendBeacon` (`POST`) and body-less `fetch` (`GET`) with a query string: the query rows. A body-less `fetch` using `POST` was not run.

`catalogue/CHANGELOG.md` is unchanged and `catalogue:validate` passes.

## Playwright upstream

[PR 41888](https://github.com/microsoft/playwright/pull/41888), which proposed async body getters for blob bodies, was **closed without being merged** (2026-08-10). Playwright 1.66.0 has no such getter.

## The matrix

`yes`: identical to what the sink received (multipart boundaries masked). `partial`: something, but not the same bytes. `no`: empty or missing. `not sent`: the browser refused to send.

Columns: `postDataBuffer`, `postData`, the CDP columns and `har` were read in the plain pass. `route` and `eventsWhileRouted` (the events' `postDataBuffer()`) were read in the routed pass. `wrapper` is the wrapper pass. `blobJson` is a `Blob` typed `application/json`; `formdataFile` is a `Blob` part inside `FormData`.

### Chromium

| api | body | sent | postDataBuffer | postData | cdpPostData | cdpEntries | cdpGetRequestPostData | har | route | eventsWhileRouted | wrapper |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| sendBeacon | string | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| sendBeacon | blob | yes | no | no | no | no | yes | no | yes | yes | yes |
| sendBeacon | blobJson | yes | no | no | no | no | yes | no | yes | yes | yes |
| sendBeacon | file | yes | no | no | no | no | yes | no | yes | yes | yes |
| sendBeacon | arraybuffer | yes | yes | yes | yes | yes | yes | no | yes | yes | yes |
| sendBeacon | urlsearchparams | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| sendBeacon | formdata | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| sendBeacon | formdataFile | yes | no | no | no | no | yes | no | yes | yes | yes |
| sendBeacon | stream | TypeError | not sent | not sent | not sent | not sent | not sent | not sent | not sent | not sent | not sent |
| fetch | string | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| fetch | blob | yes | no | no | no | no | yes | no | yes | yes | yes |
| fetch | blobJson | yes | no | no | no | no | yes | no | yes | yes | yes |
| fetch | file | yes | no | no | no | no | yes | no | yes | yes | yes |
| fetch | arraybuffer | yes | yes | yes | yes | yes | yes | no | yes | yes | yes |
| fetch | urlsearchparams | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| fetch | formdata | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| fetch | formdataFile | yes | no | no | no | no | yes | no | yes | yes | yes |
| fetch | stream | TypeError | not sent | not sent | not sent | not sent | not sent | not sent | not sent | not sent | not sent |
| fetchKeepalive | string | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| fetchKeepalive | blob | yes | no | no | no | no | yes | no | yes | yes | yes |
| fetchKeepalive | blobJson | yes | no | no | no | no | yes | no | yes | yes | yes |
| fetchKeepalive | file | yes | no | no | no | no | yes | no | yes | yes | yes |
| fetchKeepalive | arraybuffer | yes | yes | yes | yes | yes | yes | no | yes | yes | yes |
| fetchKeepalive | urlsearchparams | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| fetchKeepalive | formdata | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| fetchKeepalive | formdataFile | yes | no | no | no | no | yes | no | yes | yes | yes |
| fetchKeepalive | stream | TypeError | not sent | not sent | not sent | not sent | not sent | not sent | not sent | not sent | not sent |
| xhr | string | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| xhr | blob | yes | no | no | no | no | yes | no | yes | yes | yes |
| xhr | blobJson | yes | no | no | no | no | yes | no | yes | yes | yes |
| xhr | file | yes | no | no | no | no | yes | no | yes | yes | yes |
| xhr | arraybuffer | yes | yes | yes | yes | yes | yes | no | yes | yes | yes |
| xhr | urlsearchparams | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| xhr | formdata | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| xhr | formdataFile | yes | no | no | no | no | yes | no | yes | yes | yes |
| xhr | stream | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |

`xhr` with `stream` compares against the literal text the browser sent.

### Firefox

Here `postData` is the plan's "Firefox `postData()`" column.

| api | body | sent | postDataBuffer | postData | har | route | eventsWhileRouted | wrapper |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| sendBeacon | string | yes | yes | yes | yes | yes | yes | yes |
| sendBeacon | blob | yes | yes | yes | yes | yes | yes | yes |
| sendBeacon | blobJson | yes | yes | yes | yes | yes | yes | yes |
| sendBeacon | file | yes | yes | yes | yes | yes | yes | yes |
| sendBeacon | arraybuffer | yes | yes | yes | no | yes | yes | yes |
| sendBeacon | urlsearchparams | yes | yes | yes | yes | yes | yes | yes |
| sendBeacon | formdata | yes | yes | yes | yes | yes | yes | yes |
| sendBeacon | formdataFile | yes | yes | yes | yes | yes | yes | yes |
| sendBeacon | stream | TypeError | not sent | not sent | not sent | not sent | not sent | not sent |
| fetch | string | yes | yes | yes | yes | yes | yes | yes |
| fetch | blob | yes | yes | yes | yes | yes | yes | yes |
| fetch | blobJson | yes | yes | yes | yes | yes | yes | yes |
| fetch | file | yes | yes | yes | yes | yes | yes | yes |
| fetch | arraybuffer | yes | yes | yes | no | yes | yes | yes |
| fetch | urlsearchparams | yes | yes | yes | yes | yes | yes | yes |
| fetch | formdata | yes | yes | yes | yes | yes | yes | yes |
| fetch | formdataFile | yes | yes | yes | yes | yes | yes | yes |
| fetch | stream | TypeError | not sent | not sent | not sent | not sent | not sent | not sent |
| fetchKeepalive | string | yes | yes | yes | yes | yes | yes | yes |
| fetchKeepalive | blob | yes | yes | yes | yes | yes | yes | yes |
| fetchKeepalive | blobJson | yes | yes | yes | yes | yes | yes | yes |
| fetchKeepalive | file | yes | yes | yes | yes | yes | yes | yes |
| fetchKeepalive | arraybuffer | yes | yes | yes | no | yes | yes | yes |
| fetchKeepalive | urlsearchparams | yes | yes | yes | yes | yes | yes | yes |
| fetchKeepalive | formdata | yes | yes | yes | yes | yes | yes | yes |
| fetchKeepalive | formdataFile | yes | yes | yes | yes | yes | yes | yes |
| fetchKeepalive | stream | TypeError | not sent | not sent | not sent | not sent | not sent | not sent |
| xhr | string | yes | yes | yes | yes | yes | yes | yes |
| xhr | blob | yes | yes | yes | yes | yes | yes | yes |
| xhr | blobJson | yes | yes | yes | yes | yes | yes | yes |
| xhr | file | yes | yes | yes | yes | yes | yes | yes |
| xhr | arraybuffer | yes | yes | yes | no | yes | yes | yes |
| xhr | urlsearchparams | yes | yes | yes | yes | yes | yes | yes |
| xhr | formdata | yes | yes | yes | yes | yes | yes | yes |
| xhr | formdataFile | yes | yes | yes | yes | yes | yes | yes |
| xhr | stream | yes | yes | yes | yes | yes | yes | yes |

## Other bodies (Chromium)

`captured bytes` is the length of what the pass's own method captured; `postDataBuffer` compares the request event's body with the sink.

Plain:

| label | sink | sink bytes | captured bytes | postDataBuffer |
| --- | --- | --- | --- | --- |
| beacon, Blob, cross-origin iframe | received | 12 | 0 | no |
| fetch, Blob, borrowed from a new about:blank iframe's window | received | 12 | 0 | no |
| form submit (navigation POST) | received | 13 | 13 | yes |
| 60 KiB string body, sendBeacon | received | 61440 | 61440 | yes |
| 60 KiB blob body, sendBeacon | received | 61440 | 0 | no |
| 100 KiB string body, fetch | received | 102400 | 102400 | yes |
| 100 KiB blob body, fetch | received | 102400 | 0 | no |
| 2048 KiB string body, fetch | received | 2097152 | 2097152 | yes |
| 2048 KiB blob body, fetch | received | 2097152 | 0 | no |
| 2048 KiB string body, xhr | received | 2097152 | 2097152 | yes |
| 2048 KiB blob body, xhr | received | 2097152 | 0 | no |
| all 256 byte values, arraybuffer, sendBeacon | received | 256 | 256 | yes |
| all 256 byte values, blob, sendBeacon | received | 256 | 0 | no |
| all 256 byte values, arraybuffer, fetch | received | 256 | 256 | yes |
| all 256 byte values, blob, fetch | received | 256 | 0 | no |
| File picked from disk, bare | received | 16 | 0 | no |
| File picked from disk, formdata | received | 211 | 0 | no |

Routed:

| label | sink | sink bytes | captured bytes | postDataBuffer | route |
| --- | --- | --- | --- | --- | --- |
| beacon, Blob, cross-origin iframe | received | 12 | 12 | yes | yes |
| fetch, Blob, borrowed from a new about:blank iframe's window | received | 12 | 12 | yes | yes |
| form submit (navigation POST) | received | 13 | 13 | yes | yes |
| 60 KiB string body, sendBeacon | received | 61440 | 61440 | yes | yes |
| 60 KiB blob body, sendBeacon | received | 61440 | 61440 | yes | yes |
| 100 KiB string body, fetch | received | 102400 | 102400 | yes | yes |
| 100 KiB blob body, fetch | received | 102400 | 102400 | yes | yes |
| 2048 KiB string body, fetch | received | 2097152 | 2097152 | yes | yes |
| 2048 KiB blob body, fetch | received | 2097152 | 2097152 | yes | yes |
| 2048 KiB string body, xhr | received | 2097152 | 2097152 | yes | yes |
| 2048 KiB blob body, xhr | received | 2097152 | 2097152 | yes | yes |
| all 256 byte values, arraybuffer, sendBeacon | received | 256 | 256 | yes | yes |
| all 256 byte values, blob, sendBeacon | received | 256 | 256 | yes | yes |
| all 256 byte values, arraybuffer, fetch | received | 256 | 256 | yes | yes |
| all 256 byte values, blob, fetch | received | 256 | 256 | yes | yes |
| File picked from disk, bare | received | 16 | 16 | yes | yes |
| File picked from disk, formdata | received | 211 | 195 | partial | partial |
| fetch, Blob, fulfilled by the test's own page.route | not received | 0 | 0 | yes | not called |

Wrapper:

| label | sink | sink bytes | captured bytes | postDataBuffer | wrapper |
| --- | --- | --- | --- | --- | --- |
| beacon, Blob, cross-origin iframe | received | 12 | 12 | no | yes |
| fetch, Blob, borrowed from a new about:blank iframe's window | received | 12 | 12 | no | yes |
| form submit (navigation POST) | received | 13 | 0 | yes | no |
| 60 KiB string body, sendBeacon | received | 61440 | 61440 | yes | yes |
| 60 KiB blob body, sendBeacon | received | 61440 | 61440 | no | yes |
| 100 KiB string body, fetch | received | 102400 | 102400 | no | yes |
| 100 KiB blob body, fetch | received | 102400 | 102400 | no | yes |
| 2048 KiB string body, fetch | received | 2097152 | 2097152 | no | yes |
| 2048 KiB blob body, fetch | received | 2097152 | 2097152 | no | yes |
| 2048 KiB string body, xhr | received | 2097152 | 2097152 | yes | yes |
| 2048 KiB blob body, xhr | received | 2097152 | 2097152 | no | yes |
| all 256 byte values, arraybuffer, sendBeacon | received | 256 | 256 | yes | yes |
| all 256 byte values, blob, sendBeacon | received | 256 | 256 | no | yes |
| all 256 byte values, arraybuffer, fetch | received | 256 | 256 | no | yes |
| all 256 byte values, blob, fetch | received | 256 | 256 | no | yes |
| File picked from disk, bare | received | 16 | 16 | no | yes |
| File picked from disk, formdata | received | 213 | 213 | no | yes |

## Headers, URLs and images (Chromium, routed)

| label | sink | headers() | allHeaders() | canary in the value | request.url() |
| --- | --- | --- | --- | --- | --- |
| custom header, fetch | received | yes | yes | yes |  |
| custom header, fetchKeepalive | received | yes | yes | yes |  |
| custom header, xhr | received | yes | yes | yes |  |
| Referer, referrerPolicy unsafe-url | received | yes | yes | yes |  |
| Referer, referrerPolicy default | received | yes | yes | no |  |
| image GET, path and query | received |  |  |  | yes |

The plain and wrapper passes gave the same table. `headers()` and `allHeaders()` both carried the custom header and `Referer`. A cross-origin `Referer` holds the page path and query only with `referrerPolicy: 'unsafe-url'`; with the default policy it is the origin alone. Cookie headers were not measured: no leak entry uses one.

Body-less sends, comparing the query of the URL in the request event with the query the sink received:

| label | sink | method | sink bytes | request event | query equals the sink |
| --- | --- | --- | --- | --- | --- |
| body-less sendBeacon, query string | received | POST | 0 | yes | yes |
| body-less fetch, query string | received | GET | 0 | yes | yes |

The result was the same in all three passes and in Firefox.

## Sends while the page is going away

**Added in Task 10 (Chromium 160, Playwright 1.66.0, Windows, 3 tries each, `pagehide` during a same-origin navigation):** with the route on, only a send that needs no CORS preflight reached the sink. A string `sendBeacon` and a string `keepalive` `fetch` with no custom header arrived 3 of 3. A JSON `Blob` beacon, a `keepalive` `fetch` with a JSON `Blob`, and one with a custom header arrived 0 of 3. Without the route all of these arrived 3 of 3. No capture saw any of them. So the demo's unload entry, which carries `x-demo-entry-id`, does not leave the browser under the gate and reads "not exercised". No committed probe reproduces this measurement: unlike the rest of this document, it does not come from a run of `spikes/capture/`. The `beacon-blob, pagehide` rows below that read 10/10 received, routed ones included, do not contradict it: their `Blob` is `text/plain` (`spikes/capture/capture.spec.ts`), which needs no preflight.

Chromium, plain:

| label | sink | request event | CDP event | CDP getRequestPostData | postDataBuffer |
| --- | --- | --- | --- | --- | --- |
| beacon-string, before-navigation | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes | 10/10 yes |
| beacon-string, beforeunload | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes | 10/10 yes |
| beacon-string, pagehide | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |
| beacon-string, visibilitychange | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |
| beacon-blob, before-navigation | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes | 0/10 yes |
| beacon-blob, beforeunload | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes | 0/10 yes |
| beacon-blob, pagehide | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |
| beacon-blob, visibilitychange | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |
| keepalive-string, before-navigation | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes | 10/10 yes |
| keepalive-string, beforeunload | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes | 10/10 yes |
| keepalive-string, pagehide | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |
| keepalive-string, visibilitychange | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |

Chromium, routed:

| label | sink | request event | CDP event | CDP getRequestPostData | postDataBuffer | route |
| --- | --- | --- | --- | --- | --- | --- |
| beacon-string, before-navigation | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes | 10/10 yes | 10/10 yes |
| beacon-string, beforeunload | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes | 10/10 yes | 10/10 yes |
| beacon-string, pagehide | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |
| beacon-string, visibilitychange | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |
| beacon-blob, before-navigation | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes | 10/10 yes | 10/10 yes |
| beacon-blob, beforeunload | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes | 10/10 yes | 10/10 yes |
| beacon-blob, pagehide | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |
| beacon-blob, visibilitychange | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |
| keepalive-string, before-navigation | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes | 10/10 yes | 10/10 yes |
| keepalive-string, beforeunload | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes | 10/10 yes | 10/10 yes |
| keepalive-string, pagehide | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |
| keepalive-string, visibilitychange | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |

Chromium, wrapper:

| label | sink | request event | CDP event | CDP getRequestPostData | postDataBuffer | wrapper |
| --- | --- | --- | --- | --- | --- | --- |
| beacon-string, before-navigation | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes | 10/10 yes | 10/10 yes |
| beacon-string, beforeunload | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes | 10/10 yes | 10/10 yes |
| beacon-string, pagehide | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |
| beacon-string, visibilitychange | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |
| beacon-blob, before-navigation | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes | 0/10 yes | 10/10 yes |
| beacon-blob, beforeunload | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes | 0/10 yes | 10/10 yes |
| beacon-blob, pagehide | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |
| beacon-blob, visibilitychange | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |
| keepalive-string, before-navigation | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes | 0/10 yes | 10/10 yes |
| keepalive-string, beforeunload | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes | 0/10 yes | 10/10 yes |
| keepalive-string, pagehide | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |
| keepalive-string, visibilitychange | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |

In Firefox, every plain and routed row was received 10 of 10 and seen 10 of 10. With the wrapper:

| label | sink | request event | postDataBuffer | wrapper |
| --- | --- | --- | --- | --- |
| beacon-string, before-navigation | 10/10 received | 10/10 yes | 10/10 yes | 10/10 yes |
| beacon-string, beforeunload | 10/10 received | 10/10 yes | 10/10 yes | 10/10 yes |
| beacon-string, pagehide | 10/10 received | 10/10 yes | 10/10 yes | 10/10 yes |
| beacon-string, visibilitychange | 10/10 received | 10/10 yes | 10/10 yes | 10/10 yes |
| beacon-blob, before-navigation | 10/10 received | 10/10 yes | 10/10 yes | 10/10 yes |
| beacon-blob, beforeunload | 10/10 received | 10/10 yes | 10/10 yes | 10/10 yes |
| beacon-blob, pagehide | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes |
| beacon-blob, visibilitychange | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes |
| keepalive-string, before-navigation | 0/10 received | 0/10 yes | 0/10 yes | 0/10 yes |
| keepalive-string, beforeunload | 0/10 received | 0/10 yes | 0/10 yes | 0/10 yes |
| keepalive-string, pagehide | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes |
| keepalive-string, visibilitychange | 10/10 received | 10/10 yes | 10/10 yes | 0/10 yes |

## `via` channels and shared workers (Chromium, service workers blocked)

`CDP getRequestPostData` (a CDP session on the page) was collected for the dedicated-worker rows only, so its other cells are blank.

Plain:

| channel | outcome | sink | postDataBuffer | websocket framesent | CDP getRequestPostData |
| --- | --- | --- | --- | --- | --- |
| serverForward | sent | received | not seen | not seen |  |
| webSocket | sent | received | not seen | yes |  |
| webWorker-string | sent | received | yes | not seen | not seen |
| webWorker-blob | sent | received | no | not seen | not seen |
| sharedWorker-string | sent | received | not seen | not seen |  |
| sharedWorker-blob | sent | received | not seen | not seen |  |
| serviceWorker | worker never ready | not received | - | - |  |
| fetchLater-timer | queued | received | yes | not seen |  |
| fetchLater-navigation | queued | received | yes | not seen |  |
| fetchLater-close | queued | received | not seen | not seen |  |

Routed:

| channel | outcome | sink | postDataBuffer | route | websocket framesent | CDP getRequestPostData |
| --- | --- | --- | --- | --- | --- | --- |
| serverForward | sent | received | not seen | not seen | not seen |  |
| webSocket | sent | received | not seen | not seen | yes |  |
| webWorker-string | sent | received | yes | yes | not seen | not seen |
| webWorker-blob | sent | received | yes | yes | not seen | not seen |
| sharedWorker-string | sent | received | not seen | not seen | not seen |  |
| sharedWorker-blob | sent | received | not seen | not seen | not seen |  |
| serviceWorker | worker never ready | not received | - | - | - |  |
| fetchLater-timer | queued | received | not seen | not seen | not seen |  |
| fetchLater-navigation | queued | received | not seen | not seen | not seen |  |
| fetchLater-close | queued | received | not seen | not seen | not seen |  |

Wrapper:

| channel | outcome | sink | postDataBuffer | wrapper | websocket framesent | CDP getRequestPostData |
| --- | --- | --- | --- | --- | --- | --- |
| serverForward | sent | received | not seen | not seen | not seen |  |
| webSocket | sent | received | not seen | not seen | yes |  |
| webWorker-string | sent | received | yes | not seen | not seen | not seen |
| webWorker-blob | sent | received | no | not seen | not seen | not seen |
| sharedWorker-string | sent | received | not seen | not seen | not seen |  |
| sharedWorker-blob | sent | received | not seen | not seen | not seen |  |
| serviceWorker | worker never ready | not received | - | - | - |  |
| fetchLater-timer | queued | received | yes | not seen | not seen |  |
| fetchLater-navigation | queued | received | yes | not seen | not seen |  |
| fetchLater-close | queued | received | not seen | not seen | not seen |  |

With service workers allowed, the `serviceWorker` row was received in both browsers. In Chromium its body was seen by the request events in all three passes, and by the route handler when routed. In Firefox no pass saw it.
