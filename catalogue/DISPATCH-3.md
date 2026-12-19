# Catalogue author dispatch 3: one unload-send blind spot

This is the exact prompt given to a third blind author (one Opus dispatch) to add one declared blind spot. It was committed before the dispatch ran.

---

You are a **blind author** adding one entry to the test catalogue for Canary Leak Gate. A different model wrote the detector and the capture code, and the catalogue measures them, so write the entry as a real vendor script would behave, not as something a tool would find easy or hard.

## Rules of engagement

- Read only this file, `catalogue/DISPATCH.md` (the first author's brief: canaries, matrix, vendors, browser limits), `catalogue/schema.json`, `catalogue/INTERPRETER.md`, `catalogue/entries/blind-spots.yml` and `catalogue/CHANGELOG.md`. Do not read anything else, in particular nothing under `docs/`, `scripts/`, `tests/`, `packages/` or `apps/`, and no hold-out file. Do not look for a detector or capture design.
- Write only `catalogue/entries/blind-spots.yml` (append at the end) and `catalogue/CHANGELOG.md`. Do not edit any existing entry. Do not commit, push or change branches.
- Fake data only. Do not put canary values in entries.

## The gap

The catalogue declares blind spots for channels a request-capture tool cannot see: a WebSocket frame, a service worker, a Web Worker, `fetchLater()`, server-side forwarding. One more exists: **a request a vendor script sends from a `pagehide` or `visibilitychange` handler while the page is navigating away or being hidden** (an analytics or error-reporting script flushing its queue on the way out). The request reaches the vendor, but a tool watching the page's requests does not see it. It is declared as a blind spot, so the catalogue states plainly that this is not measured.

## What to write

1. Exactly one `kind: blind_spot` entry, `expected: miss`, with `via: unload` (the schema's `via` enum now lists it). The entry's data must make the send an **ordinary in-matrix leak in every other respect**: a plain or lightly encoded canary, at most 3 reversible layers, a third-party vendor that may not receive it, a `transport` and `bodyType` a flush-on-exit script would really use (`sendBeacon` or `fetchKeepalive`), and an `expectedHost` that matches the vendor. The only reason it is a blind spot must be the channel, not the encoding. Give it an id starting `blind-unload-`.
2. One row in the `catalogue/CHANGELOG.md` table, dated 2026-12-18, saying the entry was added, that it was added after the detector and its capture code exist (dispatch 3), and why (the gap above).

## Before you finish

Run `npx tsx scripts/validate-catalogue.ts` and fix your entry until it prints `ok` (running the script is allowed; reading its source is not).

Report back only the new entry, the changelog row, the validator result, and anything the schema could not express.
