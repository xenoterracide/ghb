<!--
SPDX-FileCopyrightText: 2026 Caleb Cushing

SPDX-License-Identifier: CC-BY-NC-SA-4.0
-->

# Java Source Set Parity Design

## Intent

The Java template wires Checkstyle and Error Prone for `main` and `test`
only. It ships four Checkstyle configs. The extra two reach consumers as
unused files, so `java-commons` received `testFixtures.xml` and
`testIntegration.xml` in PR #700 without any executions to read them.
`semver` hand-wired all four roots.

Put the wiring in the template. A plain Copier update should then bring
`java-commons` in line.

## Rule

Every source root with code has a Checkstyle config and an execution that
reads it. A missing root is a no-op. A root without a config is a defect.

`main` and `test` always exist. `test-whitebox` and `testIntegration` are
wired unconditionally. Rare roots such as `demoServer` stay consumer-side; a
consumer creates their config and execution on demand.

## Approaches

- **Fixed roots, always wired.** No new answers. Missing directories are
  ignored. Matches `semver`. Chosen.
- **Copier booleans.** Two new questions gate the extra executions. Cleaner
  POMs, but `java-commons` must change answers before the update lands.
- **Maven file-existence profiles.** The POM detects each directory. No new
  answers, but activation in multi-module builds is easy to get wrong, and
  custom roots still need manual work.

## Decisions

- Declare `src/testIntegration/java` through the `maven-compiler-plugin`
  execution `test-integration-compile` at `test-compile`, not through
  `build-helper-maven-plugin`. Error Prone runs during `testCompile`, so it
  sees the root in the same execution.
- Add `checkstyle-test-whitebox` and `checkstyle-testIntegration` executions
  at `verify`. Each points at its Checkstyle config and
  `${project.basedir}/src/<name>/java`.
- Name both extra Checkstyle executions in `lint:maven`.
- Assert the executions, both extra source roots, and the lint string in the
  render tests. Keep the existing layout assertions.
- Add no Copier questions.

## Revision, 2026-12-01

`testFixtures` left this design. Fixtures now publish as a module, not a
source root. See
`2026-12-01-java-test-fixtures-modules-design.md`. The whitebox root replaced
it here, spelled `test-whitebox`, and reuses `.config/checkstyle/test.xml`.

The parent POM carries no `build-helper-maven-plugin`. `testIntegration`
uses the compiler plugin's `compileSourceRoots`.

## Revision, 2026-12-31

NullAway now checks test compilations too. See
`2026-12-31-nullaway-test-checking-design.md`.

## Non-goals

- Generating configs for arbitrary source roots. Consumers add those on
  demand.
- Changing NullAway scope beyond the test compilations in
  `2026-12-31-nullaway-test-checking-design.md`.
- Migrating `java-commons` itself. This change only makes its next update
  carry the wiring.

## Consumer impact

A Copier update brings the new Checkstyle executions and a longer
`lint:maven` script. Consumers with local edits to those POM sections may
see a merge conflict. Consumers without the extra directories see no new
failures; Checkstyle skips missing roots.
