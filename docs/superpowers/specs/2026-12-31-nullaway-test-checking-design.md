<!--
SPDX-FileCopyrightText: 2026 Caleb Cushing

SPDX-License-Identifier: CC-BY-NC-SA-4.0
-->

# NullAway Test Checking Design

## Intent

The Java template runs NullAway on main compilation only. Test compilation
uses `-Xep:NullAway:OFF`. Test code can dereference nullable values without
a diagnosis.

JUnit 6 marks its API packages `@NullMarked`. AssertJ 3.27 marks its module
`@NullMarked`. NullAway can reason about their assertions. NullAway can now
check test code.

## Rule

Every Java compilation runs NullAway with JSpecify mode. Test modules
carry `@NullMarked`, so NullAway checks their sources.

## Decisions

- Apply the main NullAway settings to the shared compiler configuration:
  `JSpecifyMode`, `OnlyNullMarked`, `CheckOptionalEmptiness`,
  `AcknowledgeRestrictiveAnnotations`, `JSpecifyJDKModels`, and
  `HandleWildcardGenerics`. Add the two JSpecify model flags to the main
  override too.
- Replace `-Xep:NullAway:OFF` with `-Xep:NullAway:ERROR` in the shared
  configuration. Main overrides keep their existing check levels.
- Enable `HandleTestAssertionLibraries`. NullAway uses AssertJ assertions to
  narrow nullness. JUnit `assertNotNull` already has a built-in model.
- Mark both test modules `@NullMarked` in `module-info.java`. Add
  `requires static org.jspecify;` to both. Add the provided JSpecify
  dependency to the consumer test module POM.
- Leave whitebox tests unmarked. They share the main package, whose
  `package-info.java` is `@NullMarked`.
- Leave `WarnOnGenericInferenceFailure` off. Keep the
  `JSpecifyExperimental` umbrella off; it would also enable that warning.
  The warning is a diagnostic aid and can flag valid code.

## Consumer Impact

Consumers can see new NullAway errors in main and test sources after an
update. Nullable dereferences that compiled before now fail.
`JSpecifyJDKModels` flags unguarded nullable JDK results.
`HandleWildcardGenerics` changes wildcard inference. Fix each with a null
check, a JUnit assertion, or an AssertJ assertion.

## Verification

- Render tests assert the shared and main compiler flags, the marked test
  modules, and the JSpecify test dependency.
- `./tests/verify.sh java` runs `./mvnw verify` over the marked test roots.
