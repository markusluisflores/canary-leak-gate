# Canary Run: Requirements Seed

> **Status:** seed written 2026-12-11 from Round 3 item R3.2 of `portfolio-project-ideas.md` (workspace root; `../../portfolio-project-ideas.md` from this file), the Opus prior-art consult, the Opus presentation consult, and a web research pass the same day. **Not an approved design.** It records what is decided and what is open so the next session starts from files, not chat history.
> **(reviewer) Reviewed 2026-12-11** by a fresh Opus 5.5 subagent; see section 15. Main changes: the beacon capture gap is really a **Blob-body** gap that also hits `fetch` and HAR export; Leaky Forms' research detector already does chained decoding, so the edge claim is narrowed again (section 10); the schedule is re-estimated at 12.5 to 21 days as scoped (11 to 18 after cutting Bring-your-own-HAR) against 11 available, so the cut list now starts on day 1 (section 9); the headline becomes recall by category with a sealed hold-out set (section 5); one freeze date, **Sunday 2026-12-27**.
> **(market-research) Market scan added 2026-12-11** (section 10a): 54 tool entries in seven categories, a comparison matrix, and prices. Verdict: mostly a re-implementation in different packaging. The parts with no counterpart found are vendor-normalised canary variants inside a PR gate, the Blob-body capture-completeness check, and the pre-registered catalogue. Six recommendations, none moving the schedule.
> **Revised 2026-12-18** (docs branch `docs/revise-before-task8`): five decisions Markus approved that day are recorded where this seed states the same thing; the design doc (decisions 11 and 14 to 17) governs and wins. Marked **(decided 2026-12-18)** below: 4.5 and D13 (route capture, no wrapper), 3 (non-goals), 4.1 (1 MiB cap fails the run), 4.7 (message index and role), 4.8 (exit 3), 5.4, 5.5 and screen 3 (blind-spot outcomes), AC2, the AC amendments and the risks. Acceptance criterion touched: AC2 only.
> **Next step:** Markus reads this seed and answers section 11. Then `new-project` bootstrap, a `docs/` branch with this file, the design brainstorm (`superpowers:brainstorming`, `design-process` for the three screens), a design doc and a plan. Nothing is built and no repo exists.

Attribution: **(user)** marks Markus's decisions or words. **(proposal)** marks my suggestions, not yet approved. **(open)** marks undecided items. **(consult)** marks a specific taken from one of the two earlier Opus consults; it is a proposal until Markus approves it. Every claim about an outside tool, standard or behaviour carries a link if I verified it on 2026-12-11, or the word **unverified**. "Verified" means I read the linked page or source file (or a search summary of it, noted as such); I installed and ran nothing.

---

## 1. Purpose, audience and honest value

**(user, R3.2)** A Playwright fixture plants unique canary personal data (email, phone, SIN-format number, postal code, name) into end-to-end flows and fails CI if any of it leaves the browser for a host that `privacy.policy.yml` does not allow, including when hashed or encoded.

**The question it answers for a viewer:** *"Can your test suite prove that the pre-qualification form doesn't send the applicant's email to the ad pixel, even as a SHA-256 hash?"* The answer is a red PR check that names the host, the data type, the encoding chain and the exact bytes.

**Audience (proposal):** hiring managers and engineers for full-stack, SDET-to-AI and AI-engineer roles, with two time budgets used as acceptance tests (section 7): 60 seconds for a hiring manager, 10 minutes for an engineer.

**Honest value statement (proposal):**

- **It closes none of the named resume gaps.** No Python, no cloud provider, no agents, no ML. If those gaps are the priority, Spike Watch (R3.1) or Ledger Oracle (R3.7 #4) serve it better. Say so in the decision, not after the build.
- **What it does earn:** privacy and security depth (encoded-exfiltration detection, policy as code, a threat model with honest blind spots); a strongly SDET-native signal (a Playwright fixture, a seeded-defect catalogue with recall and false-positive bars, a CI gate with red and green runs); front-end and TypeScript depth (an isomorphic core that runs in Node and in the browser, three interactive screens, all tested).
- **AI-governance angle:** the same detector checks prompts sent to AI vendors from a chat widget. That maps to OWASP's LLM02:2025 "Sensitive Information Disclosure" ([OWASP](https://genai.owasp.org/llmrisk/llm022025-sensitive-information-disclosure/); read via search summary) and is the one thread that ties this project to AI-engineer roles. It is a small feature, not the headline. **(reviewer)** The mapping is loose: LLM02 is mostly about the model *disclosing* data, though the page does say users may supply sensitive data in prompts (read 2026-12-11). Say "relates to", not "implements".
- **Why hashing matters as a story:** the FTC's July 2024 technology blog post says hashing does not make data anonymous ([FTC](https://ftc.gov/policy/advocacy-research/tech-at-ftc/2024/07/no-hashing-still-doesnt-make-your-data-anonymous); read via search summary). A gate that only checks plain text misses the most common ad-tech pattern. **(reviewer)** Confirmed by reading the post directly: dated 24 July 2024, it says hashes can still be used to identify users.
- It is a portfolio piece and a credible small tool, not a product to compete with Trackingplan or the research crawlers (section 10).

### Constraints

- **(user)** $0: no paid API, no cloud. GitHub Actions and GitHub Pages only, public repo. Standard GitHub-hosted runners are free on public repositories ([GitHub docs](https://docs.github.com/en/billing/managing-billing-for-github-actions/about-billing-for-github-actions), via search summary). GitHub Pages is available for public repositories on GitHub Free (search summary of [GitHub's plans](https://docs.github.com/en/get-started/learning-about-github/githubs-plans)).- **(user)** From scratch, new repo, at most two weeks, machine-verifiable.
- **(user)** Strengths: Next.js and TypeScript, Playwright.
- **(proposal)** Tier: **Standard** (new project). **T2 fires**: the project writes its own oracle (the seeded-leak catalogue and its expected findings). See section 5 for the mitigation and section 11, Q2, for whether a framing consult is still owed.
- **(proposal)** No real personal data, no real vendors, no real third-party hosts, ever (section 11, Q10).

## 2. Decisions

| # | Decision | Source |
|---|---|---|
| D1 | Build Canary Run (R3.2) as the next project | (open): Markus has not chosen yet; R3.7 ranks it third behind Spike Watch and Spec2Paths |
| D2 | From scratch, new public repo, $0, GitHub Actions and Pages only, at most two weeks | user |
| D3 | The detector is a **pure, isomorphic TypeScript core**: request records in, findings with byte offsets out, no Node APIs, so the same code runs in the Playwright fixture and in the browser | user asked for an app, not a report; specifics are consult |
| D4 | Hashes via WebCrypto `digest()` for SHA-1/256/384/512; MD5 from a small library, because WebCrypto has no MD5 ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/digest)). Candidate: `@noble/hashes/legacy.js`, which exports `md5` ([README](https://unpkg.com/@noble/hashes@2.5.0/README.md), via search summary). **(reviewer) Recommend instead: `@noble/hashes` for all four hashes** (MIT per [JSR](https://jsr.io/@noble/hashes@2.3.0), via search summary). One synchronous code path in Node and the browser removes the async WebCrypto plumbing, the Node-version question in section 12, and one source of browser-versus-Node drift. Saves time; displaces nothing | consult; library choice is proposal; reviewer change is a proposal |
| D5 | Three screens: **Leak Lab** (home), **Bring your own HAR**, **Proof** | user-requested direction; layout is consult |
| D6 | ~~Cut order if short of time: policy playground, then flow-graph animation (keep a static graph), then the decoding-chain view. Bring-your-own-HAR is cut last~~ **(reviewer)** Replaced by the cut order in section 3. The decoding chain is the 60-second demo's main beat (7.5 step 3), so cutting it contradicts the demo script; Bring-your-own-HAR is the riskiest and least verifiable screen, so it goes first | consult; reviewer change is a proposal |
| D7 | Skip: trace-viewer timeline, Playwright `trace.zip` upload (undocumented format), browser extension, badge | consult |
| D8 | Demo target: a fictional pre-qualification form with five fake local vendors (analytics, ad pixel, session replay, error reporter, AI chat widget) | user (R3.2) |
| D9 | Seeded-leak catalogue: at least 12 leaks plus negative controls; bar is 100% recall on in-scope leaks and 0 false positives | user (R3.2). **(reviewer)** Kept as the CI bar for the in-matrix entries. The flag is about the *headline*: on planted leaks it is a regression test, not evidence of coverage. Section 5.5 publishes recall by category, plus a sealed hold-out set and an out-of-matrix set that are reported but not gated |
| D10 | The catalogue is committed before any detector code and written by a fresh subagent that has not seen the detector | R3.2 mitigation, user-accepted framing |
| D11 | The seed and the site name Blacklight, TrackHAR and the other prior art openly and state the narrower edge (section 10) | consult |
| D12 | A 60-second demo script and a 60 to 90 second recording | consult |
| D13 | **One form, two transports.** The demo app's form and vendors are the same code in CI and on Pages; vendors send through an injected transport that is real HTTP to local hosts in CI and an in-memory recorder on Pages. Page-level wrapping of `fetch`/`sendBeacon` stays as a backstop only **(decided 2026-12-18: the fixture uses no wrapper at all; capture is a pass-through route plus request events, 4.5)** | proposal (refines the consult's "page-level wrapping"). **(reviewer) Contradiction:** 4.5 recommends the init-script wrapper as the *primary* way to capture beacon bodies, while D13 calls it a backstop. Resolution: D13 governs the **demo app** (how vendors send); 4.5 governs the **fixture** (how traffic is captured), where the wrapper is primary for non-string bodies. Also, the CI transport must call the real browser APIs (`sendBeacon`, `fetch`, `XMLHttpRequest`, `Image`) with the real body types (string, `Blob`, `URLSearchParams`, `FormData`, `ArrayBuffer`). Body type decides whether Playwright sees the body (4.5) |
| D14 | Matching is **decode-then-search** for reversible layers (URL-encoding, base64/base64url, hex, JSON, form data) and **encode-then-search** for one-way hashes | proposal (section 4.3) |
| D15 | Front-end stack | (open): Vite + React + TypeScript (simplest static build, no server) vs Next.js static export (Markus's strongest stack). Recommendation in section 11, Q6. **(reviewer)** Strong evidence for Vite: Next.js applies CSP nonces only at request time, and static pages get none. Next.js also injects inline scripts that a strict policy blocks unless `'unsafe-inline'` is allowed ([Next.js CSP guide](https://nextjs.org/docs/app/guides/content-security-policy); [discussion #54907](https://github.com/vercel/next.js/discussions/54907); via search summary). A privacy demo that has to say "`script-src 'unsafe-inline'`" weakens its own zero-egress story |
| D16 | Licence MIT, repo public | proposal |

## 3. Scope

### In v1 (proposal)

- The isomorphic detector core (section 4.1 to 4.6).
- `privacy.policy.yml`, versioned and schema-validated.
- A Playwright fixture that plants canaries, captures traffic and fails the test on a policy violation.
- The demo app (form, first-party API, five mock vendors) with per-leak toggles driven by the catalogue.
- The seeded-leak catalogue (at least 12 in-scope leaks, at least 8 negative controls, plus declared blind spots).
- A CI gate on PRs, with one real red run and one real green run linked from the README and the Proof screen.
- Reporters: JSON, ~~JUnit,~~ GitHub job summary, GitHub annotations. **(reviewer)** JUnit is dropped from v1: Playwright's built-in `junit` reporter already covers the fixture side. Saves about 0.25 day; moves to `v2-ideas.md`.
- The three screens on GitHub Pages, the published findings JSON, and the tests in section 7.
- README with prior art, limits and the recording.

### Cut line (recorded order of cuts)

If the day budget in section 9 is exceeded, cut in this order and record each cut with its date in `v2-ideas.md`:

~~1. Policy playground (edit YAML on the page, matrix recolours).~~
~~2. Flow-graph animation (keep a static graph with coloured edges).~~
~~3. Decoding-chain view in the inspector (keep byte highlighting and a one-line encoding label).~~
~~4. **(proposal)** Bring-your-own-HAR's matrix view (keep upload, values, findings list and inspector).~~
~~5. Bring-your-own-HAR entirely (last).~~

**(reviewer) Replacement cut order.** Reasons: the decoding chain is the demo's main beat (7.5 step 3, 7.2) and the differentiator itself, so it cannot be cut third. Bring-your-own-HAR carries the most unverified risk: Chrome's HAR likely lacks Blob bodies (4.5), the sanitised export drops `Cookie`, and real secrets may be dropped in. Its output is also only "candidate findings". The estimate in section 9 does not fit 11 days, so items marked **day 1** are taken before the build starts, not when it slips.

| Order | Cut | When | Saves (reviewer estimate) |
|---|---|---|---|
| 1 | Policy playground | day 1 | not in the estimate |
| 2 | Flow graph (animated or static); replaced by a **types × vendors matrix table** with coloured cells, which is what R3.2 described ("policy matrix of expected vs observed") | day 1 | 0.5 to 1 day |
| 3 | JUnit reporter | day 1 | 0.25 day |
| 4 | Bring-your-own-HAR, all of it, to `v2-ideas.md` | day 1, unless Markus overrides in Q1 | 1 to 1.5 days |
| 5 | AI-prompt location label (4.7): keep the AI vendor and its leak as an ordinary body finding, drop the prompt-shape parsing and its own colour | if the catalogue is not green on CI by end of day 6 | 0.25 to 0.5 day |
| 6 | Property tests reduced to a single generator (depth ≤ 2) | same trigger | 0.25 day |
| 7 | Inspector reduced to a static, text-only chain (no step-through) | if code is not complete by end of day 9 | 0.5 day |

The decoding chain, at least as a text list of steps, is now in the never-cut list.

### Never cut (v1 is not v1 without them)

The detector core with its full encoding matrix; the normalisers for all five data types; the catalogue committed before the detector, with negative controls; the policy file and its validator; the Playwright fixture; the CI gate with a red and a green run; the JSON and job-summary reporters; the Proof screen's scoreboard; the zero-egress test; the browser-versus-Node differential test; README limits section. **(reviewer)** Also: the decoding chain shown as text for at least the 60-second demo's edge; the capture-completeness test (AC5); the sealed hold-out scoring (5.2). **UI work may not take days from these.** If day 7 arrives and the catalogue run is not green on CI, UI work stops until it is. **(reviewer)** Day 7 means Sunday 2026-12-20 on the section 9 calendar.

### Out of scope (v1)

- Real sites, real vendors, real users' traffic (apart from a visitor's own HAR analysed locally in their browser).
- Server-side forwarding (the browser cannot see it; section 10).
- Mobile apps, browser extensions, native clients.
- Firefox and WebKit as gate browsers (Chromium only, per R3.2's cut line), unless the capture spike makes Firefox the better capture browser (section 4.5).
- Publishing to npm; a GitHub Action on the Marketplace; a badge.
- WebSocket frames and service-worker-originated requests (proposal; see 4.5).
- Compressed request bodies (gzip/deflate), encrypted payloads, and hashes of whole payloads (declared blind spots; see 5.4).
- **(reviewer)** Storage writes (`localStorage`, IndexedDB, cookies set but never sent). R3.2 listed "storage capture", but a value in storage has not left the browser, so it is outside "what leaves". Say so in the README: playwright-privacy-guard already has a `storage` rule.
- **(reviewer)** Requests sent from Web Workers and `fetchLater()`. Workers are not covered by the page's init-script wrapper; session-replay SDKs commonly compress and send from workers (**unverified** for any specific SDK). `fetchLater()` is generally available since Chrome 135 ([web-features](https://web-platform-dx.github.io/web-features-explorer/features/fetchlater), via search summary), and MDN lists it under `connect-src` ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/connect-src)). Each gets one blind-spot catalogue entry. **(decided 2026-12-18)** The Task 2 spike measured that the Web Worker send is seen by the fixture's capture, with its body, so it is reported "caught although declared" (5.4), not as a miss; requests sent from `pagehide` or `visibilitychange` while the page unloads are a further declared blind spot (4.5).

### Non-goals and anti-goals

- "We are the first to detect hashed PII in traffic." False; see section 10.
- A generic PII scanner for unknown data. Canary Run finds **values it planted**, not arbitrary personal data. That is what makes 0 false positives possible.
- Legal compliance claims. A green run does not mean a site complies with PIPEDA or anything else.
- UI polish that starves the detector, the catalogue or the gate.
- Scope creep after the freeze: the Codebase City retro records v1 in 6 days and then 20 more PRs with no recorded decision (`codebase-city/docs/retros/2026-12-02-codebase-city-build.md`). This project records a freeze date and a `v2-ideas.md` rule up front (section 8.3).

## 4. Detector requirements

### 4.1 Data types and normalisation (proposal)

Each run generates one canary per data type with a per-run nonce, so values are unique to the run. For each canary the core derives a set of **normalised forms**; every form is a needle for plain search and the input to every hash.

| Type | Canary generation rule | Normalised forms to derive | Why these forms |
|---|---|---|---|
| Email | `canary.<nonce>@example.test`-style address on a reserved domain; mixed case in the typed value (for example `Canary.X7Q2@Example.Test`) so normalisation is exercised | as typed; trimmed; trimmed + lowercased; local part alone (lowercased). Unit tests only: a synthetic Gmail address with dots removed before the domain | Meta: trim leading and trailing spaces, then lowercase, before SHA-256 ([Meta customer information parameters](https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/customer-information-parameters)). Google's enhanced conversions developer docs also remove periods before `gmail.com`/`googlemail.com` (search summary of [Google Ads API docs](https://developers.google.com/google-ads/api/docs/conversions/upload-online)) |
| Phone | A North American number in the fictitious block 555-0100 to 555-0199 with a Calgary area code, for example `(403) 555-0142` | as typed; digits only (`4035550142`); with country code (`14035550142`); E.164 (`+14035550142`); dashed (`403-555-0142`); dotted; spaced | NANPA reserves 555-0100 to 555-0199 for fictitious use ([NANPA](https://nanpa.com/numbering/555-line-numbers)); Canada is in the NANP. Meta wants digits with country code ([Meta](https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/customer-information-parameters)); Google wants E.164 (search summary, link above) |
| SIN-format | 9 digits, Luhn-valid, with a leading digit that is not issued as an individual's SIN (see Q9) | as typed; `123 456 782` spaced; `123-456-782` dashed; 9 digits bare | Luhn validation of SINs and the leading-digit rules: [Wikipedia](https://en.wikipedia.org/wiki/Social_insurance_number) and `python-stdnum`'s `ca/sin.py` ([source](https://sources.debian.org/data/main/p/python-stdnum/2.1-3/stdnum/ca/sin.py)), via search summary; sources disagree on leading 0 |
| Postal code | Format-valid Canadian code `ANA NAN`, using only letters Canada Post uses (no D, F, I, O, Q, U; no W or Z first) | as typed; uppercase with space (`T2P 1J9`); uppercase no space; lowercase no space (`t2p1j9`, Meta's `zp` rule: lowercase, no spaces or dashes) | Format: [Canada Post](https://www.canadapost-postescanada.ca/cpc/en/support/articles/addressing-guidelines/postal-codes.page) and [Wikipedia](https://en.wikipedia.com/wiki/H0H_0H0), via search summary; `zp` rule: Meta link above |
| Name | Generated pseudo-word first and last names of at least 7 letters each, with the nonce built in, for example `Quorvalen Tessbrook` | first, last, full (`first last`), each lowercased; `firstlast`; Meta's `fn`/`ln` rule (lowercase, no punctuation) | Meta link above. Pseudo-words keep names unique, which a real name like "Avery" never is |

**(reviewer) Checks on this table, 2026-12-11:**

- **Meta, confirmed by reading the page** ([customer information parameters](https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/customer-information-parameters)): `em` trim and lowercase; `ph` "remove symbols, letters, and leading zeros", always with the country code (`(650)555-1212` → `16505551212`); `fn`/`ln` lowercase with no punctuation, UTF-8; `zp` lowercase with no spaces or dashes. The page gives US, Australian, French and UK examples and **none for Canada**, so the Canadian `zp` form (`t2p1j9`) is our inference from the general rule. Mark it as an inference in the code and on the Proof screen. All of Meta's example digests are lowercase hex. The Pixel advanced-matching page ([Meta](https://developers.facebook.com/docs/meta-pixel/advanced/advanced-matching), read directly) says the JavaScript pixel hashes values with SHA-256 itself, and `ud[em]` appears only in the `<img>` example, where values must be hashed first. The demo's pixel can model either path; the catalogue should say which one it models.
- **Google, confirmed by reading the page** ([upload online conversions](https://developers.google.com/google-ads/api/docs/conversions/upload-online)): trim and lowercase. For `gmail.com`/`googlemail.com` only, remove periods from the local part **and remove the first `+` and everything after it**; phone in E.164; SHA-256 as lowercase hex. Add the `+suffix` rule to the Gmail unit tests (no Gmail canary is used in a flow; Q10).
- **Phone forms:** add Meta's own spacing-free shape `(403)555-0142` to the "as typed" variants for unit tests.
- **SIN leading digit (Q9):** Wikipedia ([SIN](https://en.wikipedia.org/wiki/Social_insurance_number), read directly) says a leading 8 is "used exclusively for the BN (business number)", so a Luhn-valid 8-prefixed value could equal a real business number. A leading 0 is for CRA-assigned individual, temporary or adoption tax numbers. The article's own "fictitious, but valid" example, `046 454 286`, starts with 0. No reserved test range was found, so neither digit guarantees an unissued value. See Q9.
- **Uniqueness claim, partly wrong:** phone, SIN and postal canaries **cannot carry the per-run nonce** (fixed lengths, and the phone has only 100 fictitious line numbers per area code). Their plain needles are short (6 to 11 characters) and could match by chance in real traffic, which matters for Bring-your-own-HAR and not for the demo. Their hashed needles stay unique. Say this in 4.3 and in the README limits.

**Rules (proposal):**

- Normalisation is a pure function per type, unit-tested against the vendor examples quoted in the linked docs (for example Meta's `(650)555-1212` to `16505551212`).
- The set of forms is fixed and listed in the code and on the Proof screen; adding a form is a catalogue-visible change.
- The FSA alone (`T2P`), a first name of under 7 letters, or the last 4 digits of a phone are **not** canaries in v1; too short to match without false positives. Declared as a limit.

### 4.2 Encoding matrix (proposal)

For every normalised form, a finding must be produced when the form reaches a disallowed host as:

| Layer | Variants | How matched |
|---|---|---|
| Plain | exact; case-insensitive for email and postal code | search |
| URL-encoding | `%XX`, `+` for space, double-encoded (up to the decode depth) | decode then search |
| Base64 | standard and base64url, with and without padding, **including when the value is inside a larger base64 blob** | decode then search (see 4.3) |
| Hex | lower and upper case of the UTF-8 bytes | encode then search (cheap) and decode of hex tokens. **(reviewer)** Search hex needles case-insensitively instead of generating upper and lower variants, which also covers mixed case |
| Hashes | MD5, SHA-1, SHA-256, SHA-512 of each normalised form, digest rendered as lower hex, upper hex and base64 | encode then search. **(reviewer)** Add **base64url** of the raw digest (with and without padding). Treat hex as case-insensitive (above). Hash-then-base64 of the *hex string* is already covered: the base64 layer is decoded, then the hex needle is searched. Hash-of-hash (for example `sha256(md5(x))`) is a declared blind spot; Leaky Forms' detector computes two hash layers by default (section 10) |
| Structure | nested JSON (any depth up to a limit), JSON inside a query parameter, `application/x-www-form-urlencoded`, `multipart/form-data` text parts | parse then search each string leaf |
| AI prompt | canary inside a chat-completion style body (`messages[].content`, `prompt`, `input`) sent to a host tagged `ai` | structure parse, then location labelled `prompt` (4.7) |

SHA-384 is supported by WebCrypto but not listed by any vendor doc I read; **(open)** include it for completeness or leave it out to keep the matrix honest. Blacklight checks SHA-512 ([The Markup](https://themarkup.org/blacklight/2020/09/22/how-we-built-a-real-time-privacy-inspector)), so include SHA-512.

**Decode depth:** at most 3 nested reversible layers per string (for example JSON → base64 → URL-encoding). Fixed and stated; deeper chains are a declared blind spot.

**(reviewer) Missing cases and rules:**

- **`+` as space** applies only to query strings and `application/x-www-form-urlencoded` bodies, never to paths or JSON. A name sent as `first+last` in a query must match; a literal `+` in a path must not be turned into a space.
- **URL-encoded base64** (`%2B`, `%2F`, `%3D` inside a base64 token) is handled because URL-decoding is a layer. It needs a catalogue entry, because a tokeniser that runs before URL-decoding will split the token.
- **JSON escapes:** `\/`, `@` for `@`, and similar. These are handled only if JSON is parsed, not if raw text is searched, so they need one catalogue entry each way: inside a JSON body (parsed) and JSON embedded in a query value (URL-decode, then parse).
- **Base64 with line breaks** (MIME, 76-character lines): declared blind spot, not worth the time.
- **Compression:** the research detector in section 10 decodes gzip, deflate and zlib. Browsers and Node both have `DecompressionStream`, so adding it is technically cheap (**estimate 0.5 day**, mostly for capturing binary bodies). It stays a **declared blind spot in v1**, because nothing in the cut list can pay for it. Name it first in `v2-ideas.md`; session-replay vendors are the realistic case.
- **Not worth the time in v1:** base32, base58, ROT-n, LZString, custom maps. Leaky Forms covers several of these (section 10); list them as blind spots with that citation.

### 4.3 Matching and false-positive control (proposal)

- **Why decode-then-search for base64:** a value inside a larger base64 blob does not appear as base64 of the value alone, because base64 output depends on the byte offset modulo 3. Searching only for `base64(value)` (the Blacklight-style needle) misses `base64(JSON containing value)` two times out of three (my reasoning; the catalogue must include this case). The core therefore tries to decode base64-looking tokens (length at least 8, valid alphabet, decodes to mostly printable UTF-8) and searches the decoded text. **(reviewer)** The reasoning is correct, and slightly understated: even at an offset divisible by 3, only the full 3-byte groups of the value match, not the trailing partial group. **Change:** search the decoded **bytes** of every valid base64 token, whether or not they are printable. Use the "mostly printable" test only to decide whether to recurse into a further text layer. Otherwise a canary inside base64 of a binary payload (protobuf, a binary envelope) is silently skipped. No time cost.
- **Hashes are one-way**, so they are found by computing every hash of every normalised form up front (5 types × up to 8 forms × 4 hashes × 3 renderings, about 500 short needles) and searching for them. A hash of a whole payload that contains the canary cannot be found; that is a declared blind spot.
- **Minimum needle length:** 6 characters after normalisation. Needles shorter than 10 characters (postal codes, the 9-digit SIN) must sit on **token boundaries**: no letter or digit immediately before or after. Digit needles must not be flanked by digits.
- **Uniqueness does the rest:** every canary contains the per-run nonce or is drawn from a reserved range, so a match on a full-length needle is not a coincidence. Negative controls (5.3) prove this. **(reviewer)** True for email and name. For phone, SIN and postal code the plain needles carry no nonce (4.1), so "not a coincidence" holds only inside the demo, where the author controls every byte. The negative controls cannot prove this either, because they are planted too. Add a **synthetic noise test** (cheap, about 0.25 day, inside the property-test budget): random JSON, base64, hex and URL-encoded blobs with fresh canaries that were never planted must produce 0 findings over at least 10,000 generated requests. On real HARs, short plain-needle matches are labelled lower-confidence.
- **(reviewer) Offsets, simplified.** Mapping byte offsets exactly through every decoder (URL-decoding changes lengths; base64 maps 4 characters to 3 bytes) is the fiddliest part of the core. v1 rule: `raw_start/raw_end` span the **outermost encoded token** that contains the match; `decoded_start/decoded_end` are exact in the **innermost** decoded string. For hash and plain matches both spans are exact. The inspector highlights the token and then shows the chain. Saves an estimated 0.5 day against exact per-layer maps; AC wording changed to match (AC2).
- **Every finding carries:** request id, host, request part (URL path, query parameter name, header name, body), the decoding chain from raw bytes to match (for example `body → JSON .user.ud → base64 → "t2p1j9"`), the byte offsets in the raw part and in the decoded string, the data type, the normalised form, the transform (for example `sha256(trim+lowercase(email)) hex`) and the policy rule that made it a violation.

### 4.4 Request parts scanned (proposal)

URL (path and every query parameter name and value), request headers (all; `Cookie` and `Referer` called out because they leak most often), request body (text, JSON, form-urlencoded, multipart text parts, `text/plain` beacons). Response bodies are **not** scanned: the question is what *leaves* the browser. **(reviewer)** Add a body cap and say what it is: playwright-privacy-guard truncates bodies at 20,000 characters (`src/install.ts`, read 2026-12-11). Canary Run should scan whole request bodies up to a stated limit (proposal: 1 MB per body) and record a finding-level "truncated" flag if it hits that limit, rather than truncate silently. **(decided 2026-12-18)** The limit is 1 MiB, and a request body over it fails the run with exit 3 (4.8): the fixture checks every request, because a canary past the cap would otherwise produce no finding and pass.

### 4.5 Capture (proposal; gated by a day-1 spike)

> **(decided 2026-12-18) The spike has run (`docs/spikes/capture-matrix.md`); this section's wrapper recommendation is superseded.** Capture is a pass-through `context.route('**/*', route => route.fallback())`, with URL, headers and `postDataBuffer()` read from `context.on('request')`; there is no init-script wrapper; `runFlow` waits at least 500 ms before closing the context; `route.fetch()` is never used (Node does not resolve `*.localhost`); the vendor-sink completeness check stays; service workers stay blocked. The wrapper missed form submits and workers, and in Chromium made fetch bodies vanish from the events. **Not captured:** sends from `pagehide` or `visibilitychange` during same-origin navigation (a declared blind spot; the entry is authored by a blind dispatch, never by the builder), `SharedWorker` requests, a disk-picked file inside `FormData` (partial), `fetchLater()` when routed, WebSocket frames, server-side forwarding. Web Worker requests are captured. The design doc, decision 11, governs.

- **Known problem, verified:** Playwright's own test suite marks "should get post data for navigator.sendBeacon api calls" as an expected failure on Chromium and WebKit with the note "postData is empty" ([test source](https://raw.githubusercontent.com/microsoft/playwright/main/tests/page/network-post-data.spec.ts)); the linked issue [#12231](https://github.com/microsoft/playwright/issues/12231) was closed as "not planned" on 2026-05-08 and points to an upstream Chromium bug. **A fixture that relies on `request.postData()` would miss every beacon body in Chromium**, which is exactly how ad pixels and analytics send data. The test is not marked failing on Firefox.
- **(reviewer) Re-checked 2026-12-11; the problem is wider and more specific than stated:**
  - **It is a Blob-body problem, not a beacon problem.** The failing test, NE-113, sends `sendBeacon` with a **`Blob`** body. The same file's NE-112 sends a **`fetch` POST with a `File` body** and is also `it.fail` on Chromium and WebKit ([test source](https://raw.githubusercontent.com/microsoft/playwright/main/tests/page/network-post-data.spec.ts), read directly). String bodies (NE-108 to NE-111) pass on all browsers.
  - Issue [#6479](https://github.com/microsoft/playwright/issues/6479), "Request object does not contain postData for file/blob", was **closed as not planned on 2026-10-31** when the `P3-collecting-feedback` label was retired. A maintainer wrote in 2021 that short of a proxy there were no good workarounds. The reporter says **Firefox fills `postData()` correctly** for these bodies (read directly). A draft PR, "add request.body async getters for blob request bodies" (#41888, July 2026), shows in search results; it is **unmerged per search summary**, and the current [Request API page](https://playwright.dev/docs/api/class-request) lists no async body getter (read directly).
  - #12231 confirmed: closed as not planned on 2026-05-08, labelled as blocked upstream on Chromium and WebKit (read directly). The only workaround in the thread is a local server that reads the body, which is option (b) below.
  - Chrome DevTools has the same gap: Chromium issue [41194733](https://issues.chromium.org/issues/41194733) says `sendBeacon` with a `Blob` shows no POST body in the Network tab, and neither does XHR with a Blob (search summary; the issue page needs sign-in). That makes it **likely, not verified**, that Chrome HAR exports and Playwright's `recordHar` also lack Blob bodies (7.1).
  - **playwright-privacy-guard has this gap:** it reads bodies with `context.on('request')` and `request.postData()` (`src/install.ts`, read directly), so on Chromium it would miss a Blob-bodied beacon even if its matcher could decode it. This is **inferred from source, not run**. If the spike confirms it, it is a fair, specific README line.
- **(reviewer) Spike matrix (replaces the open-ended spike list; still day 2, 0.5 to 1 day).** For each body type (string, `Blob`, `ArrayBuffer`, `URLSearchParams`, `FormData`) × each API (`sendBeacon`, `fetch` with and without `keepalive`, `XMLHttpRequest`), record whether the body is visible through (1) `request.postDataBuffer()`, (2) `page.route()` → `route.request().postDataBuffer()`, (3) CDP `Network.requestWillBeSent` `request.postData` / `postDataEntries`, (4) `recordHar`, (5) Firefox's `postData()`, and (6) the init-script wrapper. Commit the matrix as `docs/spikes/capture-matrix.md`. It is a better portfolio artefact than most screens, and it decides the fixture's design in one table. Everything in it is **unverified until run**.
- **Options for the spike (day 1):** (a) an init script that wraps `navigator.sendBeacon`, `fetch`, `XMLHttpRequest.send` and image `src` setters to record bodies in the page, merged with Playwright's network events for URL and headers; (b) mock vendor servers that log what they received, used as the demo's ground truth and as a capture-completeness cross-check; (c) Firefox as the capture browser. **Recommendation:** (a) plus (b) in the demo, with a test asserting that every request a mock vendor received was also captured by the fixture (capture completeness). (c) only if (a) fails. **(reviewer)** (c) is better supported than the seed implied, since #6479's reporter says Firefox fills the body. Cheapest robust design if the spike agrees: (a) as primary for non-string bodies, plus a second Playwright project on Firefox that runs the catalogue as a cross-check (about 0.25 day of CI configuration). Wrapper caveats to design for: it must not consume a `ReadableStream` body (tee it, or record "stream body, not captured"). It must read `Blob` bodies asynchronously, which can race page unload; the fixture waits for pending reads before it closes the page. It does not see Web Worker or `fetchLater()` traffic (blind spots, section 3). Image-pixel URLs need no wrapper, because `GET` URLs are visible to network events.
- **Service workers:** `browserContext.route()` does not intercept requests handled by a service worker, and Playwright recommends `serviceWorkers: 'block'` when intercepting ([Playwright BrowserContext](https://playwright.dev/docs/api/class-browsercontext)). The fixture sets `block` and says so. Service-worker-originated traffic is a declared blind spot.
- **WebSocket:** Playwright exposes `page.on('websocket')` and `framesent` ([Playwright network](https://playwright.dev/docs/network)). **(proposal)** out of v1: none of the five demo vendors needs it, and HAR's WebSocket support is a Chrome-specific extension (unverified). Add to `v2-ideas.md`; keep one catalogue blind-spot entry.
- **Mock vendor hosts:** distinct hostnames so the policy reads like a real one. Candidate: `*.localhost` subdomains (for example `pixel.adco.localhost`), which Chromium resolves to loopback (**unverified**; spike), or `--host-resolver-rules` (Chromium flag, **unverified**), or distinct ports on `localhost` (always works, reads worse). **(reviewer)** Chrome resolves any `*.localhost` name to loopback without DNS, to both `127.0.0.1` and `::1`. It is a secure context, and Firefox does the same; Safari on macOS does not (Chromium [code review 1177933002](https://codereview.chromium.org/1177933002), [Mozilla bug 1220810](https://bugzilla.mozilla.org/show_bug.cgi?id=1220810), via search summary). Playwright-specific behaviour is still a spike item. Bind the Node server to both IPv4 and IPv6 loopback, or `::1` lookups will fail intermittently.

### 4.6 Policy file schema (proposal)

`privacy.policy.yml`, validated against a published JSON Schema at load time; an invalid file fails the run with its own exit code.

```yaml
version: 1
dataTypes: [email, phone, sin, postal, name]   # the canaries this suite plants
default: deny                                   # any canary to an unlisted host is a violation
hosts:
  - host: api.prequal.localhost                 # first party
    allow: [email, phone, sin, postal, name]
  - host: analytics.metricly.localhost
    category: analytics
    allow: []                                   # page views only; no canaries
  - host: pixel.adco.localhost
    category: ads
    allow: []                                   # hashed email is still email
  - host: chat.helpbot.localhost
    category: ai
    allow: []                                   # prompts must be redacted before sending
    note: "AI vendor: prompts must not contain applicant data"
```

Rules: a hashed or encoded form counts as its data type (the FTC position above); host patterns allow a leading `*.`; `category` is free text except `ai`, which turns on the prompt check; unknown keys are errors.

### 4.7 AI-vendor prompt check (proposal)

The fake AI chat widget sends the conversation plus page context to its vendor. For hosts tagged `ai`, the core parses common chat-request shapes and labels a finding's location as `prompt` (with message index and role; **decided 2026-12-18**: the `Violation` type in core is to carry both, owed to plan Task 9, needed by Task 12; Task 6 shipped without them). The catalogue includes a leak where the widget copies the form's email into the system prompt, and a negative control where the widget redacts before sending. The Leak Lab shows this edge in its own colour. Honest scope: it matches planted values only; it does not detect paraphrased or inferred personal data.

### 4.8 Exit codes and reporters (proposal)

| Exit | Meaning |
|---|---|
| 0 | No violations |
| 1 | One or more policy violations |
| 2 | Policy file or input invalid (schema error, unreadable HAR) |
| 3 | Capture incomplete (capture-completeness check failed) or internal error. **(decided 2026-12-18)** Also: any request body over the 1 MiB cap, or a sink that dropped requests (`x-demo-dropped` not 0) |

Reporters: findings JSON (schema-validated, section 7.3); ~~JUnit XML~~ **(reviewer: cut from v1, section 3)** JUnit XML (one test case per catalogue entry or per flow, failures per violation; Playwright's own `junit` reporter covers the fixture side, [Playwright reporters](https://playwright.dev/docs/test-reporters)); GitHub job summary (a markdown table; `GITHUB_STEP_SUMMARY` is limited to 1 MiB per step, [GitHub workflow commands](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands)); GitHub annotations (`::error title=...::`), capped at the platform limit of 10 errors per step and 50 per job (toolkit docs and community reports, via search summary; [problem matchers doc](https://raw.githubusercontent.com/actions/toolkit/HEAD/docs/problem-matchers.md)), with a "N more in the job summary" line when capped. **(reviewer)** Same figures re-found (10 errors per step, 50 per job) in the toolkit doc and in community discussion [#68471](https://github.com/orgs/community/discussions/68471), which notes the UI does not show when annotations are dropped. The official [Actions limits page](https://docs.github.com/en/actions/reference/limits) does not list them (search summary). Still treat them as **unverified-official** and keep the cap logic.

## 5. Seeded-leak catalogue

### 5.1 Content (proposal)

At least **12 in-scope leaks**, spread so every row of the encoding matrix and every vendor has at least one:

| Category | Example leaks (the blind author picks the exact set) |
|---|---|
| Plain | email in an analytics query string; phone in an error reporter's breadcrumb |
| Encoded | postal code in a base64url cookie; name double URL-encoded in a pixel URL |
| Embedded base64 | email inside base64 of a JSON event (offset not divisible by 3) |
| Hashed (normalised) | `ud[em]=sha256(trim+lowercase(email))` to the ad pixel, the Meta pattern ([Meta advanced matching](https://developers.facebook.com/docs/meta-pixel/advanced/advanced-matching), via search summary); MD5 of digits-only phone; SHA-1 of E.164 phone |
| Structure | SIN inside nested JSON in a session-replay event; email in a multipart field |
| Transport | beacon body (`sendBeacon`), `fetch` with `keepalive`, image pixel GET |
| Header | email in a custom header to the error reporter; canary in `Referer` |
| AI prompt | form email copied into the chat widget's system prompt |
| **(reviewer)** Body type | the same leak sent as a string beacon and as a `Blob` beacon; a `fetch` with a `Blob` body. These are the cases Playwright's own tests mark failing (4.5), so they are where a naive fixture is wrong |
| **(reviewer)** Escaping | URL-encoded base64 token; JSON with `@` for `@`; JSON inside a query value |

**(reviewer) Realism rule:** at least 4 in-matrix entries must copy a payload shape from a cited vendor document (Meta's `<img>` `ud[em]` example; Google's normalised SHA-256 email; one chat-completion body shape; one error-reporter breadcrumb shape), with the link in the entry. Everything else may be invented, and is labelled as invented.

### 5.2 Independence from the detector (T2 mitigation)

1. **Write first, commit first.** The catalogue (id, vendor, data type, transform chain, request part, expected finding, and for controls the expected non-finding) is committed on its own PR before any detector code exists. Git history is the proof.
2. **Blind author.** A fresh subagent writes it, given only the data-type table, the encoding matrix, the vendor list and the catalogue schema; not the detector design, not the matching rules in 4.3. Its dispatch prompt is committed alongside.
3. **Machine-readable.** Each entry is data (YAML or JSON) that drives both the demo app's leak toggles and the expected results, so the scoreboard is computed, never typed.
4. **No retro-fitting.** If the detector misses an entry, the fix goes in the detector, never in the entry. An entry may be corrected only for a bug in the entry itself, recorded with its reason in the catalogue's changelog and shown on the Proof screen.
5. **Second, cheaper check:** a small set of leaks generated by **property tests** (random canaries through random transform chains up to the stated depth), which nobody hand-picked.

**(reviewer) Judgement and cheap improvements.** Steps 1 to 4 prevent *retro-fitting*, but not *shared assumptions*. The blind author receives the encoding matrix, and the matrix is the detector's specification, so 100% recall on its entries measures "the detector implements its spec". It does not measure "the detector catches leaks". The property tests have the same limit: the same author writes the generator and the detector. Five additions, all inside the existing catalogue day unless stated:

6. **Sealed hold-out (commit-reveal).** The blind author writes about 30% more entries in a separate file. Only its SHA-256 is committed with the catalogue PR; Markus keeps the file outside the repo until the detector is code-complete (end of day 9). It is then committed, its hash is checked in CI against the earlier commit, and it is scored **once**. Fixes found afterwards are allowed, but the Proof screen shows the first-scoring number. Cost: about 0.25 day, mostly the hash-check script. Implementer subagents never see the file, because it is not in the repo; keep it outside `C:\ClaudeProjects` too. **Precondition:** the demo vendors must *interpret* an entry's transform chain as data (step 3), not need bespoke code per entry. Otherwise the hold-out cannot run without new vendor code, which would leak its contents to the implementer. If the design cannot meet this, drop step 6 and say so.
7. **Out-of-matrix adversarial set.** The same dispatch also asks the author for 4 to 6 leaks that "a detector implementing this matrix would plausibly miss". They are scored and published, and not gated. This is the most honest number on the page, and probably not 100%.
8. **Different model.** The catalogue author runs on a different model from the detector implementer (for example Sonnet against Opus). This costs nothing and reduces shared blind spots; record which model wrote what.
9. **Order proof by ancestry, not dates.** Commit dates are author-set. AC1 checks that the catalogue commit is an **ancestor** of the first commit touching the detector folder (`git merge-base --is-ancestor`), and that the catalogue PR's GitHub merge time precedes the first detector PR's.
10. **The dispatch prompt and the schema are committed before the dispatch runs**, so the prompt cannot be edited after seeing the output.

### 5.3 Negative controls (proposal: at least 8)

Near-misses that must **not** produce a finding: a different email on the same domain; a hash of a different email; the SIN with one digit changed; a phone outside the canary's digits; the canary's FSA alone; an allowed flow (all canaries to the first-party API); a base64 blob that contains no canary; a vendor that redacts before sending (including the AI widget); a long random hex string; a canary sent to an allowed host on a different path. **(reviewer)** Add: the canary's SIN digits inside a longer digit run (a 13-digit timestamp containing them), which tests the digit-boundary rule; and the hash of the *un-normalised* email sent to an allowed host, which tests that the policy and not the matcher decides. Remove nothing.

### 5.4 Declared blind spots (proposal)

Entries marked `expected: miss`, run like the others, and shown on the Proof screen with one of three outcomes each **(decided 2026-12-18, replacing "known misses, verified missed")**: not exercised (nothing reached the vendor sink), missed as declared (reached, no finding), or caught although declared (reached, with a policy violation on the entry's host; listed by name, in neither recall nor the controls, and it does not fail the catalogue run). Declared: server-side forwarding; gzip-compressed body; hash of a whole payload; four nested reversible layers (over the depth limit); WebSocket frame; request from a service worker. **(reviewer)** Add: request from a Web Worker; `fetchLater()`; hash of a hash; LZString-compressed payload; base64 with MIME line breaks; **(decided 2026-12-18)** a request sent while the page unloads (`pagehide` or `visibilitychange` during navigation). Each costs one entry, not detector work. They are excluded from the recall denominator and listed with the reason. This keeps "100% recall" from meaning "100% of the cases we chose to be able to catch" without saying so.

### 5.5 Bars

- **Recall:** 100% of in-scope entries produce the expected finding (type, host, transform; offsets must point at the matched bytes).
- **False positives:** 0 findings on negative controls and 0 findings not explained by a catalogue entry across the whole demo run.
- Both computed by CI from the catalogue and the findings JSON; the build fails if either bar is missed.
- **(reviewer) Is "100% recall, 0 false positives" meaningful?** As a **gate**, yes: it is a regression test that the detector still does what it claims. As a **headline**, no: the leaks are planted, the blind spots are excluded from the denominator, and the false-positive controls are planted too, so both numbers are 100% and 0 by construction once the build is green. Publish instead (generated from the findings JSON, never typed):

  > In-matrix: 14/14 (plain 3/3 · encoded 4/4 · hashed 4/4 · structure 2/2 · transport 1/1) · Sealed hold-out, scored once: 5/6 · Out-of-matrix adversarial: 2/5 · Controls: 0 false positives in 10 · Noise test: 0 in 10,000 · Known misses: 9, verified missed. **(decided 2026-12-18)** The last item is replaced by the three outcomes in 5.4, for example "Declared blind spots: N missed as declared · N caught although declared (Web Worker) · N not exercised".

  The numbers are illustrative only. Gate on in-matrix recall, controls and the noise test; report the hold-out and out-of-matrix sets without gating them.

## 6. Demo app and mock vendors

- **What (proposal):** a fictional "pre-qualification" form (name, email, phone, SIN, postal code, income band) for a fictional lender, branded as obviously fictional on every page. A first-party API that accepts the submission. Five vendor scripts written for this project: analytics, ad pixel, session replay, error reporter, AI chat widget. Each vendor has a clean mode and leak modes, switched by catalogue entry id.
- **Locally and in CI:** one Node process serves the app, the first-party API and the five vendor endpoints on distinct hostnames (4.5); each vendor endpoint records what it received. Playwright runs the flows with the fixture. No outbound internet is needed; a test asserts that no request leaves the loopback hosts.
- **Hosted on GitHub Pages (no server):** the same form and vendor code built as a static site, with the transport swapped for an in-memory recorder (D13). Nothing leaves the page: a CSP in a `<meta>` tag (meta delivery is supported, [MDN CSP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy)) sets `connect-src 'none'`, which covers `fetch`, XHR, WebSocket, EventSource, `sendBeacon` and `<a ping>` ([MDN connect-src](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/connect-src)). **Image pixels are governed by `img-src`, not `connect-src`**, so the policy also needs `img-src 'self' data:`. GitHub Pages cannot set response headers (**unverified**; the Pages limits page does not mention them), so the meta tag is the only CSP route. **(reviewer)** Confirmed as far as community sources go: GitHub community discussion [#54257](https://github.com/orgs/community/discussions/54257) says Pages does not support custom headers, and other threads agree (search summary; there is no official GitHub statement either way). `connect-src` now also lists `fetchLater()` ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/connect-src), read directly). Image loads and form submissions are **not** covered by it.

**(reviewer) Full policy, not just two directives.** `default-src` is a fallback only for *fetch* directives. It does not cover `form-action` (navigation) or `base-uri` (document); see [MDN CSP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy), read directly. Proposed meta policy, placed as the first element in `<head>`:

```
default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:;
font-src 'self'; connect-src 'none'; worker-src 'self'; form-action 'none'; base-uri 'none'
```

Limits to state on the page: a meta-delivered policy applies only to content after the tag. `frame-ancestors`, `report-uri` and `sandbox` are not honoured in a meta tag (CSP specification; MDN's main page does not list this, so treat it as **unverified on MDN**). Top-level navigation (`location = 'https://…?email=…'`) cannot be blocked by CSP at all, because `navigate-to` was dropped and is absent from MDN's list. The zero-egress test (7.4) therefore also asserts that no navigation leaves the origin.
- **Consequence to design for:** with `connect-src 'none'`, the page cannot `fetch()` its own published findings JSON. Bundle the JSON into the build, or use `connect-src 'self'` on the Proof screen only (open, Q7). **(reviewer)** Bundle it. Q7 is answered below.

## 7. Dashboard requirements

### 7.1 Screens (consult, with proposal details)

**Screen 1, Leak Lab (home).** The form pre-filled with generated, editable canaries. On submit, the five vendors fire in "network simulated" mode. A flow graph (data types on one side, vendors on the other) lights up edges. Clicking an edge opens the request inspector: the request with matched bytes highlighted and the decoding chain shown step by step (`Canary.X7Q2@Example.Test` → trim/lowercase → sha256 → `ud[em]=…`). A leaky/clean toggle per vendor flips the verdict banner between FAIL and PASS. A policy panel shows the YAML (read-only in v1 unless the playground survives the cut line).

**(reviewer) Honesty of the simulation.** A page-simulated network is honest only if the viewer cannot mistake it for capture. Requirements:
- **The default view shows real captured bytes, not simulated ones.** On load, the Leak Lab shows the requests the fixture **captured in the published CI run**, from the bundled findings JSON. A label reads "Captured by Playwright in CI run #N on <date>", with a link to the run. Clicking the ad-pixel cell opens a request that really crossed a socket.
- **Simulate is a separate mode.** Editing the canaries or flipping a vendor switches to "Simulated in your browser: these requests were built by the same vendor code but not sent". The mode label stays visible next to the verdict banner, not in a tooltip.
- **Simulation equals capture, tested.** For each catalogue entry, the simulated request with the CI run's canaries substituted must equal the captured request from the findings JSON, byte for byte, apart from documented volatile fields (timestamps, request ids). About 0.25 day; it is what makes "same code" a tested claim rather than a promise.
- With the flow graph cut (section 3), "edge" in this section means a cell of the types × vendors matrix.

**Screen 2, Bring your own HAR.** Drag in a HAR, type your own canary values, get the same matrix and inspector, analysed in the browser (parsing in a Web Worker). Requirements: `connect-src 'none'`; nothing persisted (no storage, no IndexedDB; a test asserts it); a size cap (proposal: 50 MB, measured in the spike); advice to use throwaway values; a "HAR files contain secrets" warning; results on real traffic labelled **"candidate findings"**. Facts to state on the page: Chrome DevTools now exports a **sanitised** HAR by default that omits `Cookie`, `Set-Cookie` and `Authorization` headers, and a full export needs a setting ([Chromium commit](https://chromium.googlesource.com/devtools/devtools-frontend/+/acd96a60464188fbf7c4476ec883ec65bba3dfdf), via search summary); tokens in URLs and bodies can remain. Playwright can record HARs natively with `recordHar` (`path`, `content`, `mode`, `urlFilter`), written when the context closes ([Playwright Browser](https://playwright.dev/docs/api/class-browser)). **Unverified and to check in the spike:** whether Chrome's HAR export contains `sendBeacon` bodies, given the upstream bug in 4.5.

**(reviewer) If this screen survives the cut (section 3, cut 4):**
- **The sanitised-HAR claim is confirmed** in substance. The Chromium commit adds an off-by-default setting, "Allow to generate HAR with sensitive data". The default export drops `Cookie`, `Set-Cookie` and `Authorization`; tokens in URLs, bodies and custom headers remain. It shipped in about Chrome 130 per a vendor guide ([commit](https://chromium.googlesource.com/devtools/devtools-frontend/+/acd96a60464188fbf7c4476ec883ec65bba3dfdf), [Posit guide](https://docs.posit.co/troubleshooting/articles/capturing-a-har-file.html), via search summary). **Consequence:** a canary leaked in a `Cookie` header is invisible in a default Chrome HAR. The screen must say so next to the drop zone, not in the limits page.
- **Blob bodies are probably missing** from Chrome HARs (Chromium issue 41194733, search summary). Tell the user that a HAR from Firefox may contain them (**unverified**: one sentence from the spike).
- **Size: parse, then throw away the responses.** Request parts are scanned and response bodies are not (4.4), and responses are most of a HAR's bytes. After `JSON.parse` in the worker, keep only the request fields. Matching cost then scales with request bytes, so a 50 MB cap is likely fine for parsing; the parse time is still **unverified**, so measure it in the spike. Reject anything larger with a plain message.
- **Findings on real traffic** for phone, SIN and postal plain needles are labelled lower-confidence (4.3).

**Screen 3, Proof.** The scoreboard ("N of N in-scope leaks caught, 0 false positives across M negative controls, K known misses verified missed"; **decided 2026-12-18:** the last clause becomes the three blind-spot outcomes of 5.4), the catalogue table with each entry's commit date before the detector's first commit, and links to one real red CI run and one real green run with their job summaries and annotations.

### 7.2 What each reader gets

- **Hiring manager, 60 seconds, no scrolling on a 1366×768 laptop:** one sentence generated from the findings JSON (illustration only, not a target: "A Playwright gate that caught N of N planted leaks, including SHA-256-hashed emails, with 0 false positives across M controls"); the Leak Lab with one click to FAIL and one click to PASS; a link to the recording; one line naming what it is not ("browser-side only; server-side forwarding is out of reach").
- **Engineer, 10 minutes:** the inspector's decoding chain on any edge; the policy file; the catalogue and its commit dates; the red and green CI runs; the matching rules and limits; prior art with links; a HAR of their own.

**(reviewer) Making both testable:**
- **60 seconds:** a Playwright test at a **1366×650** viewport asserts that the headline sentence, the FAIL/PASS control, the recording link and the "browser-side only" line all have bounding boxes inside the viewport, with no scrolling. 650 rather than 768 allows for browser chrome on a 1366×768 laptop; the exact chrome height is **unverified**, so 650 is a deliberately conservative guess. It also asserts that one click on the control flips the banner text. The cold-read human check (8.2) confirms what the test cannot: that the sentence is understood.
- **10 minutes:** a Playwright test asserts that each of the following is reachable from the home page in **at most 2 clicks**, and that each external link returns a non-error status in a scheduled CI job (not on PRs, to avoid flakiness): the policy file, the catalogue table, the red run, the green run, the matching rules, the limits, the prior-art links, and the capture matrix (4.5). "A HAR of their own" drops out if cut 4 is taken.

### 7.3 Published findings JSON (proposal; versioned, schema-validated in CI)

```mermaid
erDiagram
  RUN ||--o{ REQUEST : captures
  RUN ||--o{ CANARY : plants
  REQUEST ||--o{ FINDING : yields
  FINDING }o--|| CANARY : "matches"
  FINDING }o--o| POLICY_RULE : "violates (null = allowed)"
  RUN ||--o{ CATALOGUE_RESULT : scores
  RUN {
    string schema_version
    string run_id
    string git_sha
    string detector_version
    string policy_hash
    string browser
    datetime started_at
    string ci_run_url
  }
  CANARY {
    string type "email | phone | sin | postal | name"
    string value
    json normalised_forms
  }
  REQUEST {
    string id
    string host
    string method
    string url
    json headers
    string body_text
    string initiator "fetch | beacon | xhr | image | other"
  }
  FINDING {
    string request_id
    string part "path | query | header | body"
    string part_key
    json decode_chain
    int raw_start
    int raw_end
    int decoded_start
    int decoded_end
    string transform
    string location "plain | prompt"
  }
  POLICY_RULE {
    string host
    string category
    json allow
  }
  CATALOGUE_RESULT {
    string entry_id
    string kind "leak | control | blind_spot"
    string expected
    string actual
    string result "pass | fail"
  }
```

### 7.4 Tests the dashboard must have (proposal)

- **Rendered numbers equal the JSON (retro lesson: assert the viewer-visible quantity).** Playwright DOM tests read the numbers as rendered on the Proof screen and the Leak Lab banner and compare them with values computed from the committed findings JSON. Not component props, not intermediate state.
- **Zero-egress test.** Load the built site, run the Leak Lab with every vendor leaky, upload a fixture HAR; assert via `page.on('request')` that every request goes to the site's own origin for static assets, that no request reaches any vendor host, and that the CSP meta tag is present before any script. **(reviewer)** Strengthen it, at about 0.25 day: (1) also run it against a **test-only build with the CSP meta tag removed**, so the test proves the code makes no egress and the CSP is only the backstop; with CSP on, a blocked request may never surface as a request event, and the test would pass vacuously. (2) Count `securitypolicyviolation` events in the page and expect 0 in the normal build. (3) Assert that no navigation leaves the origin (`page.on('framenavigated')`). (4) Assert the meta policy string equals the one in section 6 exactly.
- **Browser-versus-Node differential test.** Run the whole catalogue through the core in Node (Vitest) and in Chromium (the bundled core via `page.evaluate`) and assert byte-identical findings JSON, offsets included. Node exposes WebCrypto as `globalThis.crypto.subtle` (minimum Node version **unverified**; pin it). **(reviewer)** If D4 moves to `@noble/hashes` for all hashes, the WebCrypto question disappears. Current Node docs say the `crypto` global is no longer behind `--experimental-global-webcrypto` ([Node globals](https://nodejs.org/api/globals.html), via search summary). Pin the current active LTS in `.nvmrc` and CI either way. Sort findings deterministically before comparing.
- **Nothing persisted** on screen 2 (storage, IndexedDB and Cache Storage empty after an analysis).
- Keyboard path through the Leak Lab (submit, choose an edge, open the inspector).

### 7.5 60-second demo script (proposal; the recording follows it)

1. (0–10 s) "This is a fictional loan pre-qualification form. These values are canaries, generated for this run." Show the pre-filled form.
2. (10–25 s) Submit. Five vendors fire; the ad-pixel edge turns red. Banner: FAIL.
3. (25–40 s) Click the edge. The inspector highlights `ud[em]=…` and walks the chain: typed email → trim and lowercase → SHA-256 → the bytes in the request. "A plain-text check would pass this."
4. (40–50 s) Flip the ad pixel to clean. Banner: PASS. Open the Proof screen: the scoreboard and the red and green CI runs.
5. (50–60 s) "Browser-side only; server-side forwarding is out of reach. Blacklight and playwright-privacy-guard did parts of this first; links on the page."

**(reviewer)** With the flow graph cut, "edge" in steps 2 and 3 means the ad-pixel cell of the matrix. Step 3 should say "captured in CI" while the label is on screen (7.1). Step 5's line should also name Leaky Forms, the closest technical precedent (section 10).

## 8. Acceptance, human checks and freeze

### 8.1 Acceptance criteria for v1 (proposal)

| # | Criterion | Verified by |
|---|---|---|
| AC1 | Catalogue has at least 12 in-scope leaks, at least 8 negative controls and the declared blind spots; its first commit predates the first commit under the detector's source folder | CI script comparing `git log` dates |
| AC2 | Recall 100% on in-scope entries; 0 false positives on controls and across the demo run; every blind spot verified missed **(decided 2026-12-18: every declared blind spot gets one of three outcomes, not exercised, missed as declared or caught although declared, and none of them fails the run)** | CI catalogue job |
| AC3 | Normalisers reproduce every vendor example quoted in section 4.1 | Unit tests |
| AC4 | Property tests: random canaries through random transform chains up to depth 3 are all found; chains of depth 4 are reported as not found | Unit tests (fast-check or similar) |
| AC5 | Capture completeness: every request a mock vendor logged was captured by the fixture, beacon bodies included | Playwright test |
| AC6 | Invalid policy files fail with exit code 2 and a message naming the bad key | Unit tests |
| AC7 | A PR that turns on one leak goes red, with an annotation naming host, type and transform, and a job summary table; the fix PR goes green. Both run links in the README | Two real Actions runs |
| AC8 | Browser-versus-Node differential test passes | CI |
| AC9 | Zero-egress and nothing-persisted tests pass against the built site | CI |
| AC10 | Every number on the Proof screen and the Leak Lab banner equals the value computed from the findings JSON | Playwright DOM tests |
| AC11 | README first screen: what it is, the headline, recording link, local run in at most 3 PowerShell commands, prior art (Blacklight, TrackHAR, playwright-privacy-guard, Leaky Forms) and limits | Human read |
| AC12 | Recording, 60 to 90 seconds: Leak Lab FAIL to PASS, one inspector chain, the red and green CI runs | Human check |

**(reviewer) Amendments to the table above** (the author's rows are kept; these override where they conflict):

- **AC1:** replace "comparing `git log` dates" with "the catalogue commit is an ancestor of the first commit under the detector folder (`git merge-base --is-ancestor`), and the catalogue PR merged before the first detector PR (GitHub API merge times)". Dates are author-set and prove nothing.
- **AC2:** "offsets must point at the matched bytes" becomes "the raw span contains the outermost encoded token, and the innermost decoded span equals the needle" (4.3). Add: **0 findings in the synthetic noise test**.
- **AC2 (decided 2026-12-18):** "every blind spot verified missed" is replaced by the three outcomes of 5.4. Nothing else in AC2 changes.
- **AC4 is not testable as written.** A random depth-4 chain that includes a no-op layer (URL-encoding a string with no special characters is the identity) is really depth 3 and *will* be found, so the test would fail by chance. Change it to: random chains of depth ≤ 3 are all found. "Depth 4 not found" is asserted only for the fixed catalogue blind-spot entry, whose four layers are all non-identity.
- **AC5:** compare **body bytes** (or their SHA-256), not just request presence, between the vendor sink and the fixture, for every body type in the spike matrix.
- **AC9:** includes the no-CSP build, the violation count and the no-navigation assertion (7.4).

| # | Criterion | Verified by |
|---|---|---|
| AC13 (reviewer) | Sealed hold-out: the revealed file's SHA-256 equals the hash committed with the catalogue; its first scoring is recorded and shown on the Proof screen | CI script plus a Proof DOM test |
| AC14 (reviewer) | The 60-second elements are inside a 1366×650 viewport without scrolling; the 10-minute items are each reachable in ≤ 2 clicks (7.2) | Playwright tests |
| AC15 (reviewer) | For each catalogue entry, the simulated request equals the captured request apart from documented volatile fields (7.1) | Playwright test |
| AC16 (reviewer) | `docs/spikes/capture-matrix.md` exists, with every cell filled from a run, not from documentation | Human read, plus a link from the Proof screen |
| AC17 (reviewer) | `v2-ideas.md` exists, and the freeze line (8.3) is recorded in the README on the freeze date | Human read |

### 8.2 Human-only checks for Markus (batch them)

1. Read the README limits and prior-art section for honesty.
2. One cold 60-second read of the site, plus one on a phone.
3. Record, or approve, the recording against the demo script.
4. Export one HAR from his own Chrome on a site of his choice, with throwaway values, and confirm screen 2 handles it without network activity (DevTools open).
5. Confirm the catalogue commit predates the detector before the headline is published.
6. **(reviewer)** Hold the sealed hold-out file outside `C:\ClaudeProjects` from day 1 until the reveal at the end of day 9, then commit it. This takes about 5 minutes and is the only check here that cannot be automated or delegated.
7. **(reviewer)** Run AC11's "at most 3 PowerShell commands" on a fresh clone. Only a human on Windows can verify it.

**(reviewer)** On item 4: use a HAR from **his own** site (`markusluisflores.github.io`) or from the Canary Run demo itself, not a third-party site. That stays inside the "no scanning of other people's sites" rule (`CLAUDE.md`). Drop item 4 if cut 4 is taken.

### 8.3 Calendar and freeze date (proposal)

- **Contradiction to resolve:** the brief says 14 calendar days from Monday 2026-12-14 "including Dec 24 to 26 and Jan 1". Fourteen calendar days from Dec 14 end on **Sunday 2026-12-27**, so Jan 1 is not inside them.
- **Option A (recommended): 14 calendar days, Dec 14 to Dec 27.** With Dec 24 to 26 off, that is **11 working days** if weekends count (Dec 14 to 23, and Dec 27), 7 if they do not. **Freeze: Sunday 2026-12-27.** Code-complete target Wednesday 2026-12-23; Dec 27 is for the recording, README and human checks only.
- **Option B: 14 working days**, weekends counted, Dec 24 to 26 and Jan 1 off: Dec 14 to 23 (10) plus Dec 27 to 30 (4); **freeze Wednesday 2026-12-30.**
- Markus decides, and says whether weekends count (Q1).

**(reviewer) Recomputed calendar.** 2026-12-14 is a Monday (checked: 1 January 2026 was a Thursday, and 14 December is day 348). So 24 December is a Thursday, 26 December a Saturday, and 27 December a Sunday.
- **Option A, weekends counted:** 14 to 23 December (10 days) plus 27 December = **11 days**. Correct as stated.
- **Option A, weekends not counted:** 14 to 18 and 21 to 23 December = **8 days, not 7**; 27 December is a Sunday. (Correction.)
- **Option B ends Wednesday 2026-12-30, which is 17 calendar days.** That breaks D2's "at most two weeks" (user). I flag it rather than strike it: it is the author's proposal, and Markus may choose to override his own cap, but then the overrun should be recorded as a decision, not a calendar option.
- **Single recommended freeze: Sunday 2026-12-27.** Code complete by the end of Wednesday 2026-12-23; 27 December is for the README, recording, hold-out reveal follow-ups and human checks only. If weekends do not count (8 days), v1 is the gate plus the Proof screen plus a minimal Leak Lab (matrix and text chain), and cuts 4 to 7 are all taken on day 1. **Cut scope; do not move the date.**
- **The design phase is not in the window.** The global workflow requires the docs branch (seed, design, plan) to be merged before the implementation branch exists. Either it is done on 12 and 13 December, before the window, or it takes day 1 and everything moves up a cut. Q1 asks which.
- **`v2-ideas.md` rule:** from day 1, any idea not in AC1 to AC12 (**(reviewer)** AC17 once the amendments are approved) goes in `v2-ideas.md` with a date and who raised it. After the freeze, only logged defects in shipped v1 behaviour may be fixed; everything else waits for a recorded decision that names the extra time. At the freeze, record in the README whether any post-v1 work is inside the budget (Codebase City retro action item).

## 9. Day-by-day estimate

The consult's plan (D1 catalogue, D2-3 detector, D4 fixture and demo app, D5 policy and CI gate, D6 catalogue run, D7 Leak Lab, D8 inspector chain, D9 BYO HAR, D10 tests and README) is the right order but **under-counts by 2 to 4 days**. It has no bootstrap day, no capture spike, no time for review rounds (the Codebase City retro shows Standard-tier review rounds are not free), no findings JSON schema or Pages deploy, and it puts tests last, which leaves the differential and zero-egress tests to the day the README is due.

| Day (Option A dates) | Work | Days (range) |
|---|---|---|
| D1 Mon 12-14 | `new-project` bootstrap, repo, CI skeleton, Pages deploy of an empty site; blind catalogue dispatch and catalogue PR | 1–1.5 |
| D2 Tue 12-15 | **Capture spike** (beacon bodies, `*.localhost`, init-script recorder, Chrome HAR beacon bodies, HAR size); demo app skeleton with first-party API | 1 |
| D3–D4 Wed–Thu | Detector core: normalisers, decoders, hash needles, matcher, offsets, decode chains; unit and property tests | 2–3 |
| D5 Fri 12-18 | Policy schema and evaluator; JSON, JUnit, job summary, annotations; exit codes | 1–1.5 |
| D6 Sat 12-19 | Five mock vendors with leak toggles from the catalogue; Playwright fixture; capture-completeness test | 1–1.5 |
| D7 Sun 12-20 | Catalogue run green on CI; real red and green PR runs; findings JSON schema | 0.5–1 |
| D8 Mon 12-21 | Leak Lab: form, simulated transport, CSP, static flow graph, verdict toggle | 1–1.5 |
| D9 Tue 12-22 | Inspector with highlighting and decoding chain; Proof screen; DOM number tests; differential and zero-egress tests | 1–1.5 |
| D10 Wed 12-23 | Bring-your-own-HAR (worker, cap, warnings, nothing-persisted test) | 1 |
| — Dec 24–26 | Off | — |
| D11 Sun 12-27 | README, recording, docs sync, human checks, freeze | 0.5–1 |
| | **Total** | **11–14.5** |

**(reviewer) Arithmetic:** the column sums to **10 to 14.5**, not 11 to 14.5.

**Reading it:** the low end fits Option A's 11 working days exactly, with no slack; the high end needs Option B or the cut line. Plan as if cuts 1 and 2 (playground, animation) are taken from the start: neither is in the day table above, which is how it reaches 11 at the low end. If D7 slips past Monday 12-21, take cut 3 and start cut 4. **What it displaces:** Spike Watch (R3.1), the option that closes the Python, AWS and ML gaps; and the December holidays if Option B is chosen.

### (reviewer) Re-estimate, component by component

The author's table under-counts three things: the vendor and fixture work (five realistic vendors, the fixture with a wrapper and the completeness test are more than 1 to 1.5 days together), the dashboard tests (folded into a UI day), and review rounds. Standard tier means per-task two-stage review plus a `reviewer` agent, and the Codebase City retro shows several rounds per PR are normal. Estimates are mine and unvalidated.

| Component | Days (range) |
|---|---|
| Design brainstorm, design doc, plan, docs PR merged (only if not done on 12 and 13 December) | 0.5–1.5 |
| `new-project` bootstrap, CI skeleton, empty Pages deploy | 0.5–1 |
| Blind catalogue dispatch (main set, hold-out, out-of-matrix) and catalogue PR | 0.5 |
| Capture spike and capture matrix | 0.5–1 |
| Detector: normalisers 0.5, tokeniser and decoders 0.5–1, hash needles 0.25, matcher, spans and chains 0.5–1, property and noise tests 0.5 | 2.25–3.25 |
| Policy schema, evaluator, exit codes; JSON, summary and annotation reporters | 1–1.5 |
| Demo app, five vendors interpreting catalogue entries, fixture with wrapper, completeness test | 1.5–2.5 |
| Catalogue green on CI, real red and green PRs, findings JSON schema | 0.5–1 |
| Leak Lab (form, matrix, captured and simulated modes, CSP), inspector with text chain, Proof screen | 2–3 |
| Dashboard tests: DOM numbers, zero-egress (both builds), differential, simulation equals capture, viewport and reachability | 0.75–1 |
| Bring-your-own-HAR | 1–1.5 |
| README, recording, hold-out reveal, human checks | 0.5–1 |
| Review and fix rounds (about 10–15% on top) | 1–2 |
| **Total as scoped, with the design inside the window** (the flow graph and JUnit are already excluded above) | **12.5–20.75** |
| **Minus Bring-your-own-HAR, with the design done on 12–13 December** | **11–17.75** |

**Reading it:** even with the day-1 cuts, only the low end fits 11 days. Plan on **taking cuts 5 to 7 when their triggers fire, not as a last resort**, and treat 27 December as fixed. What I would drop first, in order: Bring-your-own-HAR (largest unverified risk and smallest proof value); the flow graph (a matrix table carries the same information); JUnit; the AI-prompt label; the step-through inspector. Never the capture matrix, the hold-out or the gate.

## 10. Prior art and differentiation

**(market-research)** This section holds the **technical** prior art (what each tool matches and how) and the claim wording. The wider market scan (54 tool entries in seven categories, prices, licences, maintenance, a comparison matrix and a verdict per tool) is in **section 10a**. Rows below are not repeated there; 10a points back to them.

| Tool | What it does (as documented) | Overlap | Source |
|---|---|---|---|
| **Blacklight** (The Markup) | Types fixed test values into every input of a public page, **never clicks submit**, and checks traffic for the raw values and their base64, MD5, SHA-256 and SHA-512 forms. States it cannot determine intent | Typed canaries and hashed matching exist. Not inside your own authenticated flows; no submit; no normalisation stated; no policy; not a PR gate. Collector code is GPL-3.0. **(reviewer) Confirmed in source** (`src/inspectors/key-logging.ts` and `src/helpers/utils.ts`, read directly): it searches **only POST bodies** (`request.postData()`), not URLs or headers; it does no decoding; matching is a case-sensitive substring test; hashes are lowercase hex with **no normalisation**. So an image-pixel GET carrying `ud[em]=` is outside its key-logging check. The licence file is 35 KB, consistent with GPL-3.0; its text was not read | [Methodology](https://themarkup.org/blacklight/2020/09/22/how-we-built-a-real-time-privacy-inspector), [blacklight-collector](https://github.com/the-markup/blacklight-collector) |
| **TrackHAR** (tweasel) | Detects tracking data in HAR files with per-endpoint adapters, plus "indicator matching" of honey values in plain, base64 and URL-encoded form in headers, path and body; errs on matching too little; CC0 | Honey-value matching in HARs exists. No hashes documented; no policy gate | [README](https://raw.githubusercontent.com/tweaselORG/TrackHAR/HEAD/README.md), [npm](https://www.npmjs.com/package/trackhar) |
| **playwright-privacy-guard** (new find, 2026-12-11) | A Playwright fixture with 15 rules (third-party requests, cookies, storage, CSP, forms, and `leaks`), allowlists by host, a `GITHUB_STEP_SUMMARY` table, JSON/HTML reports, baselines; MIT; 0 stars; npm publication **unverified**. **(reviewer) Now verified:** on npm as `playwright-privacy-guard` 0.4.0, created and last modified 2026-10-28 ([registry](https://registry.npmjs.org/playwright-privacy-guard)); 24 commits; it also ships a CLI that scans public URLs. It reads bodies with `request.postData()` (truncated at 20,000 characters), so Blob bodies are likely invisible to it on Chromium (4.5, inferred). Its `watch` list accepts arbitrary strings, so **a user who knows the transform can add `sha256(lowercase(email))` as a watched string by hand**. That narrows the hash edge to "generates and explains every normalised, encoded and hashed variant automatically". Its `leaks` rule matches watched strings or regexes case-insensitively in the raw URL, the URL decoded once, the body and the `Referer`; **no base64, hash or normalisation** (read in `src/rules.ts`) | **The closest prior art, and a stronger objection than Blacklight**: a Playwright privacy fixture with a CI summary already exists. Canary Run's remaining edge is the encoding and hash matrix over normalised forms, per-data-type policy, the AI-prompt location, and the measured catalogue | [GitHub](https://github.com/leonkrix/playwright-privacy-guard), [rules.ts](https://raw.githubusercontent.com/leonkrix/playwright-privacy-guard/main/src/rules.ts) |
| **Leaky Forms** (Senol, Acar, Humbert, Zuiderveen Borgesius, USENIX Security 2022) | Crawled the top 100k sites; email sent to tracking domains before submission on 1,844 sites (EU crawl) and 2,950 (US crawl); leak detector searches for the email "including encodings and hashes", extended from Englehardt et al.; LeakInspector extension blocks such requests | The research method this project packages for CI. Exact encodings **unverified**. **(reviewer)** Now verified from the detector source; see the `LeakDetector.py` row below | [USENIX](https://www.usenix.org/conference/usenixsecurity22/presentation/senol), [repo](https://github.com/asumansenol/leaky-forms) |
| **Englehardt, Han, Narayanan, PoPETs 2018** | Email-tracking study on OpenWPM; argues hashing gives little protection | Origin of the encoded-leak detection method; whether it chains encodings is **unverified** (PDF not readable this session) | [PoPETs](https://petsymposium.org/popets/2018/popets-2018-0006.php) |
| **OpenWPM** (Princeton, now Mozilla) | Large-scale web privacy measurement crawler with HTTP and JavaScript instrumentation | Crawler for research, not a PR gate | [CITP post](https://blog.citp.princeton.edu/2019/04/12/citps-openwpm-privacy-measurement-tool-moves-to-mozilla) |
| **Webbkoll** | Online and self-hostable single-page checker (HTTPS, headers, cookies, third-party requests) using Puppeteer and Chromium | Public-page audit; no canaries | [About](https://webbkoll.dataskydd.net/en/about), [code](https://codeberg.org/dataskydd.net/webbkoll) |
| **Trackingplan** | Commercial monitoring of analytics and marketing hits for PII, consent and unapproved vendors across web, app and server-side | Production monitoring, paid; hashed-email detection not confirmed | [Docs](https://www.trackingplan.com/docs/data-privacy-monitoring) |
| **Pixel Auditor** (several extensions share the name) | Browser extensions inspecting marketing pixels for PII; one listing claims it flags SHA-256/SHA-1 identifiers (third-party aggregator only) | Manual, in-browser debugging; not CI | [Chrome Web Store](https://chromewebstore.google.com/detail/pixel-auditor/eclgcapbbmjdgialkpcikjficpahmidd) |
| **(reviewer) Leaky Forms `LeakDetector.py`** (the detector code, not the paper) | Python, "based on code from" Englehardt et al. 2018 and no licence stated. It precomputes a pool of 18 hashes (MD5, SHA-1/224/256/384/512, SHA-3, MurmurHash3, RIPEMD-160, Whirlpool, a salted SHA-256) and encodings (base16/32/58/64, URL-encoding, deflate, zlib, gzip, JSON, LZString, a custom map, and others), **applied in chains**: two hash layers and two or three encoding layers by default. It splits URL, path, query, `Referer`, `Cookie` and POST bodies on delimiters, **recursively decodes tokens up to 3 layers**, and adds lowercase and uppercase variants. No per-field normalisation (phone, postal), no policy, no gate, offline over crawl data | **Chained encode-and-decode matching with hashes is a 2018 to 2022 research technique, and it is broader than Canary Run's matrix** (compression, more hashes, hash-of-hash). Canary Run must not claim the detection method as its edge | [LeakDetector.py](https://raw.githubusercontent.com/leaky-forms/leaky-forms/main/leak-detector/LeakDetector.py) (read directly 2026-12-11) |
| **(reviewer) Static data-flow scanners** (HoundDog.ai, Bearer CLI) | Scan source code for sensitive data flowing to third parties, logs and AI integrations; run in CI. HoundDog's free CLI covers Python and JS/TS per the vendor | A different method (static rather than runtime) for the same PR-gate question. Worth one README line: static scanners see flows that are never exercised; Canary Run sees the bytes that are actually sent, including from vendor scripts the repo does not contain | [Bearer docs](https://docs.bearer.com/), [SD Times on HoundDog](https://sdtimes.com/hounddog-ai-launches-industrys-first-privacy-by-design-code-scanner-for-ai-applications/) (search summaries; vendor claims unverified) |
| **(reviewer) Commercial tag governance** (ObservePoint, Feroot) | ObservePoint crawls, including authenticated pages, captures every network request and matches PII with regex patterns. Feroot reports "PII sent to a third party" and runs consent checks | Production auditing, paid. **Neither documents hashed-value detection** (searched 2026-12-11); a regex for email cannot match a SHA-256 | [ObservePoint PII detection](https://help.observepoint.com/en/articles/9647497-pii-detection), [Feroot privacy assessment](https://feroot.com/privacy-assessment/) (search summaries) |
| **(reviewer) OWASP ZAP rule 10062, "PII Disclosure"** | Passive rule that finds credit card numbers in **responses** | Response-side and pattern-based; no overlap beyond the name. CASA (Google's app assessment) was checked and is not relevant | [ZAP alert 10062](https://www.zaproxy.org/docs/alerts/10062/) (search summary) |
| **(reviewer) Lighthouse and Chrome DevTools** | No canary or PII matching found in either; DevTools' only privacy-adjacent facts here are the sanitised HAR and the Blob-body gap | None; not assessed beyond that | (not checked in depth) |
| **HAR analysers** (Google's HAR analyser, scrape.do and others) | View and filter HAR files; some sanitise | No canary matching found | [example](https://scrape.do/tools/har-analyzer/); not assessed |
| Ad-hoc repos | A canary-leak fixture in one project's PR; a privacy acceptance suite with a local analytics sink; an open issue proposing the same | Shows the pattern is wanted and that people build it by hand | [filetool PR #278](https://github.com/mauricelam/filetool/pull/278), [nathanpaynedotcom PR #1251](https://github.com/nathanjohnpayne/nathanpaynedotcom/pull/1251) |

**The honest edge (proposal, to state on the site and in the README):** runs inside the owner's own end-to-end flows where the form is actually submitted; matches **normalised** variants (trim and lowercase before SHA-256, as Meta specifies, plus phone and postal forms), not just the typed string; decodes nested layers, including base64 blobs that contain the value at any offset; enforces a **per-data-type, per-host** policy; gates PRs; checks prompts sent to AI vendors; and publishes a measured catalogue with blind spots. Every element exists somewhere; the combination, measured, is the claim. Link Blacklight and playwright-privacy-guard on the home page.

~~(the paragraph above, as the public claim)~~ **(reviewer) Replacement claim.** "Decodes nested layers, including base64 blobs that contain the value at any offset" is no longer an edge: Leaky Forms' detector has done recursive decoding with hash and encoding chains since 2022, and over a broader set than ours. The public wording should be:

> **Canary Run is a Playwright PR gate for your own app's end-to-end flows.** It plants canary personal data and fails the build when any of it reaches a host your policy file does not allow it to reach. That includes vendor-normalised forms (trim and lowercase before SHA-256, E.164 phones, Meta's postal form) and base64, URL or JSON wrappings. Each finding shows the exact bytes and the decoding chain. Its matching follows published research detectors (Englehardt et al. 2018; Leaky Forms 2022), which cover more encodings than it does. What it adds is the packaging: per-data-type, per-host policy as code; capture that does not lose `Blob` request bodies in Chromium *(publish this clause only if the day-2 spike and AC5 prove it)*; and a published, pre-registered catalogue with recall by category and its known misses.

**README limits section (reviewer, required wording, short):**
- Browser-side only. Server-side forwarding, including server-side tagging, is invisible to it.
- It finds values **it planted**, not arbitrary personal data. A green run means "none of these canaries, in these forms, reached a disallowed host in these flows", nothing more.
- Encodings it does not decode (list them: gzip and other compression, hash-of-hash, LZString, base32 and base58, custom encodings, more than 3 layers), and transports it does not see (WebSocket frames, service worker, Web Worker, `fetchLater()`).
- Short plain needles (phone, SIN, postal code) can match by chance in real traffic, so findings on real HARs are candidates.
- Not legal advice, and not a compliance certificate.

**Is it still worth two weeks? (reviewer)** Yes, but only as an SDET and privacy-engineering piece, and for a narrower reason than the seed gives. The capture matrix (which body types Playwright, CDP, HAR and Firefox actually expose) plus a gate that fails loudly when capture is incomplete is a concrete, checkable engineering contribution. A Playwright user hits the Blob gap today, and neither playwright-privacy-guard nor Blacklight addresses it. Without that, the project is a well-presented repackaging of a 2018 technique. The weak point remains section 1's honest value: no resume gap is closed.

**Objection 1: "Server-side tagging bypasses this."** True. Google's server-side tagging puts a first-party endpoint between the browser and the vendors ([Google](https://developers.google.com/tag-platform/learn/sst-fundamentals/2-what-is-sst)), so the browser sees a clean first-party request. Answer: Canary Run is a browser-side gate and says so; the first-party API is in the policy as allowed, and the blind-spot list includes server-side forwarding. The fix for that layer is a server-side test (out of scope), and the canary method carries over: plant the value, watch the server container's outbound calls.

**Objection 2: "Blacklight already does this."** Partly. Blacklight scans public pages, types into inputs without submitting, and checks four encodings of the raw value. Canary Run runs authenticated flows to submission, normalises before hashing, finds values inside encoded blobs, enforces a policy and fails a PR. Different job: audit a stranger's site vs. gate your own code. **(reviewer)** Correction: Blacklight's key-logging check reads POST bodies only and does no normalisation (source read), so "four encodings of the raw value, in POST bodies" is the accurate wording.

**Objection 4 (reviewer): "Leaky Forms' detector already decodes chains, so what's new?"** Nothing in the matching method, and the README says so. What is new: it runs as a PR gate on your own flows, with a per-type, per-host policy; it uses vendor-specific normalised forms, which the research detector does not (it only adds case variants); it closes Playwright's Blob-body capture gap with a completeness check; and it publishes a catalogue with a sealed hold-out.

**Objection 3 (new): "playwright-privacy-guard already does this."** It does the fixture, the allowlist and the job summary. Its leak check is plain or regex on the raw and once-decoded URL and the body, so `sha256(lowercase(email))` to a pixel passes it. **(reviewer)** That holds only unless the user adds that exact hash to `watch` by hand, which the tool allows. Say "it does not generate normalised, encoded or hashed variants", not "it cannot catch hashes". Canary Run's detector could be offered upstream as a matcher (v2 idea); say this in the README rather than be caught not knowing it.

## 10a. Market research: existing tools and how Canary Run differs (market-research)

Everything in this section is **(market-research)**: added 2026-12-11 by a fresh Opus 5.5 subagent, after the reviewer pass. It overturns no **(user)** decision and no **(reviewer)** change. It is evidence for Markus's decision on D1/R1, not a decision.

### 10a.1 Method and date

- **Date:** 2026-12-11. Nothing was installed or run; every cell comes from a README, doc page, pricing page, registry entry or source file, or from a search-engine summary of one. The basis is marked per row: **read** (page fetched and read), **API** (GitHub or Codeberg REST API: stars, last push, licence, archived flag, fetched 2026-12-11), **summary** (search-engine summary only), or **section 10** (read by the earlier reviewer).
- **Queries (web search):** Playwright PII leak detection with canary or hashed email; Cypress plugin for PII sent to third-party analytics; mitmproxy addon PII detection in tests; Trackingplan pricing, PII and regression testing; Datadog Sensitive Data Scanner and RUM pricing; HoundDog.ai pricing; Bearer CLI licence; Privado open-source scanner; Ethyca Fides privacy-as-code CI; ObservePoint and Feroot pricing; c/side, Reflectiz and Jscrambler; Cookiebot, CookieYes and Osano pricing; OneTrust cookie scanner; Tealium PII detection; Segment Protocols pricing; Nightfall browser DLP; Ghostery enterprise and WhoTracks.me; DuckDuckGo Tracker Radar Collector; Exodus Privacy; tweasel and cyanoacrylate; LeakInspector; PrivacyScore and PrivacyCheck; AppCensus; Google Checks; LiteLLM with Presidio, LLM Guard, Cloudflare AI Gateway DLP; semgrep PII rules; OPC investigations of tracking pixels; FTC GoodRx and BetterHelp; and a name-collision search for "canary run".
- **Pages read directly:** Trackingplan pricing and data-privacy-monitoring docs; ObservePoint PII-detection help article; LiteLLM Presidio guardrail docs; arXiv 2605.06305; the DataSentry Chrome Web Store listing; the FTC technical post on GoodRx and BetterHelp; OPC finding PIPEDA-2023-001 (Home Depot). GitHub API for 13 repos and the Codeberg API for Webbkoll.
- **Found:** **54 tool entries** in 10a.2 (a few group two closely related tools, such as the Leaky Forms crawler and its detector), of which 10 are in the comparison matrix. One more academic crawler is listed with "unverified" detail. **Coverage is not exhaustive.** Search engines under-index small GitHub repos (playwright-privacy-guard was found by the earlier pass, not by search), so more one-person Playwright or Cypress fixtures probably exist. Several mainstream products (OneTrust, Tealium, Segment, Feroot) publish no prices.

### 10a.2 Landscape map

Prices are list prices as published, or third-party estimates where marked. Currency as the source states it.

**(a) Public-site and app privacy scanners.** Audit someone's live site or app from outside. None plants data in your own authenticated flows.

| Tool | What it does | Price, licence, status | Basis |
|---|---|---|---|
| Blacklight (The Markup) | See section 10. Online scanner plus GPL-3.0 collector | Free. Collector: 246 stars, last push 2026-09-03 | API; section 10 |
| Webbkoll (dataskydd.net) | See section 10 | Free. **Codeberg repo archived 2025-04-25**; whether the hosted service still runs is unverified | API |
| PrivacyScore / `privacyscanner` | Academic scanner portal (2017) for tracking, HTTPS and security headers, with site rankings | GPL-3.0 or later; current status unverified (sources from 2017) | summary ([arXiv 1705.05139](https://arxiv.org/abs/1705.05139v3)) |
| Exodus Privacy | Static analysis of Android APKs for known tracker signatures; **does not inspect traffic** | Free; AGPL-3.0; 829 stars, last push 2026-09-13 | API; summary ([F-Droid](https://f-droid.org/ko/2021/02/22/exodus-etip-canonical-database-for-tracking-trackers.html)) |
| Google Checks | Mobile app compliance: privacy policy, permissions and network traffic, for Play's Data safety form; mentions CI/CD plugin integrations | Essentials plan free per the pricing page; Premium waitlist (summary, [Checks pricing](https://checks.google.com/pricing)) | summary |
| AppCensus | Mobile app dynamic analysis with instrumented devices, including TLS payloads | No published price | summary ([AppCensus](https://www.appcensus.io/)) |
| Cookiebot | Consent platform with a cookie and tracker scanner | Priced by subpages; one comparison puts a 1,000-page site at $43/month (third-party, [ToolRadar](https://toolradar.com/guides/cookie-consent-pricing-compared)) | summary |
| CookieYes | Consent platform with a cookie scanner | Priced by pageviews; €9 to €50/month per its own blog ([CookieYes](https://www.cookieyes.com/blog/cookiebot-vs-osano/)) | summary |
| OneTrust | Scanner finds first- and third-party cookies, tags, pixels, beacons, forms and storage, up to 15,000 pages | Quote only; third-party estimates $10,000 to $100,000+ a year ([Consently review](https://consently.net/blog/onetrust-review), unverified) | summary ([OneTrust KB](https://my.onetrust.com/articles/en_US/Knowledge/UUID-49bd8301-a150-6107-7409-de3297816efa)) |
| Osano | Consent platform; free self-service cookie tier | Free tier; enterprise around $2,000 to $3,000/month (third-party estimate, [Enzuzo](https://www.enzuzo.com/blog/osano-pricing), unverified) | summary |
| "PrivacyCheck"-style scanners | **Not found** as a traffic scanner. Searches returned only PrivacyScore above | n/a | n/a |

Consent scanners inventory **which** trackers load and **whether** consent gates them. None found matches values sent in payloads.

**(b) Browser-traffic leak detectors in tests, crawlers and extensions.** The closest category.

| Tool | What it does | Price, licence, status | Basis |
|---|---|---|---|
| playwright-privacy-guard | See section 10. Playwright fixture, host allowlists, `leaks` rule for watched strings, job summary | Free; MIT; **0 stars**, last push 2026-12-07; npm 0.4.0 | API; section 10 |
| Leaky Forms crawler and `LeakDetector.py` | See section 10. Crawler fills email and password fields on 100k sites; detector does chained hash and encoding matching | Free; **no licence** on the repo; 43 stars, last push 2026-01-07 | API; section 10 |
| LeakInspector (Leaky Forms) | Research browser extension that warns about and blocks requests carrying typed personal data; a 2022 report says it needed Manifest V2 | Free; current status unverified | summary ([paper page](https://homes.esat.kuleuven.be/~asenol/leaky-forms)) |
| TrackHAR (tweasel) | See section 10. HAR analysis with adapters and honey-value "indicator matching" | Free; CC0; 10 stars, last push 2026-05-12 | API; section 10 |
| cyanoacrylate (tweasel) | Records decrypted mobile-app traffic to HAR through mitmproxy, after planting honey data; pairs with TrackHAR | Free; licence unverified | summary ([tweasel docs](https://docs.tweasel.org/)) |
| DuckDuckGo Tracker Radar Collector | Puppeteer crawler with pluggable collectors for third-party requests, cookies and APIs; feeds Tracker Radar | Free; licence "Other" per the API; 172 stars, last push 2026-12-11 | API; summary |
| OpenWPM | See section 10 | Free | section 10 |
| Trackingplan Cypress plugin (`@trackingplan/cypress`) | Captured analytics hits during Cypress e2e tests and compared them with a baseline. **Trackingplan's changelog says its Regression Testing feature is deprecated** (page dated October 2023, summary only) | Was part of Trackingplan; no Playwright plugin found | summary ([changelog](https://trackingplan.com/changelog/regression-testing-api-for-ci-cd-integration), [npm](https://npmjs.com/package/@trackingplan/cypress)) |
| mitmproxy with a custom addon | A proxy whose `request(flow)` hook can scan bodies. **No ready-made PII-canary addon was found**; teams write their own | Free; MIT (mitmproxy) | summary ([addon examples](https://docs.mitmproxy.org/stable/addons/examples/)) |
| DataSentry (Chrome extension) | Watches outgoing requests; regex for email and phone, Luhn for cards, entropy for secrets, risky JSON keys; mentions base64 secrets; **no hashes**; alerts only | Free or price unstated; 4 users; v1.0.0, January 2026 | read ([listing](https://chromewebstore.google.com/detail/datasentry-client-side-dl/eippbnbnedlgpiokhcgoacibijpaeaad)) |
| Pixel Auditor | See section 10 | Varies by extension | section 10 |
| Cypress or Selenium plugins for PII egress | **None found.** Search results point to hand-written `cy.intercept()` checks | n/a | summary |

**(c) Data-flow, tag-governance and client-side security products.** Production monitoring, sold to marketing, privacy and security teams.

| Tool | What it does | Price | Basis |
|---|---|---|---|
| Trackingplan | Monitors analytics and marketing hits; flags PII "by the property's name, by its values, or by both"; can mask on the device. **Hashed or encoded detection is not documented** | Starter €89/month (no compliance module); Growth €699/month, plus €249/month for the Compliance module (PII, cookies, consent); Enterprise from €2,000/month with it included | read ([pricing](https://www.trackingplan.com/pricing), [docs](https://www.trackingplan.com/docs/data-privacy-monitoring)) |
| ObservePoint | Crawls pages, including authenticated ones and scripted Journeys, captures every request and matches PII with user-written regex. **Hashed values are not mentioned**; it does not say it fills forms with planted data | Priced by pages scanned; G2 lists a free entry plan of 1,000 page scans (summary) | read ([PII detection](https://help.observepoint.com/en/articles/9647497-pii-detection)) |
| Tag Inspector (InfoTrust) | Site and journey audits with a PII Monitoring add-on | Priced by sites and journeys; add-on price unpublished | summary ([packages](https://infotrust.com/products/tag-inspector/packages/)) |
| Feroot | "PII sent to a third party" reports, PII/PHI exfiltration detection on enterprise tiers; free public-site privacy assessment | Quote only | summary ([pricing](https://www.feroot.com/pricing/)) |
| c/side | Client-side script security; permission model limits what vendor scripts may read | Free tier up to 2,000 page views (its own blog) | summary ([c/side](https://cside.com/blog/jscrambler-pricing)) |
| Reflectiz | Agentless monitoring of third-party scripts and where data is shared | Quote only | summary ([G2](https://www.g2.com/products/reflectiz/pricing)) |
| Jscrambler Webpage Integrity | Classifies sensitive form data and inventories the scripts that can access it | Quote only | summary |
| Segment Protocols (Twilio) | Tracking-plan schema enforcement for events; blocks or quarantines non-conforming events. Schema, not value detection | Business-plan add-on; no published price | summary ([docs](https://www.twilio.com/docs/segment/protocols)) |
| Tealium | iQ has a hashing extension; PII detection is a documented pattern of functions plus AWS Comprehend, not a built-in scanner | No published price | summary ([guide](https://docs.tealium.com/guides/two-stage-pii-detection/)) |
| Datadog Sensitive Data Scanner | Redacts or hashes sensitive values in the logs, traces and **RUM events Datadog itself ingests**; does not check what other vendors receive | Browser RUM + Session Replay $1.80 to $2.60 per 1,000 sessions/month (summary); scanner price not found | summary ([product](https://datadoghq.com/product/sensitive-data-scanner)) |
| Ghostery (enterprise) and WhoTracks.me | Tracker blocker with enterprise policy management, plus a public tracker dataset over the top 10,000 sites. No payload PII matching found | Not found | summary |
| Nightfall DLP for Browsers | Employee browser extension that detects and redacts PII, secrets and card data typed into ChatGPT and other AI apps | Per user per year, quote only; 7-day trial | summary ([pricing](https://www.nightfall.ai/pricing)) |

**(d) Code-level scanners and privacy as code.** Same PR-gate question, different method: they read code, not traffic.

| Tool | What it does | Price, licence, status | Basis |
|---|---|---|---|
| HoundDog.ai | Static privacy scanner: PII data-flow map, third-party and AI integrations; local CLI | CLI free; Starter $100/year per developer; Enterprise quote (summary). GitHub: 133 stars, last push 2026-12-11, no licence field | API; summary ([G2](https://www.g2.com/products/hounddog-ai/pricing)) |
| Bearer CLI (Cycode) | SAST with data-flow analysis for 120+ sensitive data types | Free; licence "Other" per the API (Elastic License 2.0 per a third party, unverified); 2,811 stars, last push 2026-12-07 | API; summary |
| Privado | Static data-flow discovery to third parties; `privado.json` output | Free; LGPL-3.0; 669 stars, last push 2026-10-30 | API; summary |
| Fides (Ethyca) | Privacy as code: data categories and uses declared in YAML, checked by policy in CI | Apache-2.0; **repo archived** (API), 484 stars | API; summary ([Ethyca](https://ethyca.com/privacy-as-code)) |
| ESLint `no-sensitive-data-in-analytics` | Lints literal object properties passed to `analytics.track()` | Free; scope narrow by its own docs | summary ([rule](https://eslint-one.vercel.app/docs/security/plugin-browser-security/rules/no-sensitive-data-in-analytics)) |
| OpenRewrite `FindPiiExposure` | Java recipe for PII in logs or external API calls | Free | summary ([recipe](https://docs.openrewrite.org/recipes/analysis/java/privacy/findpiiexposure)) |
| Semgrep | **No registry rule for PII to analytics found**; a custom taint rule would be needed | n/a | summary |

**(e) HAR and request analysers.**

| Tool | What it does | Basis |
|---|---|---|
| Google HAR analyser, scrape.do and similar | See section 10: view, filter and sometimes sanitise; no canary matching | section 10 |
| `http-pii-annotator` (Cory and Küpper, TU Berlin, arXiv May 2026) | LLM pipeline that labels PII values in HTTP request bodies; URL-decodes and optionally base64-decodes; **hashes not addressed**; headers, paths, query strings and cookies not evaluated | read ([arXiv 2605.06305](https://arxiv.org/html/2605.06305)) |
| TrackHAR | Listed under (b) | API |

**(f) AI-specific: PII in prompts sent to LLM vendors.** All of these act **in production, on the server-side path** (your backend to the LLM), and detect **arbitrary** PII with NER and regex. None is a test that a browser widget's own requests stay clean.

| Tool | What it does | Price, licence, status | Basis |
|---|---|---|---|
| LiteLLM with the Presidio guardrail | Gateway masks or blocks PII entities per type (`MASK` or `BLOCK`) before the LLM call (`pre_call`); no CI or test mode documented | Open source; licence "Other" per the API (terms not read); 64,983 stars, last push 2026-12-11 | read ([docs](https://docs.litellm.ai/docs/proxy/guardrails/pii_masking_v2)); API |
| Presidio | The NER and regex PII analyser and anonymiser underneath many of these | MIT; 12,281 stars; **now at `data-privacy-stack/presidio`** (API redirect), last push 2026-12-07 | API |
| LLM Guard (Protect AI) | Open-source input and output scanners, including PII anonymisation | MIT; **archived** (API), 3,229 stars | API |
| Cloudflare AI Gateway DLP | Applies Cloudflare DLP profiles (PII, financial, government IDs) to AI requests and responses; logs matches | Price not found | summary ([docs](https://developers.cloudflare.com/ai-gateway/features/dlp)) |
| Cloudflare AI Security for Apps (WAF) | Flags PII in incoming LLM prompts, fuzzy detection based on Presidio | Price not found | summary ([docs](https://developers.cloudflare.com/waf/detections/ai-security-for-apps/pii-detection)) |
| PromptGuard (via LiteLLM) | Self-hostable prompt-injection and PII-redaction guardrail | Unverified | summary |
| Nightfall DLP for Browsers | Listed under (c) | | |

**(g) Other things a reviewer might compare it to.** OWASP ZAP rule 10062 and Lighthouse/DevTools (section 10); the two ad-hoc canary repos (section 10); **AWS CloudWatch Synthetics "canaries"**, Playwright scripts on a schedule whose log lines carry a `canaryRunId` ([AWS docs](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Synthetics_WritingCanary_Nodejs_Playwright.html), summary). They are unrelated to privacy, but "canary run" already means a synthetic-monitoring run to many engineers (see 10a.7). Academic, details unverified: a University of Lausanne crawler that fills email and password fields and watches traffic ([serval](https://serval.unil.ch/resource/serval:BIB_C640E9308C62.P001/REF)).

**Regulatory context, not tools:** the OPC found in January 2023 that Home Depot of Canada sent customers' **hashed email** addresses and purchase details to Meta's **Offline Conversions** tool without valid consent ([PIPEDA-2023-001](https://www.priv.gc.ca/en/opc-actions-and-decisions/investigations/investigations-into-businesses/2023/pipeda-2023-001/), read). That flow was **server-to-server**, so a browser-side gate like Canary Run would not have seen it (Objection 1, section 10). In the US, the FTC's 2023 GoodRx order carried a $1.5 million civil penalty and BetterHelp agreed to pay $7.8 million; the FTC's technical post on those cases says pixel hashing may not protect personal information ([FTC](https://www.ftc.gov/node/80672), read; amounts from summaries).

### 10a.3 Comparison matrix

Rows are the 10 closest tools plus Canary Run. Canary Run's row is the **plan**, not shipped behaviour. "Unverified" means I found no statement either way. Abbreviations: **N** = normalised vendor forms; **chain** = nested decoding.

| Tool | Detects | Runs on | Submits forms with planted data | Per-type, per-host policy | PR gate and reporters | AI-vendor prompts | No-install use | Licence | Price | Maintenance | Basis |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **Canary Run (planned)** | Plain, URL, base64/base64url (at any offset), hex, JSON/form/multipart, MD5/SHA-1/256/512 of **N** forms; chain depth 3 | Own e2e flows in Playwright; CI | Yes; canaries generated per run | **Yes** (`privacy.policy.yml`) | Yes: exit codes, JSON, job summary, annotations | Yes, browser-side widget only (4.7) | Leak Lab on Pages (demo data; BYO-HAR if kept) | MIT (proposal) | Free | Not built | this seed |
| playwright-privacy-guard | Plain or regex, case-insensitive; URL raw and decoded once, body, `Referer`. No base64, hash or N | Own e2e flows in Playwright; CLI on public URLs | No generation; user-supplied watch strings | Per-host allowlists; per data type unverified | Yes: fails test, job summary, JSON/HTML, baselines | No | No | MIT | Free | 0 stars; last push 2026-12-07; npm 0.4.0 | section 10 (source read); API |
| Leaky Forms (`LeakDetector.py` and crawler) | Plain, 18 hashes, many encodings incl. compression, **chained**, recursive decode to 3 layers; case variants only, no N | Crawls public sites; offline analysis | Fills email and password fields; pre-submit focus | No | No | No | No (LeakInspector extension: unverified status) | **None stated** | Free | 43 stars; last push 2026-01-07 | section 10 (source read); API |
| Blacklight | Plain, base64, MD5, SHA-256, SHA-512 in **POST bodies only**; no N, no decoding | Public pages | Types, **never submits** | No | No | No | **Yes** (online) | GPL-3.0 | Free | 246 stars; last push 2026-09-03 | section 10 (source read); API |
| TrackHAR (with tweasel) | Per-endpoint adapters plus honey values in plain, base64, URL-encoded; hashes not documented | HAR files (mobile apps via cyanoacrylate) | Plants honey data on devices (tweasel) | No | Unverified | No | No | CC0 | Free | 10 stars; last push 2026-05-12 | section 10 (README read); API |
| Trackingplan | PII by property name or value; hashed or encoded **unverified** | Production web, app, server-side | No | Per destination; per type unverified | Cypress regression testing **deprecated** (summary) | Unverified | Tag or SDK in production | Proprietary | €249/month add-on on Growth (€699); Enterprise from €2,000/month | Active (pricing page live) | read |
| ObservePoint | User-written regex on captured requests; hashed not mentioned | Crawls, including authenticated pages and scripted Journeys | Journeys run forms; planted values unverified | Rules per tag; per type via regex | Scheduled audits; CI unverified | Unverified | SaaS | Proprietary | By pages; free entry of 1,000 scans (G2, summary) | Active | read |
| DataSentry | Regex, Luhn, entropy, JSON keys; base64 "secrets" mentioned; no hashes, no N | Your own browser, any site | No | No | No | No | Extension | Unverified | Unstated | v1.0.0, 4 users | read |
| HoundDog.ai | Static PII data flows to sinks, including AI integrations | Source code; CI | n/a | Rules (vendor docs, unverified) | Yes (vendor claim; unverified) | Yes, statically (AI SDK calls) | CLI | No licence field on GitHub | CLI free; $100/year per developer Starter | 133 stars; last push 2026-12-11 | API; summary |
| Bearer CLI | Static data flows, 120+ data types | Source code; CI | n/a | Rule-based | Yes (SAST in CI) | Unverified | CLI | "Other" (ELv2 per a third party) | Free | 2,811 stars; last push 2026-12-07 | API; summary |
| LiteLLM + Presidio guardrail | Arbitrary PII entities by NER and regex in prompts; no hashes or encodings | Production LLM gateway (server-side) | n/a | **Per entity type**, `MASK` or `BLOCK` | No test mode documented | **Yes**, server-side calls only | No | "Other" | Free (open source) | 64,983 stars; last push 2026-12-11 | read; API |

### 10a.4 Verdict per tool

- **playwright-privacy-guard:** the same shape (Playwright fixture, host allowlist, CI summary), and broader: 15 rules against our one. Canary Run differs only in what it matches: it generates normalised, encoded and hashed variants of planted values, and it checks capture completeness. It is worse on breadth, and it is unpublished.
- **Leaky Forms:** the same method, and better at it: more hashes, compression, hash-of-hash. Canary Run differs in where it runs (your PR, your submitted flows), in its vendor normalisation and in its policy. It is a narrower detector in a different package.
- **Blacklight:** a different job (auditing a stranger's public page, no install). Canary Run matches more parts and forms of the request, but it cannot scan a site you do not own, which is Blacklight's whole point.
- **TrackHAR and tweasel:** the same honey-value idea, for mobile apps and HARs. Canary Run adds hashes, normalisation and a gate; tweasel covers apps, which Canary Run does not.
- **Trackingplan:** the same question asked in production, continuously and on real traffic, for €249 to €2,000+ a month. Canary Run asks it before merge, on synthetic data, for free, and it documents hashed detection, which Trackingplan does not. Trackingplan sees server-side tagging and real users; Canary Run does not.
- **ObservePoint:** authenticated crawls and form Journeys already exist commercially. Its matching is regex you write, so a SHA-256 of an email passes it unless you precompute it. Canary Run differs on matching and PR gating, not on reach.
- **DataSentry:** a manual, pattern-based alert in your own browser. Canary Run is automated and exact, but it only knows values it planted.
- **HoundDog.ai and Bearer:** the same PR-gate question, answered from code. They see flows that tests never exercise; Canary Run sees bytes that vendor scripts actually send, including scripts that are not in the repo. The two methods are complementary, and a hiring manager may know the static tools better.
- **LiteLLM with Presidio:** for AI prompts this is **better in production**: it blocks arbitrary PII on every server-side call. Canary Run only tests that planted values do not leave a **browser** widget during CI, which a gateway cannot see when the widget calls its vendor directly. It is a real gap but a small one.

### 10a.5 Is it practically the same?

**Mostly, yes, and the honest description is a re-implementation with different packaging.**

- **Fully covered elsewhere:** the matching method (Leaky Forms does more); a Playwright fixture that fails on traffic to disallowed hosts with a CI summary (playwright-privacy-guard); typed-canary hashed matching on public pages (Blacklight); production PII monitoring of tags (Trackingplan, ObservePoint); PII blocking in prompts to LLM vendors (LiteLLM with Presidio, Cloudflare).
- **Partly covered:** planting values in your own flows and watching them (playwright-privacy-guard's watch list; ObservePoint's Journeys; Trackingplan's deprecated Cypress plugin); policy by data type (Fides, now archived, does it in code; LiteLLM does it per entity type for prompts).
- **Uncovered as far as I found:** (1) automatic generation of **vendor-normalised** variants (Meta's and Google's trim, lowercase and E.164 rules, Canadian SIN and postal forms), each hashed and encoded, inside a PR gate on your own flows; (2) a **capture-completeness check** that fails when Playwright loses `Blob` or `File` request bodies, together with the published capture matrix; (3) a **pre-registered catalogue** with a sealed hold-out and recall by category, as evidence for a privacy gate.

What that means for the claim: nothing in it is a new detection idea. The new parts are an engineering finding (the capture matrix), a normalisation table, and a measurement discipline. All three are good SDET evidence; none is a product moat. The section 10 replacement claim already says this, and it stands.

**Resume line and README:** do not use "first", "novel", "detects hashed PII" as the headline, or "AI governance". Do use a verb plus what was built: "Built a Playwright PR gate that plants canary personal data in end-to-end flows and fails CI when it reaches a disallowed host, including vendor-normalised SHA-256 forms; published recall by category with a sealed hold-out." The README needs a "Related tools" table that names playwright-privacy-guard, Leaky Forms, Blacklight, Trackingplan, ObservePoint, HoundDog/Bearer and LiteLLM/Presidio, each with a one-line difference taken from 10a.4.

**How to describe it in an interview without overclaiming:**
"Canary Run is my packaging of a known research technique, canary values plus chained decoding and hashing from Englehardt 2018 and Leaky Forms, as a pre-merge Playwright gate. The parts I'd defend as my own work are the vendor normalisation table, the capture matrix showing where Playwright silently loses Blob request bodies, and a test design where the leak catalogue was written blind and partly sealed before the detector existed. In production you'd pair it with a tag monitor like Trackingplan or ObservePoint and, for AI calls from your backend, a gateway guardrail like Presidio through LiteLLM; this only catches what your tests exercise in the browser. It can't see server-side forwarding, which is how the Home Depot case the Privacy Commissioner ruled on actually worked."

### 10a.6 Who would use it, and would anyone pay?

- **Users, if it were real:** front-end and QA teams that already run Playwright e2e suites and ship marketing pixels or chat widgets on forms that collect personal data (lending, insurance, health, telehealth). The US FTC cases and Canada's Home Depot finding show the risk is real; neither shows that teams buy pre-merge tooling for it.
- **Paid alternatives:** Trackingplan €249/month add-on to €2,000+/month; ObservePoint by page volume; OneTrust about $10,000 to $100,000+ a year (third-party estimate); Feroot, Reflectiz, Jscrambler and Nightfall by quote; HoundDog $100/year per developer. Buyers pay for **production** coverage and compliance reporting, which Canary Run does not provide.
- **Would anyone pay for this?** Probably not. A free MIT fixture with the same shape exists, and the paid market sells production monitoring. The realistic outcome is a free open-source tool with a few users, or an upstream contribution to playwright-privacy-guard (Q12).
- **Canadian fintech niche (SIN, PIPEDA):** plausible as a demo story; **unverified as a market**. I found no Canadian pixel-specific enforcement beyond Home Depot (2023), which was server-side and so outside Canary Run's reach. No market-size figure was found; any size claim would be **unverified**.

### 10a.7 Implications for the plan (recommendations, market-research)

None of these changes the schedule or the freeze date (Sunday 2026-12-27).

1. **Make the capture matrix and capture-completeness check the lead technical claim**, ahead of hash matching. They are the only parts with no counterpart found. They are already in the never-cut list; this changes only the README and demo order.
2. **Demote the AI-prompt check further in the wording.** Say "a browser-side AI widget is tested like any other vendor; for server-side LLM calls use a gateway guardrail (LiteLLM with Presidio)". Do not use it as the AI-engineer hook; it is the weakest differentiator against free, very popular tools. Cut 5 stays as ordered.
3. **Add a "Related tools" table to the README (AC11)**, using 10a.3 and 10a.4. It costs little and pre-empts the most likely interview question.
4. **Use Home Depot (PIPEDA-2023-001) as the README's server-side limit example**, not as a selling point for a Canadian niche.
5. **Name:** "canary run" already means an AWS CloudWatch Synthetics run to many engineers. Not blocking; if Markus renames, do it before the repo exists (for example "Canary Leak Gate"). Flag only.
6. **D1/R1 input:** the research supports the existing honest-value statement (section 1). This is an SDET and privacy-engineering piece whose novelty is in evidence and engineering, not in the idea. If Markus wants a portfolio piece that is new in kind, this research counts against choosing it over Spike Watch.

## 11. Open questions, in blocking order

```mermaid
flowchart LR
  Q1[Q1 Choose Canary Run, calendar option] --> Q2[Q2 T2 framing consult owed?]
  Q2 --> Q3[Q3 Catalogue blind-author protocol]
  Q1 --> Q4[Q4 Capture spike outcome]
  Q4 --> Q5[Q5 Vendor hostnames]
  Q1 --> Q6[Q6 Front-end stack]
  Q6 --> Q7[Q7 CSP and findings JSON loading]
  Q3 --> Q8[Q8 Matrix details: SHA-384, decode depth]
  Q1 --> Q9[Q9 SIN canary leading digit]
  Q1 --> Q10[Q10 Privacy and legal stance]
```

1. **Q1. Is Canary Run the pick, over Spike Watch, and which calendar option (8.3)?** Blocks everything. **(proposal)** Pick it only if a privacy and SDET story is wanted more than closing the Python and cloud gaps; Option A with weekends counted.
2. **Q2. Is a T2 framing consult still owed?** The two Opus consults so far chose the project and the presentation; neither was dispatched with the T2 one-page problem statement about the catalogue as a self-authored oracle. **(proposal)** One bounded consult before the design doc, asking specifically whether the catalogue protocol in 5.2 to 5.4 makes "100% recall" meaningful. Markus decides whether the reviewer pass of this seed counts instead.
3. **Q3. Catalogue protocol.** **(proposal)** As in 5.2: blind subagent, committed first, property tests as the second source, no retro-fitting.
4. **Q4. Capture approach, after the spike (4.5).** **(proposal)** In-page recorder plus mock-vendor sink with a completeness test; Firefox only if that fails.
5. **Q5. Vendor hostnames.** **(proposal)** `*.localhost` subdomains if Chromium resolves them in the spike; otherwise ports.
6. **Q6. Front-end stack.** **(proposal)** Vite + React + TypeScript: the site is static, the core must be bundle-friendly, and there is no server to justify Next.js. Counter-argument: Next.js is Markus's strongest stack and static export exists (**unverified** for this use). Either works; decide before the design.
7. **Q7. CSP versus loading the findings JSON.** **(proposal)** Bundle the JSON at build time and keep `connect-src 'none'` on every screen.
8. **Q8. Matrix details.** SHA-384 in or out; decode depth 3; minimum needle 6 with boundaries under 10. **(proposal)** SHA-384 out (no vendor doc found using it), the rest as stated.
9. **Q9. SIN canary leading digit.** Sources disagree on whether a leading 0 is used for real numbers (CRA tax numbers per Wikipedia; "never used" elsewhere), and `python-stdnum` rejects leading 0 and 8. **(proposal)** Luhn-valid with leading 8 (rejected as a SIN by `python-stdnum`), the real-world meaning of 8 **unverified**; the value never reaches a real host either way.
10. **Q10. Privacy and legal stance.** **(proposal)** Only fake data on fake vendors on local hosts; email canaries on reserved domains (`example.test`-style; RFC 2606 reserves `.test` and `example.com`, not re-read this session) so a real flow never mails a real person; phone canaries in NANPA's fictitious block; no Gmail-style canary in any flow; no scanning of third-party sites; the HAR screen runs entirely in the visitor's browser with no network and no storage; the README says it is not legal advice. PIPEDA requires meaningful consent ([OPC](https://priv.gc.ca/en/privacy-topics/advertising-and-marketing/behaviouraltargeted-advertising/bg_ba_1206), via search summary); I found no Canadian guidance specific to pixels; Australia's OAIC issued tracking-pixel guidance in November 2024 ([OAIC](https://www.oaic.gov.au/privacy/privacy-guidance-for-organisations-and-government-agencies/organisations/tracking-pixels-and-privacy-obligations), via search summary). Use these as framing only.
11. **Q11. Licence and blacklight-collector.** **(proposal)** MIT; do not copy code from GPL-3.0 `blacklight-collector` or CC0-but-different-purpose TrackHAR; cite them only.
12. **Q12. Offer the matcher to playwright-privacy-guard?** **(proposal)** v2 idea; mention in README.

### (reviewer) Short list for Markus, in blocking order

The twelve questions above stay as the record. Most now have a recommendation that needs only a yes. Decide these five, in this order:

```mermaid
flowchart LR
  R1[R1 Pick Canary Run, freeze 27 Dec, weekends?, design on 12-13 Dec?] --> R2[R2 Bring-your-own-HAR in or out of v1]
  R1 --> R3[R3 T2 consult: does this review count?]
  R3 --> R4[R4 Hold-out and out-of-matrix sets]
  R1 --> R5[R5 Vite + React]
```

1. **R1 (was Q1): pick, freeze and calendar.** Is Canary Run the pick over Spike Watch? **(reviewer)** Freeze **Sunday 2026-12-27**, fixed. Do weekends count (11 days or 8)? Is the design done on 12 and 13 December (outside the window) or on day 1? Everything else depends on this answer.
2. **R2 (new): Bring-your-own-HAR in v1?** **(reviewer) Out**, recorded in `v2-ideas.md` on day 1. It is D5's third screen (user-requested direction), so only Markus can drop it. If he keeps it, cuts 5 to 7 become likely rather than possible.
3. **R3 (was Q2): is a T2 framing consult still owed?** **(reviewer)** This review answered the three consult questions (section 15). Under the global rules a consult is capped at one per feature; whether a reviewer pass counts is Markus's call. My recommendation: count it, provided he accepts R4. If he rejects R4, dispatch the consult, because the headline would then rest on self-authored numbers alone.
4. **R4 (was Q3, extended): accept the sealed hold-out and out-of-matrix sets (5.2, steps 6 to 10) and the by-category headline (5.5)?** **(reviewer) Yes.** About 0.25 day, plus 5 minutes of Markus's time.
5. **R5 (was Q6): Vite + React + TypeScript?** **(reviewer) Yes.** The CSP evidence in D15 settles it.

**Answered by the reviewer; these need only a nod:** Q4 (capture design: wrapper primary for non-string bodies, vendor sink plus a Firefox cross-check, decided by the capture matrix) (superseded 2026-12-18: no wrapper; see 4.5); Q5 (`*.localhost`, which Chromium resolves); Q7 (bundle the JSON); Q8 (SHA-384 out, depth 3, needle rules as stated, plus base64url digests and case-insensitive hex); Q9 (leading **0**, matching Wikipedia's fictitious example, stated as "format-valid, not guaranteed unissued"; the value never leaves loopback either way; leading 8 is the business-number prefix); Q10 (as proposed; RFC 2606 confirmed: `.test`, `.example`, `.invalid`, `.localhost`, `example.com/net/org` ([RFC 2606](https://www.rfc-editor.org/rfc/rfc2606), read directly); NANPA's fictitious range confirmed ([NANPA](https://nanpa.com/numbering/555-line-numbers), read directly)); Q11 (as proposed; `LeakDetector.py` states no licence, so cite it and do not copy it); Q12 (as proposed).

## 12. Verify before design

| Item | Why | Status 2026-12-11 |
|---|---|---|
| Beacon body capture in Chromium | `request.postData()` is empty for `sendBeacon` in Chromium and WebKit per Playwright's own test | **Verified as a problem** ([test](https://raw.githubusercontent.com/microsoft/playwright/main/tests/page/network-post-data.spec.ts), [#12231](https://github.com/microsoft/playwright/issues/12231)); workaround **unverified**: spike D2 |
| Same problem for `fetch` with a Blob body, `keepalive`, and `page.route()` | Decides whether the in-page recorder must wrap `fetch` too | Unverified: spike |
| Chrome HAR export includes beacon bodies | Screen 2 promises to find beacon leaks | Unverified: spike |
| Chromium resolves `*.localhost` to loopback in Playwright | Vendor hostnames | Unverified: spike |
| WebCrypto in Node: minimum version with `globalThis.crypto.subtle` | Isomorphic core | Unverified: pin Node in CI |
| `@noble/hashes/legacy.js` `md5` size and licence | D4 | Export verified via search summary; size and licence not checked |
| Meta-tag CSP on GitHub Pages blocks `sendBeacon` and image pixels as intended | Zero-egress promise | Directive coverage verified on MDN; behaviour on Pages unverified: zero-egress test |
| playwright-privacy-guard on npm, version, activity | Prior-art statement | Repo and source read; npm search found nothing |
| Englehardt 2018 and Leaky Forms encoding lists | Prior-art accuracy | Unverified: read both papers' method sections before the design doc |
| HAR size the worker handles in a few seconds | Size cap | Unverified: measure |
| Annotation limits (10 errors per step, 50 per job) | Reporter design | Toolkit doc and community, not the current Actions limits page |

**(reviewer) Status updates, 2026-12-11:**

| Item | Status now |
|---|---|
| Beacon body capture | **Narrowed:** the failure is for `Blob`/`File` bodies, for `sendBeacon` *and* `fetch` (NE-112, NE-113); #6479 closed not planned 2026-10-31; Firefox reportedly fills them. Workarounds still unverified: capture matrix (4.5) |
| `fetch` with a Blob body | **Confirmed failing** on Chromium and WebKit in Playwright's own test (NE-112). `keepalive` and `page.route()`: still the spike |
| Chrome HAR beacon bodies | **Likely missing for Blob bodies** (Chromium 41194733, search summary); confirm in the spike |
| `*.localhost` in Chromium | **Confirmed for Chrome** (search summaries of the Chromium review and Mozilla bug); Playwright behaviour still the spike |
| WebCrypto in Node | Moot if D4 moves to `@noble/hashes`; otherwise unflagged in current Node docs (search summary) |
| `@noble/hashes` licence | MIT (JSR, search summary); size still unmeasured |
| CSP on Pages | Custom headers unsupported (community discussion, search summary); meta CSP limits listed in section 6 |
| playwright-privacy-guard on npm | **Confirmed:** 0.4.0, 2026-10-28 (registry, read directly) |
| Leaky Forms encodings | **Confirmed from `LeakDetector.py`** (section 10). Englehardt 2018's own list is still unread, but it is now moot |
| Blacklight matching | **Confirmed from source:** POST body only, no decoding, no normalisation |
| Meta and Google normalisation | **Confirmed by reading both pages**; there is no Canadian `zp` example, so ours is an inference |
| Draft Playwright PR #41888 (async body getters) | **Unverified** (search summary only); re-check on build day 1. If it has merged, the wrapper may be unnecessary (superseded 2026-12-18: no wrapper; see 4.5) |

## 13. Risks

- **Packaging, not invention.** Every element has prior art; playwright-privacy-guard narrows the edge further. Mitigation: name it, measure the catalogue, lead with normalised hashing and the AI-prompt check.
- **Self-authored oracle (T2).** Mitigation: 5.2 to 5.4; property tests; blind spots shown.
- **Capture gap.** Beacon bodies are invisible to Playwright's request API in Chromium. If the spike fails, the gate silently misses the main leak channel. Mitigation: capture-completeness test (AC5) fails loudly. **(decided 2026-12-18)** The spike passed with route capture; unload sends and a body over 1 MiB are the remaining gaps (4.5, 4.8).
- **UI eats the detector's days.** Mitigation: never-cut list; the day-7 rule in section 3.
- **Calendar.** 11 working days against an 11 to 14.5 day estimate, over the holidays. Mitigation: Option B or cuts from day one; human checks batched on Dec 27. **(reviewer)** Re-estimated at 11 to 17.75 days after the day-1 cuts (section 9). Option B breaks D2, so the mitigation is cuts only, with 27 December fixed.
- **Gap mismatch.** It earns no Python, cloud or agent keyword. Mitigation: decide it knowingly (Q1).
- **Fake vendors look fake.** Realism of vendor payloads (Meta `ud[em]`, beacon shapes) is what makes the demo credible; budget it in D6.
- **HAR screen misuse.** A visitor may drop a HAR with real secrets. Mitigation: no network, no storage, warnings, throwaway-value advice, "candidate findings" label.
- **(reviewer) Upstream fix lands mid-build.** If Playwright ships async body getters (draft PR #41888), the wrapper becomes partly redundant. Mitigation: the capture matrix records versions; keep the wrapper behind one interface so a swap is a one-file change; do not rebuild during the window. **(decided 2026-12-18)** PR #41888 was closed unmerged on 2026-08-10, and there is no wrapper; capture stays behind one interface.
- **(reviewer) The edge is method-old.** Leaky Forms already does chained decoding. Mitigation: the claim wording in section 10; lead with the gate, the policy and capture completeness, not with "detects hashed PII".
- **(reviewer) Simulation mistaken for capture.** Mitigation: the captured-by-default Leak Lab and the simulation-equals-capture test (7.1, AC15).

## 14. Provenance

Derived from `portfolio-project-ideas.md` Round 3 (R3.2, R3.6, R3.7) and Round 2 (R2.2 lessons), the prior-art and presentation Opus consults as relayed in the brief of 2026-12-11, the AgentCheck seed (format), and the Codebase City retro (freeze date, viewer-visible assertions, batched human checks, review rounds are not free). Web research on 2026-12-11: The Markup's methodology page, TrackHAR README, playwright-privacy-guard README and `src/rules.ts` and `src/match.ts`, Playwright's network-post-data test and issue #12231, Playwright BrowserContext, Browser and Network docs, MDN (`digest`, CSP, `connect-src`), Meta advanced matching and customer information parameters, GitHub Pages limits, GitHub workflow commands; search summaries only for Leaky Forms, Englehardt 2018, Google enhanced conversions, Chrome sanitised HAR, NANPA, Canada Post, SIN rules, OWASP LLM02, FTC hashing, OAIC, OPC, server-side tagging, Webbkoll, Trackingplan, Pixel Auditor, GitHub plans and Actions billing, `@noble/hashes`. Nothing was installed or run. All day estimates are mine and unvalidated.

## 15. Review record

~~*Empty. The next reviewer records: …*~~

**Reviewer:** Opus 5.5 subagent, fresh context, 2026-12-11. **Inputs read:** this seed, `canary-run/CLAUDE.md`, `portfolio-project-ideas.md` (R3.2, R3.6, R3.7), the AgentCheck seed (format and its review record), and the Codebase City retro. **Web, read directly:** playwright-privacy-guard `src/rules.ts`, `src/install.ts`, `src/fixture.ts`, README and npm registry entry; Playwright `network-post-data.spec.ts`, issues #12231 and #6479, Request API page; Blacklight methodology, `key-logging.ts`, `utils.ts` and repo tree; Leaky Forms `LeakDetector.py`; TrackHAR README; Meta customer-information-parameters and advanced-matching pages; Google upload-online-conversions page; MDN CSP and `connect-src`; the FTC post; OWASP LLM02; NANPA 555; RFC 2606; Wikipedia SIN. **Search summaries only:** Chromium 41194733 (sign-in wall), Chrome sanitised HAR, GitHub Pages headers, annotation limits, `*.localhost`, `fetchLater`, Node WebCrypto global, `@noble/hashes` licence, Next.js CSP, Leaky Forms paper, ObservePoint, Feroot, Trackingplan, HoundDog, Bearer, ZAP 10062, Playwright PR #41888. Nothing was installed or run.

**Verified (results):**
- playwright-privacy-guard: **confirmed** plain and regex only (case-insensitive substring; raw URL plus one `decodeURIComponent`; body; `Referer`; no base64, hash or normalisation). **New:** on npm (0.4.0, 2026-10-28); reads bodies with `postData()`, truncated at 20,000 characters; a user *can* watch a precomputed hash by hand.
- Beacon bodies: **confirmed, and corrected.** The failure is for `Blob`/`File` bodies across `sendBeacon` and `fetch`; string bodies pass. #12231 not planned 2026-05-08 (confirmed); #6479 not planned 2026-10-31; Firefox reportedly works. Workarounds: route, CDP, `recordHar` and the init-script wrapper are all **unverified**, and a local-server sink is the only one reported working in the thread. Hence the capture matrix (4.5).
- Blacklight: **confirmed and sharpened:** POST bodies only, no decoding, no normalisation, lowercase hex; base64, MD5, SHA-256, SHA-512.
- Meta and Google normalisation: **confirmed**; Google also strips `+suffix` for Gmail; Meta gives no Canadian postal example.
- GitHub Pages headers and meta CSP: **confirmed** by community sources; `img-src` and `connect-src` split confirmed on MDN; `form-action` and navigation gaps added.
- Chrome sanitised HAR: **confirmed** (search summary of the commit and vendor guides).
- Contradicted: "decodes nested layers" as an edge (Leaky Forms does it); Option A "7 working days" (it is 8); the estimate's low end (sums to 10, not 11); D13 versus 4.5 on wrapper role; cut 3 versus the demo script; AC4 as written is flaky.

**Changed:** D4 (noble for all hashes), D6 and the cut order, D9 framing, D13 clarified, D15 evidence; base64 printability gate; offset spans; uniqueness claim; AC1, AC2, AC4, AC5 and AC9; the calendar; the prior-art rows for Blacklight and playwright-privacy-guard; the public claim and README limits; and the Leak Lab default changed to captured bytes.

**Added:** the capture spike matrix; the sealed hold-out, the out-of-matrix set, a different author model and ancestry proof (5.2, steps 6 to 10); the synthetic noise test; the by-category headline; the full CSP policy; zero-egress hardening; simulation-equals-capture; viewport and reachability tests; AC13 to AC17; new catalogue rows (body type, escaping) and blind spots (Web Worker, `fetchLater()`, hash-of-hash, LZString, MIME base64); prior-art rows (`LeakDetector.py`, static scanners, ObservePoint and Feroot, ZAP, Lighthouse); a component re-estimate; Objection 4; three risks; the short decision list.

**Disagree with but left alone:** D5's three screens: I would ship two in v1, but it is Markus's direction, so it is raised as R2 rather than cut. The AI-prompt feature earns little for its cost; it is kept, as cut 5. Option B: it breaks D2, but it is flagged rather than struck, because Markus may knowingly extend his own cap.

**T2 consult questions, answered for Markus to count or not:** *Framing:* right problem, with the edge mis-stated (method versus packaging) and the headline mis-measured (100% by construction). *Missing options:* the sealed hold-out; the out-of-matrix set; the noise test; the capture matrix as an artefact in itself; Firefox as a capture cross-check. *Breaking success criterion:* "100% recall, 0 false positives" as the published headline. Everything downstream (README, resume bullet, demo line) would inherit a number that cannot fail.

**Markus must decide, in blocking order:** R1 (pick; freeze 2026-12-27; whether weekends count; design on 12 and 13 December or on day 1), then R2 (Bring-your-own-HAR in or out), R3 (whether this review counts as the T2 consult), R4 (hold-out and headline), R5 (Vite). The rest of section 11 needs only a nod.

**(market-research) Addition, 2026-12-11:** a fresh Opus 5.5 subagent added section 10a (market research) and a pointer to it from section 10, and updated the header. Nothing was installed or run, and no (user) decision or (reviewer) change was altered. Basis per row is marked as read, API, summary or section 10. Its recommendations are in 10a.7, for Markus to accept or reject alongside R1.
