# Contributing

Thanks for helping. Issues and PRs are welcome.

## Ground rules

- **Never commit real sensitive values** — not in code, tests, screenshots or issues. Use fake values; build checksummed ones with `verhoeffCheckDigit()` or known test cards (`4111 1111 1111 1111`). Split secret-like strings into fragments so secret scanners don't flag them (see `tests/fixtures/samples.ts`).
- Nothing new may be persisted or sent off-device without discussion in an issue first.

## Setup

```bash
pnpm install
pnpm exec playwright install chromium
pnpm check
```

## Add a detector

1. Pick the group file in `src/core/detectors/` (or add a group in `src/core/types.ts`).
2. Add the entity type to `ENTITY_TYPES` and `ENTITY_INFO` if it's new.
3. Add a `RuleDetector`:
   ```ts
   {
     id: 'financial.example',
     type: 'BANK_ACCOUNT',
     group: 'financial',
     pattern: /\bEX\d{8}\b/g,            // must have the g flag; keep it linear-time
     validate: (value, ctx) => true,      // checksum or nearby words
     reason: 'Shown to the user — never include the value',
   }
   ```
4. Order matters: earlier detectors win overlaps. Put specific patterns before generic ones (see `detectors/index.ts`).
5. Add **positive and negative** samples to `tests/fixtures/samples.ts` and run `pnpm test`.

Avoid nested quantifiers like `(a+)+` — patterns run on every keystroke.

## Add a Tier 1 site

Add an entry to `TIER1_SITES` in `src/lib/sites.ts` with match patterns and reply selectors. Input detection needs no site code.

## Commits and PRs

- Small, focused PRs. Describe what and why.
- Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:` …).
- CI must pass: lint, typecheck, unit and e2e tests.

By contributing you agree your work is licensed under Apache-2.0 and you follow the [Code of Conduct](CODE_OF_CONDUCT.md).
