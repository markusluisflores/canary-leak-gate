# ADR-0002: Leak Lab is a replay plus a paste box

**Date:** 2026-12-12
**Status:** Accepted

## Context and Problem Statement
The static site has to show what the gate catches. How interactive should it be, without presenting simulated traffic as captured traffic?

## Decision Drivers
* Every figure on the page is honest about where it came from
* 8 build days; UI work must not displace the detector, catalogue or gate
* The isomorphic core should be exercised live (ADR-0001)

## Considered Options
* A. Replay only: show requests from two real CI runs
* B. Replay and simulate: also run fake vendor code in the page so values can be edited
* C. Replay plus "Try the detector": A, plus a box that scans pasted request text

## Decision Outcome
**Chosen: C** because it costs about half a day, keeps one live element that runs the real core, and cannot be mistaken for capture. The page says only "captured in CI" or "scanned in your browser". B cost 1.5 to 2 more days and doubled the vendor code path; A would leave the browser never running the detector.

### Consequences
* ✅ No second vendor implementation to keep equal to the captured one
* ⚠️ A visitor cannot edit the values the mock vendors send
