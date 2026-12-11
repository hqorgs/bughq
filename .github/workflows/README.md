# GitHub Actions

This folder contains the following GitHub Actions:

- [CI][CI] - all CI jobs for the project
  - lints the code
  - `typecheck`s the code
  - automatically fixes & applies code style updates
  - runs tests (unit, end-to-end)
  - runs on `ubuntu-latest` with `bun-versions` set to `[x]`
- [Release][Release] - automates the release process & changelog generation
- [Lock Closed Issues][Lock Closed Issues] - Locks all closed issues after 14 days of being closed

[CI]: ./workflows/ci.yml
[Release]: ./workflows/release.yml
[Lock Closed Issues]: ./workflows/lock-closed-issues.yml

### Lighthouse quality gate

The application build job runs `bun run lighthouse:validate` against the built homepage. Lighthouse 13.0.3 uses its default mobile simulated throttling and its desktop preset, with three fresh Chrome runs per profile. Performance, accessibility, best practices, and SEO must each score at least 95 in **every** run. Reports and a score table are retained in the `lighthouse-reports` artifact for 30 days.

CI installs the CLI and renders an unrelated text document before measuring, initializing Chrome's text and graphics paths. This separates first-use tool initialization from page measurements without warming the application, reusing browser caches, or discarding a scored run. Browser traces are retained alongside the reports for investigating failures.

The local preview serves the actual build with gzip for text assets, matching production transport compression. It does not recreate production latency, dynamic server rendering, or edge-injected scripts. To measure the deployed page separately, run:

```sh
LIGHTHOUSE_URL=https://bughq.org/ bun run lighthouse:validate
```

Run after `bun run build`; Node 24, npm, and Chrome are required. Reports are written to `storage/logs/lighthouse/`. No audit categories, requests, or integrations are blocked by the runner.
