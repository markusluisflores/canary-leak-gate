# Canary Leak Gate

A Playwright fixture that plants unique canary personal data (email, phone, SIN-format number, postal code, name) into the end-to-end flows of a bundled demo app and fails CI if it finds any of it, including hashed or encoded forms of normalised values, in a captured request to a host that `privacy.policy.yml` does not allow. Not every send is captured (`docs/limits.md`). The detector is an isomorphic TypeScript core, so the same code powers a static site on GitHub Pages: Leak Lab (with a paste box) and Proof. Portfolio project for full-stack, SDET-to-AI and AI-engineer applications.

Global workflow rules live in `~/.claude/CLAUDE.md` and apply here automatically.

## Status

Decided 2026-12-12 (Markus): Canary Run is the pick; project name **Canary Leak Gate** (GitHub `markusluisflores/canary-leak-gate`, public, MIT; the local folder is `C:\ClaudeProjects\canary-leak-gate`, renamed from `canary-run` on 2026-12-12); **weekends do not count** (8 build days, Mon 2026-12-14 to Wed 2026-12-23, freeze Sun 2026-12-27); **Bring-your-own-HAR is out of v1**; the seed review counts as the T2 consult, with the sealed hold-out and recall-by-category headline accepted; front end is **Vite + React + TypeScript**. The design and plan were approved on 2026-12-12.

As of 2026-12-26: plan Tasks 0 to 15 are done except Task 15 Step 4. The detector, fixture, demo app, catalogue, gate, sealed hold-out (scored once) and the Leak Lab and Proof site are built; the site is on GitHub Pages. The README, `docs/limits.md` and `docs/related-tools.md` are written; the README results block is generated (`npm run readme:headline`) and tested. Bring-your-own-HAR is not in v1. The fixture runs only against the bundled demo app and nothing is published to npm. The `gate` and `catalogue` workflows are not required checks (required: `lint-and-typecheck`, `test`, `e2e`, `audit`, `codeql`).

Decided 2026-12-31 (Markus): v1 is done and the freeze is dropped, so the freeze entry (that part of AC17) is not needed and work continues whenever wanted. Not done, with no date: the recording (the README and site say "Recording pending") and the human checks (seed 8.2 items 1 to 3, 5 and 7).

Seed: `docs/requirements-seed.md`. `(proposal)`, `(consult)` and `(reviewer)` items in the seed are not settled until Markus approves them; where the seed and the design doc disagree, the design doc wins.

## Constraints

- $0: no paid API, no cloud. GitHub Actions and GitHub Pages only; the repo is public.
- Tier: Standard. T2 applies (the seeded-leak catalogue is a self-authored oracle): the catalogue is committed before any detector code, written by a fresh subagent that has not seen the detector. Whether a T2 framing consult is still owed is seed Q2.
- Budget: at most two weeks, build starting Monday 2026-12-14. The freeze of Sunday 2026-12-27 (seed 8.3 and 9) was dropped on 2026-12-31. Weekends do not count, so 8 build days (14 to 18 and 21 to 23 December) against a seed re-estimate of 11 to 17.75 days: the seed's cuts 1 to 7 are all taken from day 1. Anything outside the acceptance criteria (AC1 to AC12, plus AC13 to AC17 if approved) went in `v2-ideas.md` during the v1 build.
- Capture: Playwright's `postData()` is empty for `Blob`/`File` request bodies in Chromium and WebKit (beacons *and* `fetch`). Do not build the fixture on `postData()` alone; the day-2 capture matrix (seed 4.5) decides the design.
- Claims: the matching method (chained decoding and hashing) is prior art (Leaky Forms' `LeakDetector.py`, Englehardt 2018). The edge is the gate, the per-type policy, vendor-normalised forms, capture completeness and the measured catalogue (seed section 10). Publish recall by category, with the sealed hold-out, not "100% / 0 false positives".
- Never cut the detector, the catalogue or the CI gate for UI work (seed section 3).
- Fake data on fake local vendors only. No real personal data, no real third-party hosts, no scanning of other people's sites.
- Do not write README claims or resume bullets that are not yet true; name the prior art (Blacklight, TrackHAR, playwright-privacy-guard, Leaky Forms and its `LeakDetector.py`).

## Conventions

- Commits follow `~/.claude/standards/git-commit-standard.md`.
- Docs in `docs/` use Mermaid for diagrams, never ASCII art (ASCII allowed only for UI sketches in a fenced block).
- When Markus must run commands, give PowerShell, not bash.
