# Canary Leak Gate: architecture

Planned architecture, from the approved design (section 6). At the time of writing only the toolchain exists.

## Bounded contexts

| Context | Responsibility | Does not | Key files |
|---|---|---|---|
| **Core** | Normalise, decode, hash, match, evaluate policy | Use Node APIs or a browser driver | `packages/core/` |
| **Fixture** | Plant canaries, capture requests, check capture completeness, report, set exit codes | Decide what a match is | `packages/fixture/` |
| **Demo** | Fictional pre-qualification form and data-driven mock vendors | Contact any real host | `apps/demo/` |
| **Site** | Replay published runs, show the scoreboard, scan pasted text | Make network calls at runtime | `apps/site/` |
| **Catalogue** | Blind-authored leak, control and blind-spot entries with a sealed hold-out | Change to suit the detector | `catalogue/` |

## C1: System context

```mermaid
flowchart TD
    classDef person fill:#08427b,stroke:#052e56,color:#fff
    classDef system fill:#1168bd,stroke:#0b4884,color:#fff
    classDef external fill:#6b6b6b,stroke:#4a4a4a,color:#fff

    Dev["**Developer**<br/>owns the flow under test"]:::person
    Reader["**Site reader**<br/>inspects the evidence"]:::person
    Gate["**Canary Leak Gate**<br/>fails a build when canary data reaches a disallowed host"]:::system
    GH["**GitHub Actions and Pages**<br/>runs the gate, hosts the site"]:::external

    Dev -->|"pull request"| GH
    GH -->|"runs"| Gate
    Gate -->|"check result and annotations"| GH
    Reader -->|"HTTPS"| GH
```

## C2: Containers

```mermaid
flowchart TD
    classDef person fill:#08427b,stroke:#052e56,color:#fff
    classDef container fill:#1168bd,stroke:#0b4884,color:#fff
    classDef external fill:#6b6b6b,stroke:#4a4a4a,color:#fff

    Reader["**Site reader**<br/>browser"]:::person

    subgraph SystemBoundary["Canary Leak Gate"]
        Catalogue["**Catalogue**<br/>YAML data<br/>entries the vendors interpret"]:::container
        Policy["**Policy**<br/>privacy.policy.yml and JSON Schema<br/>which hosts may receive what"]:::container
        Demo["**Demo app**<br/>Node on *.localhost<br/>form, API, mock vendors"]:::container
        Fixture["**Fixture**<br/>Playwright<br/>capture, gate, reporters"]:::container
        Core["**Core**<br/>isomorphic TypeScript<br/>matcher and policy"]:::container
        Site["**Site**<br/>Vite and React, static<br/>Leak Lab, Proof, paste box"]:::container
    end

    subgraph ExternalBoundary["GitHub"]
        Pages["**GitHub Pages**<br/>static hosting"]:::external
    end

    Catalogue -->|"YAML: transforms as data"| Demo
    Policy -->|"YAML: allow rules"| Core
    Demo -->|"HTTP on loopback: page and vendor requests"| Fixture
    Fixture -->|"function call: request records"| Core
    Fixture -->|"findings JSON, committed by a manual pull"| Site
    Core -->|"bundled import"| Site
    Site -->|"deploy from main"| Pages
    Reader -->|"HTTPS: static files"| Pages
```

## Invariants

- The core takes request records and returns findings with spans; it has no Node APIs (ADR 0001).
- The site never fetches at runtime (`connect-src 'none'`); its numbers come from committed JSON.
- The catalogue merges before any commit under `packages/core`.
