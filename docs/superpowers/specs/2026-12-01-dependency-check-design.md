<!--
SPDX-FileCopyrightText: 2026 Caleb Cushing

SPDX-License-Identifier: CC-BY-NC-SA-4.0
-->

# Dependency Check Design

## Intent

Gradle `buildHealth` fails the build on dependency issues and runs in
`check`. The Maven template had no equivalent. Nothing compared declared
with used dependencies. Nearest-wins resolution hid version conflicts.

XTC-20: bind `maven-dependency-plugin:analyze-only` at `verify`. Add
`dependencyConvergence` to the existing enforcer execution. Both fail
the build.

## Approaches

Analyze:

- **`analyze-only` in parent `build/plugins`, named execution.** Every
  module inherits it. No extra compilation; the lifecycle already
  compiled at `test-compile`. Chosen.
- **`analyze` standalone.** Forces a further compilation the lifecycle
  does not need.
- **`analyze-duplicate`.** Explicit non-goal.

Convergence:

- **Enforcer `dependencyConvergence`.** The standard rule. Rides the
  existing `enforce` execution at `validate`. Chosen.
- **`dependencyManagement` alone.** Forces versions, but conflicts still
  resolve nearest-wins without failing.
- **Locking.** XTC-27 decides that separately.

Aggregator:

- **The plugin default.** `analyze-only` ignores `packaging=pom` through
  its `ignoredPackagings` default. Chosen: no explicit skip.
- **`<skip>` wiring.** Dead configuration restating the default.

## Decisions

- Pin `maven-dependency-plugin` 3.11.0: version property,
  `pluginManagement` entry.
- Bind execution id `analyze-dependencies` at `verify`, goal
  `analyze-only`, `failOnWarning` true.
- Seed `ignoredUnusedDeclaredDependencies` with
  `org.junit.jupiter:junit-jupiter-params` and
  `org.junit.jupiter:junit-jupiter-engine`. The first acceptance run
  failed verify on exactly these two. Bytecode analysis cannot see the
  engine's runtime SPI. The skeleton has no parameterized test.
- Tell consumers to extend the list with `combine.children="append"`.
  A bare redeclaration drops the baked seed.
- Add `<dependencyConvergence />` to the `enforce` execution's rules.
- Assert the pin, execution, rule, and baked ignores in render tests.

## Verification

- `./tests/verify.sh java` passes with both checks bound.
- A throwaway render demonstrated the convergence fail path:
  `slf4j-api:2.0.9` direct against `2.0.7` via `slf4j-simple` fails
  `./mvnw validate` with a `DependencyConvergence` error.

## Non-goals

- `analyze-duplicate`.
- No caveat in rendered docs. The findings these checks cannot cover -
  incorrect-configuration advice, module-structure and ABI analysis,
  `module-info` requires, reflection and resource-only usage, extra
  source sets - stand in XTC-20's description.

## Consumer impact

A copier update adds one root-pom execution and one enforcer rule.
`verify` fails on dependencies the baked ignores do not cover.
`validate` fails on version conflicts. Consumers extend the ignore list
with `combine.children="append"`.
