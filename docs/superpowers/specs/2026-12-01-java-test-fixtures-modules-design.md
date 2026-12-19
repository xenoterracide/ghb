<!--
SPDX-FileCopyrightText: 2026 Caleb Cushing

SPDX-License-Identifier: CC-BY-NC-SA-4.0
-->

# Java Test Fixtures Modules Design

## Intent

Consumers of the Java template need fixtures they can reuse in their own
tests. The template published them as a classifier jar from the library
module. A classifier jar shares the library's POM, so its dependencies never
reach the consumer. Gradle's `java-test-fixtures` publishes a variant with
its own dependencies. Maven has no equivalent.

Publish fixtures as a separate module. Publish consumer tests as a second
module. A Copier update on a skeleton render then replaces the classifier
wiring.

## Layout

Rendering `java_module=sample` and `java_package=com.example.sample` yields:

| Path                          | Artifact               | JPMS module                   |
| ----------------------------- | ---------------------- | ----------------------------- |
| `module/sample`               | `sample`               | `com.example.sample`          |
| `module/sample-test-fixtures` | `sample-test-fixtures` | `com.example.sample.fixtures` |
| `module/sample-test`          | `sample-test`          | none                          |

The root POM lists all three under `<modules>`. `dependencyManagement` gives
the library and fixtures modules `${project.version}`, so the child POMs omit
a version.

## Fixtures module

- `src/main/java` holds the fixtures and a `module-info.java`.
- It depends on the library at compile scope. Fixture dependencies resolve
  transitively, which the classifier jar could not do.
- It inherits Error Prone and NullAway.
- Fixtures follow their own rules. `checkstyle-main` is skipped and
  `checkstyle-testFixtures` reads `.config/checkstyle/testFixtures.xml`
  against `${project.basedir}/src/main/java`. The same config lints an
  adopted consumer's `src/testFixtures/java`.
- `jacoco.skip` and `spotbugs.skip` are `true`. The library keeps its own
  90% gate; fixtures are test support.

## Test module

- `src/test/java` holds blackbox tests with their own `module-info.java`.
  Surefire runs them on the module path, as before.
- `src/test-whitebox/java` holds whitebox tests. No `module-info.java`, so
  they run on the classpath and reach package-private members. The template
  ships one that reads a package-private method of the library.
- `src/testIntegration/java` stays available for Failsafe.
- `maven.deploy.skip` is `true`; the module is not published.
- It depends on the library and the fixtures module at `test` scope.
- The `jacoco` `check` execution is skipped. Coverage of consumer tests
  belongs to an aggregate gate, not this module.

## Whitebox wiring

The whitebox wiring renders for both answers. A missing root is a no-op.

In the parent POM:

- `maven-compiler-plugin` execution `test-whitebox-compile` binds
  `testCompile` at `test-compile`. Output goes to
  `${project.build.directory}/test-whitebox-classes`. Roots:
  `${project.basedir}/src/test-whitebox/java`.
- `maven-surefire-plugin` execution `test-whitebox` binds `test` at `test`.
  It sets `useModulePath=false`, points `testClassesDirectory` at the same
  output, and includes `**/*Test.java`.
- `checkstyle-test-whitebox` binds `check` at `verify` and reads
  `.config/checkstyle/test.xml` against `src/test-whitebox/java`.

Hyphens match the directory and execution names. Gradle's camel case does
not bind this template.

## Removed

The template removes:

- `test-fixtures-jar` execution on `maven-jar-plugin`.
- `test-fixtures-compile` execution on `maven-compiler-plugin`.
- `stage-test-fixtures` execution on `build-helper-maven-plugin`, and the
  plugin with its version property.
- The `test-fixtures-classes` entry in Failsafe's
  `additionalClasspathElements`.

`src/testFixtures/java` no longer exists in the template. The
`testFixtures.xml` config and its execution stay for adopted consumers'
fixture sources.

## Adopted consumers

The example modules render only with `include_skeleton`. An adopted consumer
(`include_skeleton=false`) receives neither the new modules nor the old
classifier wiring. Migration is manual: add a project-owned
`module/<java_module>-test-fixtures` and `module/<java_module>-test`, move the
fixtures, and adopt the whitebox root.

The whitebox compiler, Surefire, and Checkstyle wiring renders for both
answers. A `src/test-whitebox/java` directory an adopted consumer adds later
is compiled, run, and linted without a manual POM edit.

## Non-goals

- An aggregate JaCoCo gate across modules. XTC-26 owns it.
- Migrating `java-commons` and `semver` here. Both carry
  `src/testFixtures/java` and move to project-owned fixture modules in their
  own repositories.

## Breaking change

A Copier update no longer publishes the `test-fixtures` classifier. Code
that imported fixtures from the classifier stops resolving. Consumers must
add `module/<java_module>-test-fixtures` and depend on
`<java_module>-test-fixtures`.

## Verification

- Render tests assert the layout, both child POMs, the `module-info` names,
  the whitebox compiler and Surefire executions, the Checkstyle executions,
  and the absence of the removed executions.
- `tests/verify.sh java` renders the template and runs `./mvnw verify`. It
  asserts the sources jar, the fixtures jar and its class, and both Surefire
  reports.
