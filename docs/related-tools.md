# Related tools

Nothing in Canary Leak Gate's matching is a new detection idea. Matching planted values through
chained encodings and hashes is published research (Englehardt, Han and Narayanan, PoPETs 2018;
Leaky Forms, USENIX Security 2022). Leaky Forms' detector, `LeakDetector.py`, covers more encodings
than this one does.

The notes below come from the public sources listed at the end, as read on 2026-12-11.
Nothing was installed or run, and they were not re-checked after that date. The table is also shown
on the Proof screen.

| Tool | Difference |
| --- | --- |
| playwright-privacy-guard | The closest in shape: a Playwright fixture with host allowlists and a CI summary, and broader in its rules. It matches the strings a user supplies and does not generate normalised, encoded or hashed variants of them. |
| Leaky Forms (LeakDetector.py and crawler) | The same matching method with more hashes, compression and hash of hash. It is a research crawler over public sites, with no per-type policy and no CI gate. |
| Blacklight | Audits public pages with no install. Its key-logging check looks for the typed value and some encodings and hashes of it in POST bodies only, without normalisation, and it does not submit the form. |
| TrackHAR (tweasel) | Looks for planted honey values in HAR files, mostly from mobile apps. No hashed matching is documented, and it has no policy gate. |
| Trackingplan | Paid monitoring of real production traffic, including server-side tagging, which this cannot see. Hashed or encoded detection was not documented. |
| ObservePoint | Paid audits and crawls, including authenticated journeys. PII matching is a regex the user writes, and hashed values were not mentioned. |
| HoundDog.ai and Bearer CLI | Read source code rather than traffic, so they can see flows no test runs. This inspects the browser requests its capture sees, which is not all of them, and so far only on the bundled demo app. |
| LiteLLM with Presidio | For server-side calls to AI models it can mask or block personal data it was not told about, in production, which this does not. This only checks captured browser requests for planted values. |

## Sources

- [playwright-privacy-guard](https://github.com/leonkrix/playwright-privacy-guard)
- [Leaky Forms](https://github.com/asumansenol/leaky-forms) and
  [LeakDetector.py](https://github.com/leaky-forms/leaky-forms/blob/main/leak-detector/LeakDetector.py)
  (no licence stated; nothing was copied from it)
- [How The Markup built Blacklight](https://themarkup.org/blacklight/2020/09/22/how-we-built-a-real-time-privacy-inspector)
  and [blacklight-collector](https://github.com/the-markup/blacklight-collector)
- [TrackHAR](https://github.com/tweaselORG/TrackHAR)
- [Trackingplan data privacy monitoring](https://www.trackingplan.com/docs/data-privacy-monitoring)
- [ObservePoint PII detection](https://help.observepoint.com/en/articles/9647497-pii-detection)
- [HoundDog.ai pricing on G2](https://www.g2.com/products/hounddog-ai/pricing) and
  [Bearer documentation](https://docs.bearer.com/)
- [LiteLLM Presidio guardrail](https://docs.litellm.ai/docs/proxy/guardrails/pii_masking_v2)
