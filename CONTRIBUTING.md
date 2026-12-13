# Contributing to Canary Leak Gate

## Development Setup

```powershell
git clone https://github.com/markusluisflores/canary-leak-gate.git
cd canary-leak-gate
npm ci
npx playwright install chromium
npm test
```

Node version: see `.nvmrc`. Hooks install on `npm ci` (Husky). Gitleaks must be on your `PATH` (`winget install Gitleaks.Gitleaks`).

## Branch Naming

`feat/` `fix/` `ci/` `refactor/` `chore/` `docs/` `test/` + kebab-case description (at most 40 characters). Never commit directly to `main`.

## Workflow

1. Branch from `main`.
2. Write or update tests for any logic change.
3. Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run e2e`.
4. Open a PR using the template; fill in every section.
5. The five required checks (`lint-and-typecheck`, `test`, `e2e`, `audit`, `codeql`) must be green.

## Commit Messages

Conventional Commits, enforced by commitlint: types `feat fix ci refactor test docs chore perf style migration`, header at most 72 characters, specific subject (no "update", "WIP", "misc").

## Catalogue rule

An entry in `catalogue/` is never edited to fit the detector. A detector miss is fixed in the detector.

## Security

See [SECURITY.md](SECURITY.md).
