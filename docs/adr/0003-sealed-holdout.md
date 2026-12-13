# ADR-0003: A sealed hold-out and a blind catalogue author

**Date:** 2026-12-12
**Status:** Accepted

## Context and Problem Statement
The catalogue of seeded leaks is also the measure of the detector. A detector written by someone who can read the measure can be fitted to it. How is the headline number made able to fail?

## Decision Drivers
* Recall published by category must be believable
* The order of work must be provable from the repository, not from dates
* One maintainer and $0: no external labelling

## Considered Options
* A single catalogue written alongside the detector
* A catalogue written first by the same author, committed before the detector
* A blind author (a different model) who also writes a sealed hold-out kept outside the repository

## Decision Outcome
**Chosen: blind author plus sealed hold-out** because it is the only option where part of the measure is unseen while the detector is written. One Opus dispatch writes the catalogue; the detector implementer is a different model. Only the hold-out's SHA-256 is committed until the reveal, after which it is scored once and the first result kept.

### Consequences
* ✅ Order is shown by commit ancestry and the hold-out by hash
* ⚠️ Vendors must be data-driven, because the hold-out has to run without new vendor code; if it cannot, the hold-out is dropped and the site says so
* ⚠️ An entry is never edited to fit the detector, only to correct a bug in the entry, and the change is logged
