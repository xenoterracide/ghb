<!--
SPDX-FileCopyrightText: 2026 Caleb Cushing

SPDX-License-Identifier: CC-BY-NC-SA-4.0
-->

# SPDX copyright prefix

Authoring date: 2026-12-03.

## Decision

SPDX headers drop the `Copyright ©` prefix. A header reads:

    # SPDX-FileCopyrightText: 2026 Caleb Cushing

`--copyright-prefix spdx` writes that form.

## Why

The word already appears in the tag. The symbol forced one exception:
`.properties` files skipped it because JetBrains reads them as non-UTF-8.
Dropping both gives every file class one prefix.

## Mechanism

- `.lintstagedrc.cjs` and its `.jinja` source pass `--copyright-prefix spdx`.
  The `symbol` constant becomes `prefix`.
- The `*.properties` row goes. The shared config row covers properties, and
  without the Unicode symbol it is safe for JetBrains readers.
- The sweep rewrites existing headers and `REUSE.toml` annotation strings.
- Renovate's end-year managers match the years and holder, so comment headers,
  `REUSE.toml` annotations, and the README prose notice keep bumping.
  Single-year forms keep the tag as their anchor.
- A short year set prints as a list (`2025, 2026`), not a range. The list
  manager appends the tag year; merging unclaimed years would invent them.
- `reuse annotate` replaces the old line in place. A range of three or more
  years stays a range; a two-year span prints as a list.

## Non-goals

- README's prose notice keeps its wording; its year still bumps.
- Consumers convert per file on their next commit. A full sweep needs a run in
  each repo.
