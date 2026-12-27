# v2 ideas

Anything not in the acceptance criteria (design doc section 8) goes here with a date and who raised it. After the freeze (Sunday 2026-12-27) only logged defects in shipped v1 behaviour are fixed; anything else waits for a recorded decision that names the extra time.

## Cuts taken before the build (2026-12-12, Markus approved the ladder)

| Date | Item | Raised by | Why cut |
|---|---|---|---|
| 2026-12-12 | Policy playground (edit YAML on the page) | seed | not in estimate; 8 build days |
| 2026-12-12 | Flow graph, animated or static | seed reviewer | the types-by-vendors matrix table carries the same information |
| 2026-12-12 | JUnit reporter | seed reviewer | Playwright's own `junit` reporter covers the fixture side |
| 2026-12-12 | Bring-your-own-HAR screen | Markus, accepting reviewer advice | riskiest, least verifiable (Chrome HAR likely lacks Blob bodies); saves 1 to 1.5 days |
| 2026-12-12 | Simulated vendor transport in the browser | design session (approach C) | replay plus paste box is cheaper and cannot be mistaken for capture |

## Triggered cuts (record the date when taken)

1. AI-prompt label (keep the AI vendor as an ordinary finding)
2. Property tests reduced to one generator
3. Step-through inspector (text chain only)
4. "Try the detector" paste box
5. Firefox cross-check project

Taken: 2026-12-26, number 3 (Task 12 session): the Leak Lab inspector shows the decoding chain as a text list; no step-through animation.

Recorded 2026-12-26 (Task 15 session), number 5: there is no Firefox cross-check project. Chromium is the only browser any gate or catalogue run uses; Firefox appears only in the capture matrix.

## Checkpoints

- 2026-12-18: Checkpoint 1 (end of D5, the `catalogue` workflow green on CI) was not met on its day: Tasks 8 to 10 were still to build.

## Ideas for later

All raised 2026-12-12 by the design session (from the seed reviewer's list) unless noted.

- Gzip, deflate and zlib request bodies via `DecompressionStream` (about 0.5 day; session-replay vendors are the realistic case). Named first.
- WebSocket frames; Web Worker and `fetchLater()` traffic; service-worker requests.
- Bring-your-own-HAR, once the capture matrix says what HARs contain.
- Offer the matcher to playwright-privacy-guard upstream.
- Base32, base58, ROT-n, LZString decoders (Leaky Forms covers several).
- Hash-of-hash (two hash layers) decoding.
- 2026-12-22 (Task 10 session): a WebSocket to a host that is not loopback is recorded only once it sends its handshake or fails; one still resolving or connecting when the capture is read (500 ms) is neither recorded nor blocked. Nothing has been sent on it by then, but the attempt goes unreported. `context.routeWebSocket` could record and refuse it when it is made. This was also why the Task 8 spec for it failed now and then.
- 2026-12-26 (Task 15 session): use the fixture on another app. `runFlow` and `openCapture` take the demo server, and the completeness check reads its vendors' records, so today it runs only against the bundled demo.
- 2026-12-26 (bug fix after v1, issue 26; AC17): WebSocket connection URLs are now scanned. The design doc lists WebSocket traffic as a non-goal; that still holds for frames, headers and cookies.
