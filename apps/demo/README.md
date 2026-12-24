# Demo app: Prequal Lending (fictional) and five fake vendors

One Node process serves a made-up lender's pre-qualification form and six fake hosts on
`*.localhost`. Nothing here is real: the lender, the vendors and every value are fictional.

```powershell
npm run start -w @canary-leak-gate/demo   # http://app.prequal.localhost:4310/ (DEMO_PORT to change)
```

- `GET /?entry=<id>[,<id>...]` on `app.prequal.localhost` is the form with those catalogue entries
  active. Submitting it asks `POST /__plan` for each entry's request and sends it from the page,
  the way its entry says (transport, body type, and `via` channel). With no entry the form posts
  to the fake lender's own API.
- Each vendor host records every request it receives. `GET /__received` (loopback only, no CORS)
  returns that host's records; `?all=1` returns every host's. `POST /__reset` with the header
  `x-demo-control: 1` clears them. Page loads of the lender host are not recorded.
- A request that carries the header `x-demo-entry-id` has its value stored as `entryId` on its
  record (`ENTRY_ID_HEADER` in `src/sink.ts`). Only an unload send is meant to carry it (the
  fixture's completeness check exempts that one record by id); no other request sets it.
- The server binds `127.0.0.1` and `::1` on one port (Chromium used `::1`, Firefox `127.0.0.1`).
  Node does not resolve `*.localhost` here: connect to loopback and set the `Host` header.

## How an entry becomes a request (`src/interpret.ts`)

`interpret(entry, canaries)` applies the entry's `transform` list as data; no code is written per
entry. Decisions the catalogue left open:

- A query or path value gets `encodeURIComponent` on placement, on top of any `url_encode` step
  (so a double `url_encode` reaches the wire with three layers). A path value is encoded per `/`
  segment and placed under the vendor's base path. A header value goes as given.
- `json`: `extra` is merged beside the leaf (siblings of the placed value). A path never makes
  an array.
- `form_field` output is a whole `key=value` pair, encoded so `URLSearchParams` writes it back
  unchanged. A `string` body ending in it gets the form content type.
- `formdata`: `partKey` is the field name and `formField` carries it; the value is the body.
- `decoy` shifts digits by 5 and letters by 13 (an email keeps its domain); `random` is seeded from
  the entry id, so reruns are identical.
- A `referer` header cannot be set by a script: the page moves its own address to the path and
  query of the value (`history.pushState`) and sends with `referrerPolicy: 'unsafe-url'`. The wire
  value keeps the demo port, which the entry's URL does not have.
- `via` entries are played by their channel: `webWorker` (dedicated worker), `serviceWorker`
  (blocked by the fixture, so reported `blocked`), `webSocket`, `fetchLater`, and `serverForward`
  (the browser posts to the first party, which relays to the vendor host over loopback).
- A `cookie` entry throws `InterpretError`: no page script can set a cookie for another host.

The page sends from `pagehide` only for an entry with `via: unload`, and never uses a
`SharedWorker`: neither is captured (`docs/spikes/capture-matrix.md`). That send is a `fetch` with
`keepalive` carrying `x-demo-entry-id`, not the entry's `sendBeacon`, because a beacon cannot set
a header; the page reports it as `queued`, and it goes out when the page is left. Under `runFlow` or
the gate it needs a preflight and never leaves the browser (`packages/fixture/README.md`).

When a flow ends: the page sets `body[data-state=done]` once every send has finished for fetch, XHR and
image, and once queued for a beacon or `fetchLater`. Wait before reading the sink (500 ms in the
capture matrix). A header name no script can set (`Cookie`, `Host`, `Origin`, `Sec-*` and the rest
of the Fetch spec's list) throws `InterpretError`, like a cookie entry. `GET /__received` also
returns `x-demo-dropped`, the count of requests the sink could not keep; a completeness check must
fail when it is not 0.
