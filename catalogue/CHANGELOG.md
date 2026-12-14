# Catalogue changelog

Entries are corrected only for a bug in the entry itself, never because the detector misses it; each correction is recorded below with its date and reason.

| Date | Entry | Change | Reason |
|---|---|---|---|
| 2026-12-12 | blind-four-layers-name | Transform is now name_part full, base64, hex, base64, hex (was json innermost). | The innermost json left the name readable after three decodes, so the entry was not blind. |
| 2026-12-12 | blind-mime-base64-postal | Removed `extra` from the json step and added a 23-character prefix after it. | It was blind only if `extra` serialised before the value, which the schema does not fix. The value now straddles the first MIME line break (zero-based bytes 53 to 59; the second line starts at byte 57). |
| 2026-12-12 | oom-sessionreplay-phone-dotted-country | Group sizes are now 4, 4, 3 (were 1, 3, 3, 4); note updated. | The old form contained the listed dotted form, so the leak was inside the matrix. |
| 2026-12-12 | leak-sessionreplay-json-unicode-at | Note now names the six-character JSON escape `\u0040`. | The note read "@ written as @". |
| 2026-12-13 | leak-errorreporter-json-query-unicode-at | Added: email inside JSON with `@` escaped as `\u0040`, carried in a query value. | Review found the brief's JSON-escape-in-a-query-value case missing (only the body case existed); added before any detector code exists. |
