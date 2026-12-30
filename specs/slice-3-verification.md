# Slice 3 verification record

Date: 30 December 2026

## Automated checks

All checks below passed on the local development database and isolated test data.

- `npm test` — 72 test files, 294 tests.
- `npm run typecheck` — passed.
- `npm run build` — passed.
- `npm run test:e2e -- --reporter=line` — 33 browser tests passed.

Discovery-specific coverage includes safe IPv4/IPv6 retrieval and redirects, atomic usage reservations and cache reuse, Exa and SerpApi gateway contracts and failures, durable scan persistence and checkpoint reuse, canonical normalization and verification, weighted qualification and owner corrections, provider settings, Radar states, and Overview counts.

The browser and integration suites use controlled provider responses and direct database fixtures. They establish application behavior; they do not establish that a live provider account, connector or gateway is available.

## Live provider verification

**Not performed.** No authorized live connector, gateway route or free provider allowance was available in this environment. Before unattended production discovery is enabled, verify each selected source through the owner's connected gateway, confirm free-only eligibility and limits, and record the observed provider request and persisted source result separately from these fixture tests.
