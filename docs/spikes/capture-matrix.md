# Capture matrix: what Playwright can see of an outgoing body

Spike for Task 2, run on 2026-12-13. Every cell below comes from a run of `spikes/capture/`, compared with the bytes a local sink server actually received. Nothing is filled from documentation.

```powershell
npx playwright test --config spikes/capture/playwright.config.ts
```

The run writes one report per browser to `test-results/capture-<project>.md`; the tables here are copied from those reports.

| Item                                                | Value                                                             |
| --------------------------------------------------- | ----------------------------------------------------------------- |
| Playwright                                          | 1.66.0                                                            |
| Chromium (headless shell, what the gate and CI run) | 160.0.8195.19                                                     |
| Chromium (full build, new headless)                 | 160.0.8195.19, same results in every table (CDP columns not run)  |
| Firefox (cross-check column only)                   | 162.0                                                             |
| Machine                                             | Windows 11, Node 26.13.1. Not run on Linux CI, and not run headed |
| Transport                                           | plain HTTP/1.1 between `*.localhost` hosts, cross-origin          |

## Conclusions

1. **Plain request events lose bodies in Chromium.** Without routing, `request.postDataBuffer()` is empty for `Blob` and `File` bodies (also inside `FormData`) on every API, and was also empty for several large or binary bodies (see "Other bodies").
2. **With any route active, Chromium keeps them.** `route.request().postDataBuffer()` and the events' `postDataBuffer()` matched the sink byte for byte in every matrix cell that was sent, and for bodies up to 2 MiB and all 256 byte values. The bytes the sink received did not change.
3. **The init-script wrapper is not needed.** It matched in every matrix cell too, but it misses form submits and workers, needs a flush before the page closes, and lost `Blob` beacons sent from `pagehide` in Firefox.
4. **Nothing sees a send made from `pagehide` or `visibilitychange` while Chromium navigates away.** The sink received 10 of 10; request events, CDP, `route` and the wrapper saw 0 of 10. This was measured with a navigation to another page on the same origin; `page.close()` and cross-origin navigations were not measured.
5. **`*.localhost` resolves in Chromium and Firefox under Playwright** with no launch flags. Chromium connected over both `::1` and `127.0.0.1`, so a server must listen on both. **Node does not resolve it** on this machine (`dns.lookup` gives `ENOTFOUND`).

## Task 8 decision: route-based capture, no wrapper

This takes the fallback the plan allows for in place of the wrapper (design decision 11 leaves the choice to this matrix).

```mermaid
flowchart LR
  PAGE[page, frame or dedicated worker] --> NET[Chromium network stack]
  NET -->|interception on| EV["context.on('request'): URL, headers, postDataBuffer()"]
  EV --> CORE[detector]
  NET --> SINK[vendor sink]
  SINK -. completeness cross-check .-> CORE
```

- Register a pass-through `context.route('**/*', (route) => route.fallback())` before the test's own code. Its only job is to turn interception on.
- Read URL, headers and body from `context.on('request')`, not from the route handler. A test's own `page.route` takes priority over the fixture's route: in the run, a request the test fulfilled never reached the handler, and the event still carried the body.
- Never use `route.fetch()` in the fixture: it sends from Node, which does not resolve `*.localhost`. (Inferred from the DNS result; `route.fetch` itself was not run.)
- Keep `serviceWorkers: 'block'`.
- Keep the vendor-sink completeness check. It is what turns the gaps below into a loud failure in the demo.
- Keep capture behind one interface, so another source can replace it.

The wrapper in `spikes/capture/wrapper.ts` stays as spike code.

### What route-based capture does not see

| Gap                                                                                          | Measured                                                                         | Consequence                                                                                                         |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Send from `pagehide` or `visibilitychange` during a navigation (beacon or `keepalive` fetch) | 0 of 10 seen, 10 of 10 received                                                  | A real gap: analytics scripts do send at this moment. Must be a README limit. The demo's vendors must not send then |
| File picked from disk, inside `FormData`                                                     | the multipart arrives without the file's contents (194 of 210 bytes)             | README limit. The same file sent as the bare body is captured. The wrapper did capture this case                    |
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

The gate never drops a captured request to keep a blind spot blind, and the entry is not edited or reclassified. The scorer gives every blind spot one of three outcomes:

1. **Not exercised:** the sink received nothing. No claim is made either way.
2. **Missed as declared:** the sink received it and there is no finding.
3. **Caught although declared:** the sink received it and there is a finding. Proof lists it by name. It counts in neither recall nor the controls, and it does not fail the catalogue run.

`assertCaptureComplete` should exempt only the `serverForward`, `webSocket` and `fetchLater` entries; a `webWorker` request is captured and can be checked.

## Catalogue reclassification (plan step 3b)

None. Every combination of transport, body type and request part that a committed entry uses is a measured cell that was sent and, apart from the declared `via` channels, captured. `catalogue/CHANGELOG.md` is unchanged and `catalogue:validate` passes.

## Playwright upstream

[PR 41888](https://github.com/microsoft/playwright/pull/41888), which proposed async body getters for blob bodies, was **closed without being merged** (2026-08-10). Playwright 1.66.0 has no such getter.

## The matrix

`yes`: identical to what the sink received (multipart boundaries masked). `partial`: something, but not the same bytes. `no`: empty or missing. `not sent`: the browser refused to send.

Columns: `postDataBuffer`, `postData`, the CDP columns and `har` were read with **no route active**. `route` and `eventsWhileRouted` (the events' `postDataBuffer()`) were read in a second pass with a route active. `wrapper` is a third pass with the init script and no route. `blobJson` is a `Blob` typed `application/json`; `formdataFile` is a `Blob` part inside `FormData`.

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

Without routing:

| label | sink | sink bytes | route or wrapper bytes | postDataBuffer | wrapper |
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
| File picked from disk, formdata | received | 211 | 211 | no | yes |

With routing:

| label | sink | sink bytes | route or wrapper bytes | postDataBuffer | route |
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
| File picked from disk, formdata | received | 210 | 194 | partial | partial |
| fetch, Blob, fulfilled by the test's own page.route | not received | 0 | 0 | yes | not called |

## Headers, URLs and images (Chromium, routed)

| label | sink | headers() | allHeaders() | canary in the value | request.url() |
| --- | --- | --- | --- | --- | --- |
| custom header, fetch | received | yes | yes | yes |  |
| custom header, fetchKeepalive | received | yes | yes | yes |  |
| custom header, xhr | received | yes | yes | yes |  |
| Referer, referrerPolicy unsafe-url | received | yes | yes | yes |  |
| Referer, referrerPolicy default | received | yes | yes | no |  |
| image GET, path and query | received |  |  |  | yes |

`headers()` and `allHeaders()` both carried the custom header and `Referer`. A cross-origin `Referer` holds the page path and query only with `referrerPolicy: 'unsafe-url'`; with the default policy it is the origin alone. Cookie headers were not measured: no leak entry uses one.

## Sends while the page is going away (Chromium, routed)

| label | sink | request event | CDP event | postDataBuffer | route |
| --- | --- | --- | --- | --- | --- |
| beacon-string, before-navigation | 10/10 received | 10/10 yes | 10/10 yes | 10/10 yes | 10/10 yes |
| beacon-string, beforeunload | 10/10 received | 10/10 yes | 10/10 yes | 10/10 yes | 10/10 yes |
| beacon-string, pagehide | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |
| beacon-string, visibilitychange | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |
| beacon-blob, before-navigation | 10/10 received | 10/10 yes | 10/10 yes | 10/10 yes | 10/10 yes |
| beacon-blob, beforeunload | 10/10 received | 10/10 yes | 10/10 yes | 10/10 yes | 10/10 yes |
| beacon-blob, pagehide | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |
| beacon-blob, visibilitychange | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |
| keepalive-string, before-navigation | 10/10 received | 10/10 yes | 10/10 yes | 10/10 yes | 10/10 yes |
| keepalive-string, beforeunload | 10/10 received | 10/10 yes | 10/10 yes | 10/10 yes | 10/10 yes |
| keepalive-string, pagehide | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |
| keepalive-string, visibilitychange | 10/10 received | 0/10 yes | 0/10 yes | 0/10 yes | 0/10 yes |

The same sends without routing gave the same zeros for `pagehide` and `visibilitychange`.

## `via` channels (service workers blocked, routed, Chromium)

| channel | outcome | sink | postDataBuffer | route | websocket framesent | wrapper |
| --- | --- | --- | --- | --- | --- | --- |
| serverForward | sent | received | not seen | not seen | not seen | not seen |
| webSocket | sent | received | not seen | not seen | yes | not seen |
| webWorker-string | sent | received | yes | yes | not seen | not seen |
| webWorker-blob | sent | received | yes | yes | not seen | not seen |
| serviceWorker | worker never ready | not received | - | - | - | - |
| fetchLater-timer | queued | received | not seen | not seen | not seen | not seen |
| fetchLater-navigation | queued | received | not seen | not seen | not seen | not seen |
| fetchLater-close | queued | received | not seen | not seen | not seen | not seen |

With service workers allowed, the `serviceWorker` row was received and its body was seen by events and `route`.
