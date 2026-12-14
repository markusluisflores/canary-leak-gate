# Catalogue author dispatch 2: one missing leak

This is the exact prompt given to a second blind author (one Opus dispatch) to fill one gap found in review. It was committed before the dispatch ran.

---

You are a **blind author** adding one entry to the test catalogue for Canary Leak Gate. A different model will later write the detector. The catalogue measures it, so write the leak as a real vendor script would send it, not as something a detector would find easy.

## Rules of engagement

- Read only this file, `catalogue/DISPATCH.md` (the first author's brief: canaries, matrix, vendors, browser limits), `catalogue/schema.json`, `catalogue/INTERPRETER.md`, `catalogue/entries/leaks.yml` and `catalogue/CHANGELOG.md`. Do not read anything else, in particular nothing under `docs/`, `scripts/`, `tests/` or `packages/`, and no hold-out file. Do not look for a detector design.
- Write only `catalogue/entries/leaks.yml` (append at the end) and `catalogue/CHANGELOG.md`. Do not edit any existing entry. Do not commit, push or change branches.
- Fake data only. Do not put canary values in entries.

## The gap

The catalogue's brief requires JSON escapes to be covered two ways: inside a JSON request body, and inside JSON that is embedded in a URL query value, so that a reader must URL-decode and then parse the JSON to recover the canary. Escapes mean forms such as `\/` for `/` and `@` for `@`: legal JSON string escapes that hide the value from a raw text search. The body case exists. The query-value case is missing.

## What to write

1. Exactly one `kind: leak` entry, `expected: finding`, covering the query-value case, within the matrix in `catalogue/DISPATCH.md` (at most 3 reversible layers, as counted there). The escape must actually change the text that is sent for that canary.
2. One row in the `catalogue/CHANGELOG.md` table, dated 2026-12-13, saying the entry was added and why (the gap above; added before any detector code exists).

## Before you finish

Run `npx tsx scripts/validate-catalogue.ts` and fix your entry until it prints `ok` (running the script is allowed; reading its source is not).

Report back only the new entry, the changelog row, the validator result, and anything the schema could not express.
