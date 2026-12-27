# Limits

What Canary Leak Gate does not see, and what a green run does not mean. A green run says only
this: no planted value, in the forms searched for, was found in a captured request to a host the
policy does not allow, in the flows that were run.

## In short

This list is also shown on the Proof screen.

- It tests only what the browser sends, and only in the flows a test runs. Server-side forwarding, including server-side tagging, is out of reach.
- It looks for the values it planted, not for any personal data, so a green run is not a clean bill of health.
- It does not check what a page writes to localStorage, IndexedDB or cookies. Only requests are inspected.
- It runs against the bundled demo app. It is not a published package, and using it on another app means changing the fixture.
- It does not see sends made from pagehide or visibilitychange during a navigation, requests from a SharedWorker, a disk-picked file inside FormData, fetchLater or WebSocket frames, headers and cookies. A WebSocket's connection URL is scanned, except a SharedWorker's, or one opened while the page is leaving. It blocks service workers.
- It does not decompress bodies, undo more than three reversible layers, or match a hash of a hash or of a whole payload. It does not scan the host name, URL user info, fragment or header names.
- A captured request body over 1 MiB fails the run with exit code 3, even when nothing leaked.
- With capture on, Chromium can send a request that a real browser would have blocked after a failed CORS preflight.
- Findings and results are from Chromium only. It is not legal advice or a compliance certificate.

## Capture: what never reaches the detector

The browser-side measurements are in the [capture matrix](spikes/capture-matrix.md) (Playwright
1.66.0, Chromium 160, Windows; Linux, headed and loaded-runner behaviour were not measured there).

| Gap | What was measured or decided |
| --- | --- |
| Sends from `pagehide` or `visibilitychange` during a same-origin navigation | The sink received 10 of 10 and capture saw 0 of 10. A declared blind spot. `page.close()` and cross-origin navigations were not measured. |
| The same kind of send, when it needs a CORS preflight and capture is on | It did not leave the browser in 3 tries of each kind (no committed probe reproduces this). The demo's unload entry therefore reads "not exercised", which is not the same as "missed". |
| Requests from a `SharedWorker` | Received by the sink, with no request event and no route call. |
| A file picked from disk, inside `FormData` | The multipart body is captured without the file's contents. The same file sent as the whole body is captured. |
| `fetchLater()` | Not seen with capture on. A declared blind spot; in the published catalogue run nothing reached the vendor. |
| WebSockets | The connection URL, path and query included, is scanned and judged by host. Frames, headers and cookies are not scanned; frames are a declared blind spot. A URL is recorded when Playwright reports the socket, at its handshake or its failure, so a socket that has neither sent its handshake nor failed when capture is read is not reported. A `SharedWorker`'s socket is not seen, and neither was one opened in `pagehide` during a same-origin navigation. A WebSocket to a host that is not loopback fails the run but is not aborted. |
| Server-side forwarding | The browser sends nothing to the vendor. A declared blind spot. In 2023 the Office of the Privacy Commissioner of Canada found that Home Depot had sent Meta the hashed email addresses and purchase details of in-store customers who asked for an e-receipt ([PIPEDA-2023-001](https://www.priv.gc.ca/en/opc-actions-and-decisions/investigations/investigations-into-businesses/2023/pipeda-2023-001/)). Nothing a browser-side gate watches would have shown that. |
| Service workers | Blocked by the fixture, so their traffic is not tested. |
| Cookie headers | Not measured, and no catalogue leak uses one. |

A dedicated Web Worker **is** seen. Its blind-spot entry is reported as "caught although
declared", not as a miss.

### What the completeness check cannot do

- It compares what the demo's fake vendors and API received with what was captured. A real vendor
  gives no such record.
- A send that never reached the vendor cannot be compared.
- WebSocket connection URLs are not compared: the fake vendors record only frames.
- The server forward, the WebSocket frame and the `fetchLater` send are exempted by entry, host,
  method and path, so a stray send with the same four would not be noticed if it took the declared
  one's place. The unload send is exempted too, and is also matched by an id it carries in a
  header. See the [fixture README](../packages/fixture/README.md).

### Side effect: capture changes CORS behaviour

Capture turns on request interception. In Chromium a cross-origin request whose preflight the
server refused was then sent anyway in the measurement, and the page saw success. A flow can pass under the gate and
fail in production, and the gate can report a send that production would not make.

## Detection: what is captured and still missed

- **Compression and unknown encodings.** Gzip and deflate bodies, LZString, base32, base58 and
  custom encodings are not decoded. Base64 wrapped into lines (MIME) is not rejoined, so a value
  across a line break is missed.
- **Depth and hashing.** At most three reversible layers (URL or form, base64 or base64url, hex,
  JSON) and one hash (MD5, SHA-1, SHA-256, SHA-512). No hash of a hash, no hash of a whole payload,
  no salted or keyed hash.
- **Forms.** The forms searched for are listed on the Proof screen. Email addresses and postal
  codes are also matched in any other case wherever they can be read as text, plain or after
  decoding. A hash is matched only if it was taken over a listed form, and names only in the listed
  cases. A form under 6 characters is not searched at all. Canary names are ASCII, so no Unicode normalisation forms
  are listed.
- **Parts of a request.** Path, query, header values, cookies and body are scanned. The host name,
  URL user info, fragment and header names are not, so a hash of an email address used as a
  subdomain label is missed.
- **Base64.** Letters or digits glued to the front of a base64 token can hide what is in it. In a
  path, standard base64 left unencoded is cut at a `/`, so a value the `/` falls inside is missed.
- **JSON escapes** are resolved only when the whole string parses as JSON. An escape in prose, or
  in a truncated JSON body, stays as written, and a value it splits is missed.
- **Plus signs.** A URL-encoded string sent as `text/plain` keeps `+` as a plus, except after a
  `?`, where an unencoded literal `+` is read as a space.
- **Chance matches.** Hex forms have no boundary rule, so the hex of a longer digit run that
  contains a planted SIN is reported. Short plain values can match by chance in real traffic.

## Running it

- **Body cap.** A captured request body over 1 MiB fails the run with exit code 3, because a value
  past the cap would otherwise pass. A legitimate flow with a larger captured body fails too.
- **Exit codes.** 0 clean, 1 violations, 2 policy or input invalid, 3 capture incomplete or internal
  error. When several apply, 2 wins over 3, and 3 over 1.
- **Hosts that are not loopback.** This covers only what capture sees, and is not a guarantee that
  nothing leaves the machine.
  - A request the page makes to such a host is aborted before it is sent, and fails the run.
  - A redirect there from a loopback host, or a request a test's own `page.route` lets through, is
    **not** aborted. It reaches the host, and fails the run.
  - A WebSocket there is not aborted. It fails the run, unless it has neither sent its handshake nor failed when
    capture is read.
  - Sends capture does not see (above), such as from a `SharedWorker`, are neither stopped nor
    reported.
- **Browser.** Chromium only. Firefox appears in the capture matrix but no gate run uses it.
- **Unload entry.** The demo plays it with a `fetch` with `keepalive`, not the catalogue's
  `sendBeacon`, because only a header can identify its record.

## The paste box

It refuses text over 1 MiB or with more than 500 header lines, rejects a backslash in a URL before
the query, and shows the first 10 findings. It looks only for the planted values of the run shown.

## Evidence limits

The catalogue was written blind, by this project, on fake vendors. All of its entries but one were
written before the detector. The exception, `blind-unload-beacon-email`, was added on 2026-12-18,
after the detector and capture code existed, by an author who did not read them. The catalogue
shows what was measured, not what any real vendor does. The sealed hold-out has 13 entries, at most
two leaks per category, and none for plain, structure or vendor-shape.
