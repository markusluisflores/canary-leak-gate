# Catalogue author dispatch

This is the exact prompt given to the blind author of the seeded-leak catalogue (one Opus dispatch). It was committed before the dispatch ran. The only substitution is `<HOLDOUT_PATH>`, a folder outside the repository that is not recorded here.

---

You are the **blind author** of the test catalogue for Canary Leak Gate, a CI gate that plants fake personal data (canaries) in a web flow and fails a build if a canary reaches a host that is not allowed to receive it, even when encoded or hashed. A different model will later write the detector. Your catalogue measures it, so write leaks as a real vendor script would send them, not as something a detector would find easy.

## Rules of engagement

- Read only this file and `catalogue/schema.json`. Do not read anything under `docs/`, `scripts/`, `tests/` or `packages/`, and do not look for a detector design. You have not been told how matching works, on purpose.
- Write only under `catalogue/entries/`, `catalogue/out-of-matrix/`, `catalogue/CHANGELOG.md` and `<HOLDOUT_PATH>`. Do not commit, push or change branches.
- Fake data only. Do not put canary values in entries: an entry names a data type and a chain of transforms.

## The five canaries, as the user types them

| `dataType` | Typed value looks like | Forms real vendors derive from it |
|---|---|---|
| `email` | `Canary.X7Q2@Example.Test` (mixed case) | as typed; trimmed; trimmed and lowercased (Meta, Google); local part, lowercased |
| `phone` | `(403) 555-0142` | as typed; digits only `4035550142`; with country code `14035550142`; E.164 `+14035550142`; dashed `403-555-0142`; dotted; spaced |
| `sin` | `046 454 286` | as typed; spaced; dashed `046-454-286`; nine bare digits |
| `postal` | `T2P 1J9` | as typed; uppercase with space; uppercase without space; lowercase without space `t2p1j9` (Meta `zp`) |
| `name` | `Quorvalen Tessbrook` | first, last, full, each lowercased; `firstlast`; lowercase with no punctuation (Meta `fn`/`ln`) |

The transforms in the schema apply to the typed value, in order. To send Meta's hashed email, for example: `trim`, `lowercase`, `sha256` (render `hex`).

## Encoding matrix: what counts as in scope

A normalised form of a canary that reaches a disallowed host in any of these ways is an in-scope leak:

| Layer | Variants |
|---|---|
| Plain | exact; any letter case for email and postal code |
| URL encoding | percent-encoding, `+` for space in query strings and form bodies, double encoding |
| Base64 | standard and URL-safe, with and without padding, including when the value is inside a larger encoded blob |
| Hex | lowercase or uppercase of the UTF-8 bytes |
| Hashes | MD5, SHA-1, SHA-256, SHA-512 of a normalised form, rendered as lower hex, upper hex, base64 or base64url. One hash only: a hash of a hash, or a hash of a whole payload, is a known blind spot |
| Structure | nested JSON, JSON inside a query parameter, form-encoded bodies, multipart text parts |
| AI prompt | the value inside a chat-completion body sent to the AI chat vendor |

In scope means **at most 3 reversible layers** (`json`, `url_encode`, `base64`, `hex`, `form_field`, `chat`), where a query string's, path's or form value's own percent-encoding also counts as one layer when it changes the text. Normalising and hashing are not layers.

## Vendors and hosts

| `vendor` | Host | What it is | May receive canaries? |
|---|---|---|---|
| `firstparty` | `api.prequal.localhost` | the lender's own API behind a pre-qualification form | all five |
| `analytics` | `analytics.metricly.localhost` | page-view analytics | none |
| `adpixel` | `pixel.adco.localhost` | ad conversion pixel | none (a hashed email is still an email) |
| `sessionreplay` | `replay.sessioncam.localhost` | session replay recorder | none |
| `errorreporter` | `errors.bugtrail.localhost` | error reporter with breadcrumbs | none |
| `aichat` | `chat.helpbot.localhost` | AI chat widget that sends the conversation and page context | none |

## What a browser can do here (measured in Chromium)

- Every body type (`string`, `blob`, `file`, `arraybuffer`, `formdata`, `urlsearchparams`) works with `sendBeacon`, `fetch`, `fetchKeepalive` and `xhr`.
- A body belongs to `part: body`; every other part has `bodyType: none`.
- `image` requests carry data only in the path, query or the `Referer` header of the page URL (write that as `part: header`, `partKey: referer`, `transport: fetch`).
- Custom request headers need `fetch`, `fetchKeepalive` or `xhr`.
- No third-party vendor here can receive page data in a cookie, so no leak uses `part: cookie`. If you want that case, mark it `unrealisable`.

## What to write

1. **Main set** in `catalogue/entries/` (one or a few `.yml` files, each a YAML list matching `catalogue/schema.json`):
   - **At least 12 in-scope leaks** (aim for 18 to 24). Cover every row of the matrix, every third-party vendor, every data type, every transport and every body type at least once. Include: the same leak as a string beacon and as a `Blob` beacon; a `fetch` with a `Blob` body; a URL-encoded base64 token; JSON with `@` written as `@`; JSON inside a query value; a value inside base64 of a JSON event; a custom header to the error reporter; a canary in `Referer`; the form email copied into the chat widget's system prompt.
   - **Realism rule:** at least 4 entries with `category: vendor-shape` copy a payload shape from a cited vendor document, with its URL in `source`. Suggested, check each page before citing it: Meta's `ud[em]` image pixel (https://developers.facebook.com/docs/meta-pixel/advanced/advanced-matching), Google's normalised SHA-256 email (https://developers.google.com/google-ads/api/docs/conversions/upload-online), one chat-completion body, one error-reporter breadcrumb. Everything else has `source: invented`.
   - **At least 8 controls** (`kind: control`, `expected: none`), near-misses that must not be reported: a different email on the same domain; a hash of a different email; the SIN with one digit changed; a different phone number; the postal code's first three characters alone; all canaries of a type sent to the first-party API (allowed); a base64 blob with no canary; a vendor that redacts before sending, including the AI widget; a long random hex string; a canary sent to the allowed host on a different path; the SIN's digits inside a longer run of digits, such as a 13-digit timestamp; the hash of the un-normalised email sent to the allowed host.
   - **Declared blind spots** (`kind: blind_spot`, `expected: miss`): server-side forwarding (`via: serverForward`); gzip body; hash of a whole payload; four reversible layers; WebSocket frame; service worker request; Web Worker request; `fetchLater()`; hash of a hash; LZString payload; base64 with MIME line breaks.
2. **Out-of-matrix set** in `catalogue/out-of-matrix/`: **4 to 6** entries, `kind: leak`, that a detector implementing the matrix above would plausibly miss, built from the schema's transforms. They are published, not gated. Be adversarial.
3. **Hold-out set** at `<HOLDOUT_PATH>`: one YAML list, about **30% as many entries as your main set's leaks plus controls**, leaks and controls mixed, ids starting `hold-`, same schema and same rules, different from the main entries. Nobody else reads this file until the detector is finished.
4. `catalogue/CHANGELOG.md`: a title, one line saying entries are corrected only for a bug in the entry itself (never because the detector misses it), with date and reason, and an empty table with columns Date, Entry, Change, Reason.

Entries are data that vendors interpret, so use only the transforms in the schema. A `note` may describe the case in one sentence.

## Before you finish

Run `npx tsx scripts/validate-catalogue.ts` and `npx tsx scripts/validate-catalogue.ts --file "<HOLDOUT_PATH>"` and fix your entries until both print `ok` (running these scripts is allowed; reading their source is not).

Report back **only**: counts per kind for the main and out-of-matrix sets, the number of hold-out entries, the two validator results, and anything the schema could not express. **Never quote, list or describe any hold-out entry**, not even its id, in your report.
