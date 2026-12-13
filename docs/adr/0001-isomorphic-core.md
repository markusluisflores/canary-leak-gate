# ADR-0001: One isomorphic TypeScript core

**Date:** 2026-12-12
**Status:** Accepted

## Context and Problem Statement
The same detection has to run in Node (fixture and unit tests), inside Chromium (differential test) and on a static page (paste box). Which code does each use?

## Decision Drivers
* One definition of "leak", so the site cannot disagree with the gate
* $0: the site has no server
* Testable without a browser

## Considered Options
* One isomorphic core: request records in, findings with spans out
* A Node detector plus a separate, smaller browser detector
* A hosted scanning API

## Decision Outcome
**Chosen: one isomorphic core** because it is the only option that gives a single definition of a leak with no server. It uses no `crypto`, `Buffer` or `fs`; all hashes, MD5 included, come from `@noble/hashes`.

### Consequences
* ✅ A differential test can require byte-identical findings from Node and Chromium
* ⚠️ Node conveniences are unavailable in `packages/core`, and hashing is synchronous JavaScript rather than native
