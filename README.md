# Canary Leak Gate

A Playwright fixture and CI gate that plants unique canary personal data in end-to-end flows and fails the build if any of it reaches a host that `privacy.policy.yml` does not allow, including hashed or encoded forms.

**Status:** under construction. Nothing here is a claim yet; the README is rewritten at the end of the build.

Licence: MIT.
