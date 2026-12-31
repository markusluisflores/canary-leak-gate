# Canary Leak Gate: Design

> **Status:** **approved by Markus, 2026-12-12** ("Opus for the catalogue, approve the design"). Supersedes the open items of `docs/requirements-seed.md`; where this file and the seed disagree, this file wins. The seed stays the reference for detector detail (sections 4.1 to 4.8, 5, 6): this design restates only what it changes or decides.
> **Revised 2026-12-18** (docs branch `docs/revise-before-task8`, before Task 8) for five decisions Markus approved that day: decision 11 (route-based capture, no wrapper), 14 (a captured blind spot is "caught although declared"), 15 (unload sends are a declared blind spot), 16 (a body over 1 MiB fails the run with exit 3), 17 (prompt findings carry message index and role). Acceptance criteria touched: AC2 (section 8); nothing else (see the note in section 8).
> **Tier:** Standard. **T2 applies** (the catalogue is a self-authored oracle); the Opus seed review (seed section 15) counts as the one T2 consult, on the condition that the sealed hold-out and by-category headline are in v1 (they are, section 6).
> **Name:** Canary Leak Gate. GitHub repo `markusluisflores/canary-leak-gate`; the local folder is `C:\ClaudeProjects\canary-leak-gate` (renamed from `canary-run` on 2026-12-12).

Attribution: **(user)** is Markus's own decision, not reopened. **(call)** is my call for Markus to check. Everything else is derived from those.

## 1. Intent

A Playwright fixture plants unique, fake personal data (email, phone, SIN-format number, postal code, name) in an end-to-end flow and fails CI if any of it reaches a host that `privacy.policy.yml` does not allow, including when hashed or encoded. A static site shows the evidence: a Leak Lab of real captured traffic, and a Proof scoreboard.

**Why Markus wants it:** a portfolio project for full-stack, SDET-to-AI and AI-engineer applications, with a strong SDET and privacy-engineering signal. It closes none of the named Python, cloud or ML gaps (seed 1); Markus chose it knowingly on 2026-12-12.

**Honest positioning (user, accepted 2026-12-12):** the matching method is prior art (Leaky Forms, Englehardt 2018). The parts defended as new work are the **gate** (a PR check on your own flows), **vendor-normalised hashed variants**, the **capture-completeness check with a published capture matrix** for Playwright's lost `Blob` bodies, and the **sealed pre-registered catalogue**. The README names playwright-privacy-guard, Leaky Forms, Blacklight, TrackHAR, Trackingplan, ObservePoint, HoundDog/Bearer and LiteLLM/Presidio.

## 2. Goals, non-goals, anti-goals

**Goals**
- G1. A CI gate with one real red run and one real green run, linked from the README and the Proof screen.
- G2. A detector whose recall is published **by category**, with a sealed hold-out and an out-of-matrix set, not as "100%".
- G3. A capture matrix (`docs/spikes/capture-matrix.md`) filled from runs, and a capture-completeness test that fails loudly.
- G4. A site a hiring manager can read in 60 seconds and an engineer in 10 minutes (seed 7.2).

**Non-goals:** a generic PII scanner; legal-compliance claims; server-side forwarding, WebSocket, service-worker, Web Worker and `fetchLater()` traffic, and requests sent while the page unloads (declared blind spots; a declared blind spot the gate does capture is reported as "caught although declared", decision 14, as the Web Worker one was in the Task 2 spike); storage writes; npm publishing; Firefox or WebKit as gate browsers.

**Anti-goals (a failure even if it works):** a headline number that cannot fail; UI work that takes days from the detector, catalogue or gate; README or resume claims that are not yet true; claims of being first.

## 3. Constraints

$0 (GitHub Actions and Pages only, public repo, MIT) **(user)**. Fake data on fake local hosts only **(user)**. Build window Monday 2026-12-14 to Wednesday 2026-12-23; **weekends do not count**, so **8 build days** (14 to 18 and 21 to 23 December); Dec 24 to 26 off; **freeze Sunday 2026-12-27, fixed; cut scope, never move the date** **(user)**. Sunday 27 December is for the recording, README follow-ups and Markus's human checks only.

## 4. Decisions

| # | Decision | Source |
|---|---|---|
| 1 | Name Canary Leak Gate; MIT; public | user, 2026-12-12 |
| 2 | Weekends not counted: 8 build days | user |
| 3 | Bring-your-own-HAR is **out of v1** (to `v2-ideas.md` on day 1) | user |
| 4 | Vite + React + TypeScript for the site (strict CSP) | user |
| 5 | The seed review counts as the T2 consult; sealed hold-out and by-category headline accepted | user |
| 6 | **Leak Lab = replay plus "Try the detector"** (approach C, section 5) | user |
| 7 | Palette **B, Paper Lab** (section 7.4) | user |
| 8 | The cut ladder in section 9 | user |
| 9 | `*.localhost` vendor hosts (confirmed or replaced by the day-2 spike); findings JSON bundled at build, `connect-src 'none'`; SHA-384 out, decode depth 3; SIN canary with leading 0, "format-valid, not guaranteed unissued"; privacy stance of seed Q10; cite, never copy, GPL or unlicensed prior art; offering the matcher upstream is v2 | call (accepted with the cut ladder) |
| 10 | All hashes, including MD5, from `@noble/hashes` (one synchronous path in Node and browser) | call, from seed D4 reviewer note |
| 11 | Capture: **a pass-through `context.route('**/*', r => r.fallback())`, bodies read from `context.on('request')`, no init-script wrapper**, `runFlow` waits at least 500 ms before closing the context, and the vendor-sink completeness cross-check stays. Decided by the day-2 matrix (`docs/spikes/capture-matrix.md`): a plain request event loses `Blob` and `File` bodies in Chromium, a route keeps them, and the wrapper missed form submits and workers and made fetch bodies vanish from the events. Capture stays behind one interface so another source can replace it. Not captured: unload sends, `SharedWorker`, a disk-picked file inside `FormData`, `fetchLater()`, WebSocket frames, server forwarding (README limits). Revised 2026-12-18; the original read "init-script wrapper primary" | call, seed 4.5; revised: user, 2026-12-18 |
| 12 | The core is isomorphic: request records in, findings with spans out, no Node APIs | user (seed D3) |
| 13 | The catalogue (main set, hold-out, out-of-matrix set) is authored by **one Opus dispatch**, a different model from the Sonnet detector implementer. A scoped exception to the Sonnet-reviews policy, sanctioned by Markus 2026-12-12: "Opus for the catalogue" | user |
| 14 | **A declared blind spot that is captured is reported "caught although declared".** The Task 2 spike captured Web Worker traffic although it was declared a blind spot. The rule "every declared blind spot is verified missed" is replaced by three outcomes (section 7.2). The gate never drops a captured request to keep a blind spot blind, and no entry is edited or reclassified for it | user, 2026-12-18 |
| 15 | **Requests sent as the page unloads** (`pagehide` or `visibilitychange` during same-origin navigation) can be missed by every capture method measured (0 of 10 seen, 10 of 10 received). They are a **declared blind spot in the catalogue**, not only a README limit. The entry is authored by a blind Opus dispatch like `catalogue/DISPATCH-2.md` (plan Task 8, Step 0), never written or edited by the builder. **Settled (Markus, in chat with the executor session, 2026-12-18, "approved"):** the schema's `via` enum gets an unload value, so the entry is ordinary catalogue data; Task 7's vendors stay unchanged and the demo page's script plays the entry (sends from `pagehide` or `visibilitychange`) only when the entry's data asks for it; the request carries the entry id in a header, the sink records it on its record, and the capture-completeness exemption matches that one record by entry id, never a whole host | user, 2026-12-18 |
| 16 | **A request body over 1 MiB fails the run with exit 3** (`captureIncomplete`). `scan` flags `truncated` but reports nothing past the cap, so without this a canary past the cap passes. The fixture calls `isTruncated` on every request, and `x-demo-dropped` from the sink must be 0 | user, 2026-12-18 |
| 17 | **Prompt findings carry the message index and role** (seed 4.7). Task 12's inspector needs them; the `Violation` change in core is owed to plan Task 9 | user, 2026-12-18 |

## 5. Approaches considered (Leak Lab)

| | What it is | Cost | Trade-off |
|---|---|---|---|
| A. Replay only | Page shows requests captured in two real CI runs; a toggle flips red and green | lowest | Honest and cheap; the viewer can type nothing, and the browser never runs the detector, which strands decision 12 |
| B. Replay and simulate (the seed) | A also runs fake vendor code in the page so values can be edited | +1.5 to 2 days, plus a simulation-equals-capture test | Interactive, but doubles the vendor code path and risks "simulation mistaken for capture" |
| **C. Replay plus "Try the detector" (chosen)** | A, plus a box where any pasted request text is scanned by the same core in the browser | about +0.5 day | One live element, keeps the isomorphic core real, and the differential test (AC8) has a purpose |

Dropped with B: D13's two transports, AC15 (simulation equals capture), and the risk of mistaking simulation for capture. The page therefore says only "captured in CI" (replay) or "scanned in your browser" (paste box).

## 6. Architecture

```mermaid
flowchart TD
  CAT[catalogue/ entries: YAML data, blind-authored] --> VEND
  POL[privacy.policy.yml + JSON Schema] --> EVAL
  subgraph pkg_core[packages/core: isomorphic TypeScript]
    NORM[normalisers] --> MATCH[tokeniser, decoders, hash needles, matcher]
    MATCH --> EVAL[policy evaluator]
  end
  subgraph demo[apps/demo: Node, CI only]
    APP[pre-qualification form + first-party API]
    VEND[5 data-driven mock vendors on *.localhost, each records bodies]
  end
  subgraph fix[packages/fixture: Playwright]
    WRAP[pass-through route + request events]
    GATE[plants canaries, runs core, fails test]
  end
  APP --> VEND
  WRAP --> GATE
  VEND -. completeness cross-check .-> GATE
  GATE --> MATCH
  GATE --> REP[reporters: findings JSON, job summary, annotations]
  REP --> JSON[findings JSON, red run and green run]
  JSON --> SITE[apps/site: Vite + React, static, strict CSP]
  MATCH --> SITE
  SITE --> PAGES[GitHub Pages]
```

- **Repo layout:** `packages/core`, `packages/fixture`, `apps/demo`, `apps/site`, `catalogue/`, `docs/`, `v2-ideas.md`, `privacy.policy.yml`. One npm workspace, one lockfile.
- **Vendors are data-driven.** A vendor interprets a catalogue entry's transform chain as data (encode, hash, wrap, send via body type X). No vendor code is written per entry. This is the precondition for the sealed hold-out (seed 5.2 step 6): the hold-out must run without new vendor code. If implementation shows it cannot, the hold-out is dropped and the Proof screen says so.
- **Run model (calls, from the builder check).** There are two kinds of run, both using the same demo app and fixture:
  1. **Catalogue run:** every catalogue entry (leaks, controls, blind spots) gets **its own page load**, with the entry id set as the active toggle, so each finding is attributed to exactly one entry by construction. Its findings JSON carries `catalogue_results` and feeds the Proof scoreboard.
  2. **Gate runs:** a **green** run (all vendors clean) and a **red** run (the demo PR turns on a stated set of leaks; "one leak" in earlier wording means "a deliberate leak"). These are the real PR checks linked from the README, and the pair the Leak Lab replays.
  Findings JSON follows the seed 7.3 schema plus `catalogue_results` on the catalogue run.
- **Evidence flow into the site.** Runs upload their findings JSON as Actions artifacts. A manual command, `npm run evidence:pull -- <red-run-id> <green-run-id> <catalogue-run-id>`, downloads them with `gh run download`, validates them against the schema, and writes them with each run's number and URL to `apps/site/src/data/`; the result is committed in a normal PR (main is protected). "Latest" means the run ids named in `evidence.json`. Pages deploys from `main` and never fetches at runtime, so the published numbers are reproducible and the linked runs are real.
- **Catalogue schema ownership and capture-driven changes.** The plan author writes the schema on D1 (transport, body type, request part, vendor, AI-prompt placement, transform chain as data). A short Chromium probe on D1 before the blind dispatch confirms which body types and transports can be produced at all. If the D2 matrix later shows a committed entry cannot be realised or captured in Chromium, it is **reclassified** to `blind_spot` or `unrealisable` through a logged changelog entry shown on Proof. That is allowed; editing an entry because the detector misses it is not.
- **"Try the detector" input contract.** The box accepts a raw HTTP request message (request line, headers, blank line, body) or a bare URL (treated as a GET). The host comes from the `Host` header or the URL; findings are evaluated against the published policy, and an unlisted host is a violation under `default: deny`. Input that parses as neither shows an error naming what was expected. AC18 compares the Node and browser findings for the same input.
- **Hold-out logistics.** The blind author (a **different model** from the detector implementer; the implementer defaults to Sonnet, so the catalogue author is one Opus dispatch, confirmed by Markus, decision 13) writes the main set, hold-out and out-of-matrix set. The hold-out file is saved to a folder outside `C:\ClaudeProjects` whose location Markus is told; its SHA-256 is committed with the catalogue PR. At the reveal (end of D6, after code-complete), Markus gives a one-line go-ahead, the file is committed, and CI verifies its hash against the committed one and scores it; the first scoring is recorded and shown on Proof. The reveal blocks only the hold-out number on Proof, not other work, so there is no human stop with no slack.
- **The core runs in three places:** Node (fixture and Vitest), Chromium via `page.evaluate` (differential test), and the browser (paste box). Hashes come from `@noble/hashes`; no Node `crypto`, no `Buffer`.
- **Detector behaviour** is as in seed 4.1 to 4.4 and 4.6 to 4.8 with these reviewer changes adopted (the 1 MB cap is 1 MiB, and a request over it fails the run with exit 3, decision 16): base64 tokens searched as decoded **bytes**; hex needles case-insensitive plus base64url digests; outermost-token spans plus exact innermost spans; 1 MB body cap with a truncated flag; `+` as space only in query and form bodies; **policy and matcher separate** (the policy decides what is a violation).

## 7. The site

Two screens plus docs links. No router beyond hash links; every section has a stable anchor (deep-linkable).

### 7.1 Leak Lab (home)

Replay of the published runs (sketch in the design conversation; the component list is normative):
1. **Header and verdict banner:** FAIL or PASS with icon and word, "Captured by Playwright in CI run #N on DATE" with a link, a toggle between the red and green run, the generated headline sentence, the recording link, and the line "browser-side only; server-side forwarding is out of reach".
2. **Matrix table** (types by vendors). Every cell has an icon and a word (`clean`, `sha256`, `header`, `prompt`); colour is never the only signal. Cells are buttons.
3. **Inspector** for the selected cell: the request (host, part, body type), the matched bytes highlighted, and the decoding chain as an **ordered text list** (typed value, then each transform, then the bytes); for a `prompt` finding also the message index and role (decision 17). The step-through animation is a triggered cut.
4. **Try the detector:** a text area; Scan runs the core in the browser against the run's canaries and shows findings with the same inspector. Offline, no storage, no network. Pasting input is the only user input; a note says to paste throwaway values only.
5. **Policy panel:** `privacy.policy.yml` read-only.

The 60-second elements (banner, headline sentence, toggle, recording link, "browser-side only" line) fit a 1366×650 viewport with no scrolling (AC14).

### 7.2 Proof

The scoreboard, **generated from the findings JSON, never typed**: in-matrix recall by category, hold-out scored once (first-scoring number kept), out-of-matrix adversarial set, controls (false positives), synthetic noise test, declared blind spots with one of three outcomes each (decision 14): **not exercised** (nothing reached the vendor sink; no claim either way), **missed as declared** (reached, no finding), **caught although declared** (reached, and a finding on the entry's host; listed by name, in neither recall nor the controls, and it does not fail the catalogue run). "Reached" means a vendor sink record on the entry's `expectedHost`; a "finding" means a policy violation on that host. Then the catalogue table with its commit order shown by ancestry, links to the red and green runs with their job summaries, the capture matrix, the README limits, and the related-tools table.

### 7.3 Security and honesty of the page

CSP in a `<meta>` as the first element of `<head>`: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; worker-src 'self'; form-action 'none'; base-uri 'none'`. Zero-egress tests run against both the normal build and a test build without the meta tag (seed 7.4), so the code is proven not to egress and the CSP is only the backstop.

### 7.4 Visual design (decision 7: Paper Lab)

Rendered options: `docs/superpowers/specs/mockups/2026-12-12-canary-leak-gate-palette.pdf`. Chosen palette B; semantic tokens, never raw hex in components.

| Token | Light | Dark |
|---|---|---|
| bg | `#FAF7F2` | `#16130E` |
| surface | `#FFFFFF` | `#201C15` |
| text | `#1F2430` | `#F3EDE0` |
| muted | `#55596A` | `#B5AB98` |
| border | `#DDD5C7` | `#3A3426` |
| accent | `#9A5B00` | `#F5B93A` |
| fail | `#B3261E` | `#FF8A80` |
| pass | `#17692F` | `#6FD38A` |
| match highlight | `#FFE066` | `#6B5300` |

Rules for implementers: light and dark are designed together and checked separately (contrast 4.5:1 body, 3:1 large and UI); verdicts carry icon plus word; visible focus ring on every control; minimum 44 px targets; `prefers-reduced-motion` respected and no meaning carried by animation; tabular figures for counts; a table behind every visual. **Implementation tasks for UI must invoke the `frontend-design` skill before the first component is written** (`ui-ux-pro-max` was the research-time pass only).

## 8. Tests and acceptance

Seed AC1 to AC12 and AC13 to AC17 stand with the reviewer amendments, except:
- **Dropped:** AC15 (simulation equals capture; no simulation).
- **Changed:** AC8 differential test runs the catalogue in Node and in Chromium; AC10 DOM numbers equal findings JSON; AC9 zero-egress, in both builds, includes no navigation off-origin and zero `securitypolicyviolation` events; AC14 viewport and 2-click reachability; the HAR-specific nothing-persisted test is replaced by "paste box persists nothing".
- **Changed (2026-12-18, decision 14): AC2.** Its clause "every blind spot verified missed" becomes "every declared blind spot gets one of three outcomes (not exercised, missed as declared, caught although declared), and none of them fails the catalogue run". Recall 100% on in-scope entries, 0 false positives on controls and across the demo run, and 0 findings in the noise test are unchanged. The Proof scoreboard line and Task 10's test follow it.
- **Checked, not changed (2026-12-18, decisions 15 and 16):** no acceptance criterion states what happens to an over-cap body or to an unload send, so none conflicts. AC5 (capture completeness) is extended in effect, not in wording: the completeness check also fails on a truncated body or a non-zero `x-demo-dropped`, exit 3. A legitimate flow with a body over 1 MiB now fails the gate; that is a README limit, and no AC pins the opposite. AC5's wording "every request a mock vendor logged was captured" is narrowed in effect by exempting only those declared blind-spot sends (server forward, WebSocket frame, fetchLater, unload send). AC1 counts "the declared blind spots" without naming them, so the new unload entry needs no AC change.
- **Added:** AC18, the paste box returns the same findings as the Node core for the same input (the differential test over typed text).
- AC1 and AC13 prove order by commit ancestry and hold-out hash, not dates.
- **T2 mitigation in force:** catalogue (and its dispatch prompt and schema) merged before any `packages/core` commit; blind author on a different model from the detector implementer; hold-out file kept by Markus outside `C:\ClaudeProjects` until the reveal, then scored once; no catalogue entry edited to fit the detector, only for a bug in the entry, logged on Proof. **Exception:** the unload-send entry (dispatch 3) lands after `packages/core` has merged; its blindness rests on the prompt's read list excluding `packages/`, `docs/`, `scripts/` and `tests/`, and Proof shows it as added after the detector, with its CHANGELOG row.
- Unit, property (depth at most 3) and synthetic-noise (0 findings over at least 10,000 requests) tests in Vitest; Playwright tests for the fixture, capture completeness (body bytes compared, every body type in the matrix) and the site.

## 9. Schedule, cut ladder and freeze

**2026-12-31 (Markus):** v1 is done and the freeze is dropped. The freeze entry in the README is no longer required, and work may continue at any time. The rest of this section records how v1 was scheduled.

**8 build days against a reviewer estimate of about 9 to 15 after these cuts.** The low end does not fit with no slack, so the plan expects cuts to fire, and says so up front.

| Day | Work |
|---|---|
| D1 Mon 12-14 | Task 0: toolchain bootstrap (Husky, commitlint, ESLint, Prettier, gitleaks, CI, CodeQL, empty Pages deploy); committed catalogue schema and dispatch prompt; blind catalogue dispatch; catalogue PR; hold-out hash committed, file handed to Markus; `v2-ideas.md` |
| D2 Tue 12-15 | Capture spike and `capture-matrix.md` |
| D3 Wed 12-16 | Core: normalisers, decoders, hash needles |
| D4 Thu 12-17 | Core: matcher, spans and chains, property and noise tests; policy schema and evaluator |
| D5 Fri 12-18 | Data-driven vendors, fixture and route capture, completeness test, reporters, catalogue run and scoring workflow. **Checkpoint 1: catalogue job green on CI by end of day, else UI stops until it is** |
| D6 Mon 12-21 | Real red and green PR runs, evidence pull; hold-out reveal and single scoring; Leak Lab shell |
| D7 Tue 12-22 | Matrix, inspector, Proof, paste box, site tests. **Checkpoint 2: code complete by end of day or take the next trigger** |
| D8 Wed 12-23 | README with limits and related-tools table, review fixes, code complete |
| Sun 12-27 | Recording, hold-out follow-ups, Markus's human checks, freeze entry in the README (is post-v1 work inside the budget?) |

**Cut ladder (user-approved).** Taken on day 1: policy playground; flow graph (matrix table instead); JUnit; Bring-your-own-HAR; simulated vendor transport. Triggered, in order: AI-prompt label (keep the AI vendor as an ordinary finding); property tests reduced to one generator; step-through inspector (text chain only); paste box; Firefox cross-check. **Never cut:** detector with its full matrix and normalisers, catalogue (committed first, with controls), hold-out scoring, policy validator, fixture, CI gate with red and green run, JSON and job-summary reporters, Proof scoreboard, capture matrix and completeness test, zero-egress test, README limits. Every cut is recorded with its date in `v2-ideas.md`; the freeze date does not move.

## 10. Risks

- **Schedule** (above). Mitigation: ladder and two checkpoints; review rounds budgeted inside the estimate; Standard-tier review depth, Sonnet reviews.
- **Capture gap**: Chromium and WebKit lose `Blob`/`File` bodies from plain request events. Mitigation: the D2 spike found that a pass-through route keeps them; route capture plus the vendor sink, and the completeness test fails with exit code 3. What it still does not see (unload sends, `SharedWorker`, a disk-picked file inside `FormData`) is declared or a README limit; and a send that never reaches the sink is invisible to the completeness check.
- **Hold-out cannot run without vendor code** (section 6): dropped with disclosure if so.
- **Playwright PR #41888 (async body getters)**: closed without merging on 2026-08-10, so it is no longer a risk; capture stays behind one interface, and nothing is rebuilt inside the window.
- **Packaging, not invention**: README leads with the capture matrix, the gate and the measured catalogue; names prior art.
- **Fake-vendor realism**: at least 4 catalogue entries copy a cited vendor payload shape.

## 11. Left to the builder

Exact catalogue entries (the blind author decides); the day-2 capture design if the matrix surprises; file-level layout inside the packages; JSON Schema details; component internals within section 7; how the red-run PR is staged (a branch that turns one leak on, left open or closed with a link).

## 12. Decisions record

| Question | Chosen | Why | Tradeoff accepted |
|---|---|---|---|
| Leak Lab approach | C: replay plus paste box | cheapest honest design that keeps the isomorphic core live | no editable simulated vendors |
| Palette | B, Paper Lab ✅ CHOSEN | distinctive, on-theme canary highlight, passes contrast in both modes | less conventional than a dev-tool blue |
| Palette rejected | A Ink and Signal; C Terminal | calmer but generic; familiar but most generic | none |
| Weekends | do not count | Markus | 8 days, heavy cuts |
| HAR screen | out of v1 | riskiest, least verifiable | requested direction deferred |
