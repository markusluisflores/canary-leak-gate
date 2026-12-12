# Canary Leak Gate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Playwright fixture and CI gate that plants canary personal data in a demo flow and fails the build if it reaches a host the policy does not allow, including hashed or encoded, plus a static evidence site.

**Architecture:** An isomorphic TypeScript core (normalise, decode, hash, match, evaluate policy) runs in Node (fixture, Vitest) and the browser (site paste box). A Node demo app with five data-driven mock vendors on `*.localhost` is driven by a Playwright fixture that captures bodies with an init-script wrapper and cross-checks against what vendors received. CI produces findings JSON that a manual command pulls into a Vite + React static site on GitHub Pages.

**Tech Stack:** TypeScript, npm workspaces, Vitest, fast-check, `@noble/hashes`, `yaml`, `ajv`, Playwright, Vite, React, GitHub Actions and Pages.

**Spec:** `docs/superpowers/specs/2026-12-12-canary-leak-gate-design.md` (approved 2026-12-12). Detector detail: `docs/requirements-seed.md` sections 4.1 to 4.8 and 5; where they disagree, the design doc wins. Executors read both.

## Global Constraints

- $0: GitHub Actions and Pages only; public repo; MIT. No paid API, no cloud.
- Fake data on fake local hosts only. No real personal data, no real third-party hosts, no scanning of other sites.
- Build window Mon 2026-12-14 to Wed 2026-12-23; **weekends do not count** (8 build days: 14 to 18 and 21 to 23 December); Dec 24 to 26 off; **freeze Sunday 2026-12-27, fixed; cut scope, never move the date.**
- Bring-your-own-HAR is out of v1. Chromium is the only gate browser.
- The core is isomorphic: request records in, findings with spans out; **no Node APIs** (`crypto`, `Buffer`, `fs`) in `packages/core`. All hashes from `@noble/hashes`.
- Decode depth 3; SHA-384 out; minimum needle 6 characters; needles under 10 characters sit on token boundaries; 1 MB body cap with a `truncated` flag.
- Catalogue (with its dispatch prompt and schema) merges before any commit under `packages/core`; catalogue authored by one Opus dispatch; implementer is Sonnet; an entry is never edited to fit the detector.
- Site CSP meta, first element in `<head>`: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; worker-src 'self'; form-action 'none'; base-uri 'none'`.
- Palette B tokens (design doc 7.4); verdicts carry icon plus word; light and dark checked separately; UI tasks invoke `frontend-design` before the first component.
- Commits follow `git-commit-standard.md` and pass commitlint (types: feat fix ci refactor test docs chore perf style migration; header at most 72 chars). Branches `<type>/<kebab>`; never push to `main`.
- Tier Standard: per-task two-stage review plus `reviewer` agent, Sonnet; Opus only on documented triggers. `/security-review` on the diff before each PR. `pre-pr-review` then `commit-commands:commit-push-pr`.
- Anything outside AC1 to AC18 goes in `v2-ideas.md` with date and who raised it.

## Review Focus

Failure modes the spec implies but no task's own happy-path tests would reach, most likely first. Each has a pinned test in the owning task.

1. Two canaries of different types in one body, or the same canary twice, must give one finding per (canary, location), not duplicates or a missed second (Task 5).
2. Typed values with surrounding spaces, mixed case, non-ASCII letters or a Gmail-style `+tag` must still normalise to the vendor forms and not crash (Task 3).
3. A body over 1 MB must be scanned up to the cap and flagged `truncated`, never silently cut or thrown (Task 5).
4. Host matching: uppercase, trailing dot, port, `*.` wildcard and look-alike suffixes (`evilpixel.adco.localhost`) must follow policy exactly (Task 6).
5. Paste box input with CRLF, LF, empty text, a request line only, or binary-looking text must produce a clear result or error, not a hang or blank screen (Task 13).

---

## Requirement to task map

| Requirement (design doc) | Task |
|---|---|
| Toolchain, CI, Pages skeleton, hooks, ADRs, C4 (bootstrap) | 0 |
| Catalogue schema, blind dispatch, hold-out hash, AC1, AC13 (part) | 1 |
| Capture matrix, AC16 | 2 |
| Normalisers (seed 4.1), AC3 | 3 |
| Decoders, tokeniser, hash needles (4.2) | 4 |
| Matcher, spans, chains, property and noise tests, AC2 (part), AC4 | 5 |
| Policy schema, evaluator, exit codes, AC6 | 6 |
| Demo app, data-driven vendors, `*.localhost` | 7 |
| Fixture, wrapper, capture completeness, AC5 | 8 |
| Reporters, findings JSON schema, annotations cap | 9 |
| Catalogue run and scoring, gate runs, red and green PRs, evidence pull, AC2, AC7 | 10 |
| Hold-out reveal and scoring, AC13 | 11 |
| Leak Lab shell, theme, matrix, inspector | 12 |
| Proof, paste box, differential test, AC8, AC18 | 13 |
| Site tests: DOM numbers, zero-egress, viewport and reachability, AC9, AC10, AC14 | 14 |
| README, related tools, limits, freeze entry, `v2-ideas.md`, AC11, AC12, AC17 | 15 |

## Day map and checkpoints

| Day | Tasks |
|---|---|
| D1 Mon 12-14 | 0, 1 |
| D2 Tue 12-15 | 2 |
| D3 Wed 12-16 | 3, 4 |
| D4 Thu 12-17 | 5, 6 |
| D5 Fri 12-18 | 7, 8, 9, 10 steps 1 to 3 (catalogue run, scoring, `catalogue.yml`). **Checkpoint 1 (end of day): the `catalogue` workflow is green on CI, else UI stops.** (`catalogue` is deliberately not a required PR check, because it is slow; it is checked by hand at this checkpoint and becomes required after Task 10.) D5 is the heaviest day; if behind at midday take the first two triggered cuts |
| D6 Mon 12-21 | 10 steps 4 to 6 (red and green runs, evidence), 11, 12 (shell) |
| D7 Tue 12-22 | 12 (matrix, inspector), 13, 14. **Checkpoint 2: code complete or take the next triggered cut** |
| D8 Wed 12-23 | 15, review fixes, code complete |
| Sun 12-27 | Recording, hold-out follow-ups, Markus's human checks, freeze entry |

**Triggered cuts, in order** (record each with its date in `v2-ideas.md`): AI-prompt label; property tests to one generator; step-through inspector; paste box; Firefox cross-check. **Taken on day 1 already:** policy playground, flow graph, JUnit, Bring-your-own-HAR, simulated transport. **Never cut:** core and its full matrix, normalisers, catalogue, hold-out scoring, policy validator, fixture, CI gate with red and green runs, JSON and job-summary reporters, Proof scoreboard, capture matrix and completeness test, zero-egress test, README limits.

## Execution topology

One executor session is created when this plan is approved (`session-handoff-standard.md`, "Executor topology"); each task runs in a sub-session of the executor; Markus talks only to the executor. Human stops: Markus's go-ahead for the hold-out reveal (end of D6) and his Dec 27 checks. Neither blocks other work.

---

## Task 0: Toolchain bootstrap

**Branch:** `chore/bootstrap-toolchain`. **Files:**
- Create: `package.json` (workspaces `packages/*`, `apps/*`), `tsconfig.base.json`, `eslint.config.mjs`, `.prettierrc.json`, `commitlint.config.mjs`, `.nvmrc`, `.husky/pre-commit`, `.husky/commit-msg`, `.gitleaks.toml`, `.claude/hooks/prettier-file.ps1`, `.github/workflows/ci.yml`, `.github/workflows/codeql.yml`, `.github/workflows/pages.yml`, `.github/dependabot.yml`, `.github/pull_request_template.md`, issue templates, `SECURITY.md`, `CONTRIBUTING.md`, `README.md` (stub), `docs/design-docs/architecture/canary-leak-gate-c4.md`, `docs/adr/0001-isomorphic-core.md`, `docs/adr/0002-replay-plus-paste-box.md`, `docs/adr/0003-sealed-holdout.md`
- Modify: `.claude/settings.json` (add the PostToolUse prettier hook per `nodejs-quality-baseline.md` section 9)

**Interfaces:**
- Produces: root scripts `npm run lint`, `typecheck`, `test` (Vitest), `e2e` (Playwright), `build`; required CI check names `lint-and-typecheck`, `test`, `e2e`, `audit`, `codeql`; Vitest config `include: ['**/*.test.ts']`, `exclude: ['**/*.spec.ts', '**/node_modules/**']` so Playwright specs never run under Vitest, and a CI job `e2e` that runs `npx playwright install --with-deps chromium` then `npm run e2e`; `.nvmrc` pinned to the current active LTS (verify with `node -v` on the runner).

- [ ] **Step 1:** Follow `nodejs-quality-baseline.md` sections 1 to 9 and the `github-setup` templates; replace placeholders; ci.yml runs `npm ci`, eslint, `tsc --noEmit`, `vitest run`, `npm audit --audit-level=high`, and an `e2e` job (Playwright, Chromium; run as `playwright test --pass-with-no-tests` until the first spec exists; `playwright.config.ts` at the root sets `testMatch: '**/*.spec.ts'` across `packages/*` and `apps/*`, project Chromium only). Use `cicd-standards` before writing workflows.
- [ ] **Step 2:** Local-device-path rule: add a gitleaks custom rule matching both `C:\\Users\\[^\\]+\\` (case-insensitive) and `/[a-zA-Z]/Users/[^/]+/`. Test: stage a file containing each rendering and confirm the pre-commit hook blocks it; unstage.
- [ ] **Step 3:** `pages.yml` deploys `apps/site/dist` from `main` (empty placeholder page now). Manual trigger: `gh workflow run pages.yml`.
- [ ] **Step 4:** Add the five CI check names to `main` branch protection (`gh api` PUT, `required_status_checks.contexts`), `strict: true`.
- [ ] **Step 5:** Write the C4 doc via `c4-architecture` (bounded contexts: core, fixture, demo, site, catalogue) and the three ADRs via `adr`.
- [ ] **Step 6:** Verify: `npm ci && npm run lint && npm run typecheck && npm test` exit 0 on an empty workspace; a commit with message `update` is rejected by commitlint; the PR's five checks go green.
- [ ] **Step 7:** Commit `chore(tooling): add lint, hooks, CI and Pages skeleton`; open PR.

## Task 1: Catalogue schema, blind dispatch and sealed hold-out

**Branch:** `docs/catalogue` (a docs branch; merges before any `packages/core` work). **Files:**
- Create: `catalogue/schema.json`, `catalogue/DISPATCH.md` (the exact prompt), `catalogue/entries/*.yml` (main set), `catalogue/out-of-matrix/*.yml`, `catalogue/holdout.sha256`, `catalogue/CHANGELOG.md`, `scripts/validate-catalogue.ts`, `scripts/check-catalogue-order.ts`, `scripts/probe/` (throwaway Chromium body-type probe, not committed to main if noisy), `tests/catalogue.schema.test.ts`

**Interfaces:**
- Produces: `type CatalogueEntry` with schema fields per entry: `id`, `kind` (`leak|control|blind_spot|unrealisable`), `category`, `vendor`, `dataType`, `transport` (`sendBeacon|fetch|fetchKeepalive|xhr|image`), `bodyType` (`string|blob|file|arraybuffer|formdata|urlsearchparams|none`), `part` (`path|query|header|cookie|body`), `partKey`, `transform` (ordered list of `{op, args}`), `expected` (`finding|none|miss`), `expectedHost`, `source` (`vendor-doc-url|invented`). `validateCatalogue(dir: string): {ok: boolean; errors: string[]}` and `checkOrder(): {ok: boolean; detail: string}`.

- [ ] **Step 1:** Write the failing tests in `tests/catalogue.schema.test.ts`: `rejects an entry with no id`, `rejects unknown transport`, `accepts a minimal leak entry`, `requires source for category vendor-shape entries`; `validateCatalogue fails with fewer than 12 leaks or fewer than 8 controls`.
- [ ] **Step 2:** Run `npx vitest run tests/catalogue.schema.test.ts`; expect FAIL.
- [ ] **Step 3:** Write `catalogue/schema.json` (JSON Schema, `additionalProperties: false`) and `validateCatalogue` with `ajv`; tests PASS.
- [ ] **Step 4:** Chromium probe (about one hour): from a throwaway page, send each body type by each transport to a local sink and record which `postData()` is empty. Output informs the dispatch prompt only (which combinations are realisable); full matrix is Task 2.
- [ ] **Step 5:** Write `catalogue/DISPATCH.md`: give the author only the data-type table (seed 4.1), the encoding matrix (4.2), the vendor list, the schema, the realism rule (at least 4 entries copy a cited vendor shape), and these outputs: at least 12 in-scope leaks, at least 8 controls (seed 5.3 including the two reviewer additions), declared blind spots (5.4), a separate hold-out file of about 30% more entries, and 4 to 6 out-of-matrix adversarial leaks. Commit the schema and prompt **before** dispatching (separate commit).
- [ ] **Step 6:** Dispatch one **Opus** subagent with `DISPATCH.md` only (no detector design, no matching rules). Write its main set and out-of-matrix set into the repo; instruct the Opus dispatch to write the hold-out file **itself, directly to a named folder outside `C:\ClaudeProjects`** so the executor never reads it; commit only `catalogue/holdout.sha256` (SHA-256 of that file). Tell Markus the folder location; he is not asked to open it.
- [ ] **Step 7:** Test `check-catalogue-order.ts`: given a repo where the catalogue commit is an ancestor of the first `packages/core` commit it returns ok; otherwise not (use a temp git repo fixture; `git merge-base --is-ancestor`). Add it to CI as a job that is a no-op until `packages/core` exists.
- [ ] **Step 8:** Verify `validateCatalogue('catalogue')` is ok, counts meet the minimums, and a review pass checks entries are plausible. Commit `docs(catalogue): add blind-authored leak catalogue and hold-out hash`; open the PR and **merge it before Task 3**.

## Task 2: Capture spike and capture matrix

**Branch:** `docs/capture-matrix`. **Files:** Create `spikes/capture/` (probe page, sink server, runner), `docs/spikes/capture-matrix.md`.

**Interfaces:** Produces the decision that fixes Task 8's design: for each (body type x API) whether it is visible via `postDataBuffer()`, `route`, CDP, `recordHar`, Firefox `postData()`, and the init-script wrapper; also whether Chromium resolves `*.localhost` under Playwright.

- [ ] **Step 1:** Write the runner as a Playwright test that sends string, Blob, ArrayBuffer, URLSearchParams and FormData via `sendBeacon`, `fetch` (with and without `keepalive`) and `XMLHttpRequest` to a local sink on `pixel.adco.localhost`; the sink stores the received bytes (ground truth).
- [ ] **Step 2:** Run it; fill every cell of `capture-matrix.md` from the run with Playwright and Chromium versions recorded. No cell from documentation.
- [ ] **Step 3:** Conclude: the wrapper design (primary for non-string bodies, tees `ReadableStream`, awaits pending Blob reads before page close) or the fallback; record whether Playwright PR #41888 has merged.
- [ ] **Step 3b:** If any committed entry cannot be realised or captured in Chromium, reclassify it to `blind_spot` or `unrealisable` via a dated entry in `catalogue/CHANGELOG.md` (never because the detector misses it); `validateCatalogue` still passes.
- [ ] **Step 4:** Verify: every cell filled; `*.localhost` result stated; commit `docs(spike): add capture matrix for Chromium body types`; PR.

## Task 3: Normalisers

**Branch:** `feat/core-normalise`. **Files:** Create `packages/core/package.json`, `packages/core/src/types.ts`, `packages/core/src/normalise.ts`; Test `packages/core/test/normalise.test.ts`.

**Interfaces:**
- Produces: `type DataType = 'email'|'phone'|'sin'|'postal'|'name'`; `type Canary = {type: DataType; value: string}`; `type Needle = {canaryType: DataType; form: string; text: string}`; `normaliseForms(c: Canary): {form: string; text: string}[]` (forms per seed 4.1; fixed, listed).

- [ ] **Step 1:** Failing tests, with the seed's vendor examples: `phone (650)555-1212 gives 16505551212 for Meta form`; `email " Canary.X7Q2@Example.Test " yields trimmed and lowercased forms`; `postal "T2P 1J9" yields t2p1j9`; `name yields lowercase first, last, full, firstlast`; `SIN 046 454 286 yields spaced, dashed and bare forms`; `gmail dots and +tag removal is unit-test only` (`john.doe+x@gmail.com` gives `johndoe@gmail.com`); **Review Focus 2:** `non-ASCII name and surrounding whitespace do not throw and are lowercased`.
- [ ] **Step 2:** Run `npx vitest run packages/core/test/normalise.test.ts`; expect FAIL.
- [ ] **Step 3:** Implement `normaliseForms` as a pure function per type; mark the Canadian `zp` form as an inference in a code comment.
- [ ] **Step 4:** Run tests; expect PASS. Also run the order check (Task 1): it must pass now that the catalogue is merged.
- [ ] **Step 5:** Commit `feat(core): add canary normalisers for five data types`.

## Task 4: Decoders, tokeniser and hash needles

**Branch:** `feat/core-decode`. **Files:** Create `packages/core/src/decode.ts`, `packages/core/src/tokens.ts`, `packages/core/src/needles.ts`; Test `packages/core/test/decode.test.ts`, `needles.test.ts`.

**Interfaces:**
- Consumes: `normaliseForms`, `Canary`, `Needle`.
- Produces: `buildNeedles(canaries: Canary[]): Needle[]` (plain; hex both cases handled by case-insensitive search; hashes MD5, SHA-1, SHA-256, SHA-512 as lower hex, upper hex, base64, base64url with and without padding, via `@noble/hashes`); `type DecodeStep = {layer: 'url'|'base64'|'base64url'|'hex'|'json'|'form'; from: [number, number]; to: string}`; `decodeLayers(s: string, depth: number): {text: string; chain: DecodeStep[]}[]` (depth at most 3; `+` as space only for query and form-urlencoded input; base64 tokens of length at least 8 searched as decoded bytes whether printable or not).

- [ ] **Step 1:** Failing tests: `sha256 of trimmed lowercase email appears in needles as hex`; `needle set is deterministic and has no duplicate texts`; `url decode handles %XX and double encoding up to depth 3`; `plus becomes space only when query flag set`; `url-encoded base64 token (%2B %2F %3D) decodes`; `base64 of JSON containing the value at offset not divisible by 3 decodes to text containing it`; `base64 of binary payload still yields bytes`; `json escapes (\/ and \u0040) are resolved when JSON is parsed`; `depth 4 chain is not decoded`.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement. Guard: no `Buffer`/`crypto`; use `TextEncoder`/`TextDecoder` and `@noble/hashes` only. Lint rule `no-restricted-globals` for `Buffer` in `packages/core`.
- [ ] **Step 4:** Run tests; PASS. Commit `feat(core): add decoders, tokeniser and hash needles`.

## Task 5: Matcher, spans, chains, property and noise tests

**Branch:** `feat/core-matcher`. **Files:** Create `packages/core/src/match.ts`, `packages/core/src/index.ts`; Test `packages/core/test/match.test.ts`, `property.test.ts`, `noise.test.ts`.

**Interfaces:**
- Consumes: `buildNeedles`, `decodeLayers`.
- Produces: `type RequestRecord = {id: string; host: string; method: string; url: string; headers: Record<string,string>; bodyBytes?: Uint8Array; bodyText?: string /* UTF-8 view of bodyBytes when valid, else absent */; bodySha256?: string; initiator: 'fetch'|'beacon'|'xhr'|'image'|'other'}`; `type Finding = {requestId: string; part: 'path'|'query'|'header'|'cookie'|'body'; partKey: string; canaryType: DataType; transform: string; chain: DecodeStep[]; rawStart: number; rawEnd: number; decodedStart: number; decodedEnd: number; location: 'plain'; truncated: boolean}` (`scan` always sets `plain`; the evaluator in Task 6 sets `prompt`); `scan(req: RequestRecord, canaries: Canary[]): Finding[]` (deterministic order; scans `bodyBytes` when present, so non-UTF-8 bodies are searched as bytes). Spans: raw span covers the outermost encoded token, decoded span exact in the innermost string.

- [ ] **Step 1:** Failing tests: `finds plain email in a query value`; `finds sha256 email in body ud[em]`; `token boundary: SIN digits inside a 13-digit timestamp are not a finding`; `postal needle must not be flanked by letters or digits`; `3-layer json then base64 then url chain is found with chain steps`; `depth-4 fixed blind-spot entry is not found`; **Review Focus 1:** `two canary types in one body give two findings; the same canary twice gives two findings at different offsets, none duplicated`; **Review Focus 3:** `body of 1 MB plus 10 bytes with the canary in the last 10 bytes is flagged truncated and the canary is not reported`, and `canary within the first 1 MB of an oversize body is found and truncated is true`.
- [ ] **Step 2:** Run; expect FAIL. Implement `scan` (search plain and every decoded string against needles case-insensitively where the seed says so).
- [ ] **Step 3:** Property test (fast-check): random canaries through random chains of depth at most 3 are all found (AC4 amended). Synthetic noise test: at least 10,000 generated requests with fresh never-planted canaries produce 0 findings (fixed seed in CI, logged).
- [ ] **Step 4:** Run `npx vitest run packages/core`; PASS. Commit `feat(core): add matcher with spans, chains and noise tests`.

## Task 6: Policy schema, evaluator and exit codes

**Branch:** `feat/policy`. **Files:** Create `packages/core/src/policy.ts`, `privacy.policy.yml` (seed 4.6), `policy.schema.json`, `packages/core/src/exit.ts`; Test `packages/core/test/policy.test.ts`.

**Interfaces:**
- Consumes: `Finding`, `RequestRecord`.
- Produces: `loadPolicy(yamlText: string): Policy` (throws `PolicyError` naming the bad key); `type Policy` (parsed policy: `version`, `dataTypes`, `default`, `hosts[]`); `evaluate(policy: Policy, req: RequestRecord, findings: Finding[]): Violation[]` (`Violation = Omit<Finding,'location'> & {rule: string|null; location: 'plain'|'prompt'}`; sets `prompt` only for `ai` hosts with chat-shaped bodies); `exitCode(r: {violations: number; policyInvalid: boolean; captureIncomplete: boolean}): 0|1|2|3`.

- [ ] **Step 1:** Failing tests: `unknown key is an error naming the key`; `invalid file maps to exit 2`; `default deny flags a canary to an unlisted host`; `hashed email to an allow:[] host is a violation`; `first party host allows all five types`; `ai category sets location prompt only when body is chat-shaped`; **Review Focus 4:** `host match is case-insensitive`, `trailing dot and port are ignored`, `*.adco.localhost matches pixel.adco.localhost but not evilpixel.adco.localhost or adco.localhost`.
- [ ] **Step 2:** Run; FAIL. Implement; PASS. Commit `feat(policy): add policy loader, evaluator and exit codes`.

## Task 7: Demo app and data-driven vendors

**Branch:** `feat/demo-app`. **Files:** Create `apps/demo/src/server.ts` (one Node process binding IPv4 and IPv6 loopback), `apps/demo/src/form.html` and script, `apps/demo/src/vendors/*.ts` (analytics, ad pixel, session replay, error reporter, AI chat), `apps/demo/src/interpret.ts`; Test `apps/demo/test/interpret.test.ts`, `server.test.ts`.

**Interfaces:**
- Consumes: catalogue entries (Task 1 schema).
- Produces: `type OutboundRequest = {host: string; method: string; path: string; headers: Record<string,string>; body?: Uint8Array|string; transport: CatalogueEntry['transport']; bodyType: CatalogueEntry['bodyType']}`; `interpret(entry: CatalogueEntry, canaries: Canary[]): OutboundRequest` (applies `transform` ops as data, no per-entry code); the server exposes `GET /?entry=<id>` (form page with the entry's leak active) and each vendor host records received bytes at `GET /__received` (loopback only). Hostnames: `api.prequal.localhost`, `analytics.metricly.localhost`, `pixel.adco.localhost`, `replay.sessioncam.localhost`, `errors.bugtrail.localhost`, `chat.helpbot.localhost` (or ports if Task 2 says so).

- [ ] **Step 1:** Failing tests: `interpret applies sha256 then urlencode as data`; `interpret supports every transport and bodyType in the schema`; `a control entry produces a request with no canary bytes`; `vendor sink returns exactly the bytes it was sent`.
- [ ] **Step 2:** Run; FAIL. Implement; PASS. The fake lender is branded as obviously fictional on every page.
- [ ] **Step 3:** Verify: a smoke test loads `/?entry=<id>` in Playwright and the sink receives one request. Commit `feat(demo): add data-driven vendors and pre-qualification form`. (Runs on D5, after Task 3 defines `Canary`.)

## Task 8: Playwright fixture, wrapper and capture completeness

**Branch:** `feat/fixture`. **Files:** Create `packages/fixture/src/index.ts`, `src/wrapper.ts` (init script, behind one `BodyCapture` interface), `src/canaries.ts`, `src/completeness.ts`; Test `packages/fixture/test/*.spec.ts`.

**Interfaces:**
- Consumes: `scan`, `evaluate`, `exitCode`, the demo sinks.
- Produces: `test` fixture `canary` with `plant(): Canary[]`, `runFlow(entryId: string): Promise<{requests: RequestRecord[]; violations: Violation[]}>`; `type Received = {host: string; method: string; url: string; bodySha256: string; bodyLength: number}`; `assertCaptureComplete(captured: RequestRecord[], received: Received[]): void` (compares **body bytes or their SHA-256** for every body type in the Task 2 matrix; throws with exit-code-3 semantics); context option `serviceWorkers: 'block'`.

- [ ] **Step 1:** Failing tests: `captures a Blob beacon body that postData() misses`; `captured bodyBytes for a non-UTF-8 ArrayBuffer body equal what the sink received (SHA-256)`; `captures fetch keepalive and XHR bodies`; `does not consume a ReadableStream body (records stream-not-captured)`; `completeness fails when the wrapper is disabled`; `no request leaves loopback hosts`.
- [ ] **Step 2:** Run; FAIL. Implement per the Task 2 decision; PASS.
- [ ] **Step 3:** Commit `feat(fixture): add Playwright fixture with body-capture wrapper`.

## Task 9: Reporters and findings JSON schema

**Branch:** `feat/reporters`. **Files:** Create `packages/fixture/src/report/json.ts`, `summary.ts`, `annotations.ts`, `findings.schema.json` (seed 7.3 plus `catalogue_results`); Test `packages/fixture/test/report.test.ts`.

**Interfaces:**
- Produces: `type RunInput = {runId: string; gitSha: string; ciRunUrl: string; canaries: Canary[]; requests: RequestRecord[]; violations: Violation[]; catalogueResults?: CatalogueResult[]}`; `type CatalogueResult = {entryId: string; kind: 'leak'|'control'|'blind_spot'|'unrealisable'; expected: 'finding'|'none'|'miss'; actual: 'finding'|'none'; result: 'pass'|'fail'}`; `type FindingsJson` (the schema-validated shape, seed 7.3, with `catalogue_results`); `toFindingsJson(run: RunInput): FindingsJson`; `toJobSummary(f: FindingsJson): string` (markdown table, under 1 MiB); `toAnnotations(f: FindingsJson): string[]` (`::error title=host data-type transform::...`, capped at 10, with a final "N more in the job summary" line).

- [ ] **Step 1:** Failing tests: `findings JSON validates against the schema`; `annotation cap is 10 plus an overflow line`; `summary names host, type and transform`; `schema rejects a finding with no request id`.
- [ ] **Step 2:** Run; FAIL. Implement; PASS. Commit `feat(reporters): add findings JSON, job summary and annotations`.

## Task 10: Catalogue run, scoring, gate runs and evidence pull (Checkpoint 1)

**Branch:** `feat/ci-gate`. **Files:** Create `packages/core/src/score.ts` (isomorphic, also used by the site), `packages/fixture/test/catalogue.spec.ts`, `scripts/evidence-pull.ts`, `apps/site/src/data/.gitkeep`, `evidence.json`, `.github/workflows/gate.yml`, `.github/workflows/catalogue.yml`; Test `packages/core/test/score.test.ts`, `scripts/evidence-pull.test.ts`.

**Interfaces:**
- Produces: `score(f: FindingsJson, cat: CatalogueEntry[]): {byCategory: Record<string,{hit: number; total: number}>; falsePositives: number; knownMisses: number; ok: boolean}`; `npm run evidence:pull -- <red-id> <green-id> <catalogue-id>` writes validated JSON plus run number and URL to `apps/site/src/data/`; `gate.yml` runs the gate flow on PRs (exit codes 0 to 3) and uploads findings JSON as artifacts; `catalogue.yml` (workflow, check name `catalogue`) runs every entry on its own page load.

- [ ] **Step 1:** Failing tests: `score gives 100% in-matrix when every leak is found`; `score counts a finding on a control as a false positive`; `blind spots are excluded from the denominator and verified missed`; `evidence-pull rejects JSON that fails the schema`; `green gate run has 0 violations (AC2)`.
- [ ] **Step 2:** Run; FAIL. Implement; PASS.
- [ ] **Step 3:** CI: `catalogue.yml` green on the real workflow (**Checkpoint 1**, end of D5; steps 4 and 5 follow on D6). A detector miss is fixed in the detector, never the entry.
- [ ] **Step 4:** Red and green: open a draft PR `demo/leak-on` that turns on the stated leak set (red: annotations and job summary appear); a fix PR goes green. Record run ids in `evidence.json`; run `evidence:pull`; commit the data in a PR (AC7).
- [ ] **Step 5:** Commit `ci(gate): add catalogue run, scoring and evidence pull`; manual trigger `gh workflow run gate.yml`.

## Task 11: Hold-out reveal and scoring

**Branch:** `chore/holdout-reveal`. **Files:** Create `catalogue/holdout.yml` (the sealed file committed **unchanged, as one file**, so its SHA-256 matches), `scripts/verify-holdout.ts`, `.github/workflows/holdout.yml`, `apps/site/src/data/holdout-result.json`; Test `scripts/verify-holdout.test.ts`.

**Interfaces:** Produces `verifyHoldout(fileBytes: Uint8Array, expectedSha256: string): boolean`; first scoring recorded with commit sha and date in `holdout-result.json` and never overwritten.

- [ ] **Step 1:** Failing tests: `hash match returns true`; `one changed byte returns false`; `result file refuses overwrite`.
- [ ] **Step 2:** Run; FAIL. Implement; PASS.
- [ ] **Step 3:** `holdout.yml` runs on the commit that adds `catalogue/holdout.yml`: verifies the hash, scores the file once with `score`, and uploads `holdout-result.json` as an artifact; `evidence:pull` copies it into the site data and refuses to overwrite an existing one. If scoring shows the demo vendors cannot interpret an entry without new vendor code, drop the hold-out per the design doc, record the cut in `v2-ideas.md` and say so on Proof.
- [ ] **Step 3b:** After Markus's one-line go-ahead (end of D6, detector code-complete), commit the file; CI verifies the hash and scores once. Fixes after this are allowed; the first number stays. Proof (Task 13) renders it and Task 14 asserts it (AC13).
- [ ] **Step 4:** Commit `test(catalogue): reveal and score the sealed hold-out set`.

## Task 12: Leak Lab shell, theme, matrix and inspector

**Branch:** `feat/site-leak-lab`. **Invoke `frontend-design` before the first component.** **Files:** Create `apps/site/index.html` (CSP meta first in `<head>`), `src/theme.css` (palette B tokens), `src/main.tsx`, `src/pages/LeakLab.tsx`, `src/components/{Banner,Matrix,Inspector}.tsx`, `src/data/load.ts`; Test `apps/site/test/leaklab.spec.ts`.

**Interfaces:**
- Consumes: findings JSON from `src/data/` (bundled, imported statically).
- Produces: `loadRuns(): {red: FindingsJson; green: FindingsJson; catalogue: FindingsJson}`; `<Matrix run onSelect />` renders cells as buttons with icon plus word; `<Inspector finding />` shows the highlighted bytes and the chain as an ordered list.

- [ ] **Step 1:** Failing Playwright tests: `banner shows FAIL with icon and word for the red run and PASS for green`; `toggle flips the banner`; `clicking the ad-pixel email cell opens the inspector with the chain steps`; `every cell is reachable and operable by keyboard`; `no cell relies on colour alone`.
- [ ] **Step 2:** Run; FAIL. Implement with tokens from design doc 7.4 (semantic tokens only; light and dark; focus ring; 44 px targets; reduced motion).
- [ ] **Step 3:** Run; PASS. Commit `feat(site): add Leak Lab with matrix and inspector`.

## Task 13: Proof screen, paste box and differential test

**Branch:** `feat/site-proof`. **Files:** Create `apps/site/src/pages/Proof.tsx`, `src/components/{Scoreboard,PasteBox}.tsx`, `src/paste/parse.ts`; Test `apps/site/test/proof.spec.ts`, `packages/core/test/differential.spec.ts`, `apps/site/test/paste.test.ts`.

**Interfaces:**
- Consumes: `scan`, `loadPolicy`, `evaluate`, `score`.
- Produces: `parseRequestText(text: string): {ok: true; req: RequestRecord} | {ok: false; error: string}` (raw HTTP message or bare URL; host from `Host` header or URL).

- [ ] **Step 1:** Failing tests: `parses CRLF and LF identically`; **Review Focus 5:** `empty text returns an error naming the expected format`, `request line only parses with no body`, `binary-looking text returns an error or a bounded scan, never hangs (10 s limit)`; `bare URL becomes a GET`; `unlisted host is a violation under default deny`; `paste findings equal Node findings for the same input (AC18)`; differential: `catalogue findings JSON from Node and Chromium are byte-identical after deterministic sort (AC8)`.
- [ ] **Step 2:** Run; FAIL. Implement; PASS.
- [ ] **Step 3:** Proof renders the scoreboard from JSON only, plus catalogue order by ancestry, run links, capture matrix link. Commit `feat(site): add Proof scoreboard and paste-box detector`.

## Task 14: Site tests (zero-egress, numbers, viewport, reachability)

**Branch:** `test/site-evidence`. **Files:** Create `apps/site/test/{egress,numbers,viewport,links}.spec.ts`, a test-only build without the CSP meta (`vite build --mode nocsp`).

- [ ] **Step 1:** Failing tests: `every request goes to the site's own origin (normal and no-CSP builds)`; `securitypolicyviolation count is 0 in the normal build`; `no navigation leaves the origin`; `meta policy string equals the design doc string exactly and is the first head element`; `paste box and page persist nothing (storage, IndexedDB, Cache Storage empty)`; `rendered Proof and banner numbers equal values computed from the findings JSON (AC10)`; `Proof shows the hold-out first-scoring number equal to holdout-result.json (AC13)`; `60-second elements are inside 1366x650 without scrolling and one click flips the banner (AC14)`; `each 10-minute item is within 2 clicks`; scheduled-only job: `external links return non-error status`.
- [ ] **Step 2:** Run; FAIL where unmet; fix the site, not the test; PASS. Commit `test(site): add egress, numbers and reachability tests`.

## Task 15: README, limits, related tools and freeze

**Branch:** `docs/readme-freeze`. **Files:** Modify `README.md`; Create `docs/limits.md`, `docs/related-tools.md`; Modify `v2-ideas.md`, `CLAUDE.md` status.

- [ ] **Step 1:** README first screen: what it is, the by-category headline generated from the findings JSON (never typed), recording link, local run in at most 3 PowerShell commands, prior art (Blacklight, TrackHAR, playwright-privacy-guard, Leaky Forms) and limits (AC11). Lead with the capture matrix and the gate; no "first", "novel" or "AI governance" claims; Home Depot (PIPEDA-2023-001) as the server-side limit example; disambiguate from AWS CloudWatch Synthetics canaries.
- [ ] **Step 1b:** Link the real red and green run URLs (AC7) and the recording (AC11/AC12; the recording itself is Markus's check on Dec 27, so the link may read "recording pending" until then, stated plainly).
- [ ] **Step 2:** Related-tools table (playwright-privacy-guard, Leaky Forms, Blacklight, Trackingplan, ObservePoint, HoundDog/Bearer, LiteLLM with Presidio), each with the one-line difference from seed 10a.4.
- [ ] **Step 3:** Verify a fresh clone runs in at most 3 PowerShell commands. Commit `docs(readme): add headline, prior art, limits and related tools`.
- [ ] **Step 4 (Sunday 2026-12-27):** Markus's human checks (seed 8.2 items 1 to 3, 5 to 7; item 4 dropped with the HAR screen); freeze entry in the README recording whether any post-v1 work is inside the budget (AC17).
