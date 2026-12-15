<!--
SPDX-FileCopyrightText: 2026 Caleb Cushing

SPDX-License-Identifier: CC-BY-NC-SA-4.0
-->

# execRunner stderr Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `execRunner` prints a child's captured stderr on success, so git hook output (a post-merge heal) reaches the user.

**Architecture:** Swap `execFileSync` for `spawnSync` in the shared runner, `packages/ghb-pr/src/exec.ts`. `spawnSync` returns captured stderr on success; `execFileSync` discards it. Print non-empty stderr on success. Keep the failure path: first non-empty of `stderr, stdout, message`, printed once, thrown as an `Error` carrying `stderr` and `stdout`.

**Tech Stack:** TypeScript, Node `child_process.spawnSync`, vitest projects `ghb-pr` and `ghb`.

**Spec:** XTC-150 — https://xenoterracide.atlassian.net/browse/XTC-150

## Global Constraints

- Commit subject ≤ 72 chars, conventional type from `git-conventional-commits.yaml`, mandatory body, `Assisted-by: GLM:glm-5.3` trailer.
- SPDX headers: the pre-commit hook's `reuse annotate` adds them. Never remove one.
- Shell safety: argv arrays, never shell strings.
- Targeted tests only; hooks and CI own the full suites.
- `stdio` stays `["ignore","pipe","pipe"]`. Stdout parsing stays.
- Mock return values annotate `SpawnSyncReturns<string>` without a cast — `no-unnecessary-type-assertion` rejects the cast once the helper carries the return annotation; the mocks fill `pid`, `output`, and `signal` the real object carries.

## Review Focus

- Child killed by signal: `status` is `null` with no `error`. The runner must fail loudly, not return `""`. Test: mock `status: null` → throws.
- Spawn error (ENOENT): `spawnSync` sets `result.error` instead of throwing. The runner must throw `result.error` after printing its message. Test: mock `error: new Error("only a message")`.
- Stdout parsing regression: callers parse `rev-list --count` and `status --porcelain`. The runner must still return `result.stdout`. Test: success mock returns its stdout verbatim.
- Double print on failure: stderr must print once. Test: failure mock with stderr and stdout → `console.error` called exactly once, with stderr only.
- Quiet success with empty stderr: the one-line contract holds. Test: success mock with `stderr: ""` → `console.error` not called.

---

### Task 1: execRunner prints captured stderr

**Files:**
- Modify: `packages/ghb-pr/src/exec.ts`
- Modify: `packages/ghb-pr/src/index.ts:5` (runner contract comment)
- Modify: `packages/ghb-pr/test/exec-errors.test.ts`
- Create: `packages/ghb-pr/test/exec-stderr.test.ts`
- Modify: `packages/ghb/test/cli-bin.test.ts` (end-to-end)

**Interfaces:**
- Produces: `execRunner: (cmd: "git" | "gh", args: string[]) => string` — signature unchanged.
- Produces: thrown failure `Error & { stderr: string; stdout: string; message: string }`, message `Command failed: ${cmd} ${args.join(" ")}`.
- Consumes: every `pr sync` and `pr verify` call site uses `Runner` unchanged.

- [x] **Step 1: Write the failing unit tests**

`packages/ghb-pr/test/exec-stderr.test.ts` (new). Mock `node:child_process` with `spawnSync: vi.fn()`; spy `console.error`.

```ts
it("prints captured stderr on success", () => {
  vi.mocked(spawnSync).mockReturnValue(
    result({ status: 0, stdout: "out", stderr: "hook heal\n" }),
  );

  expect(execRunner("git", ["merge", "origin/main", "--quiet"])).toBe("out");
  expect(error).toHaveBeenCalledTimes(1);
  expect(error).toHaveBeenCalledWith("hook heal\n");
});

it("stays quiet when the child writes no stderr", () => {
  vi.mocked(spawnSync).mockReturnValue(result({ status: 0, stdout: "out", stderr: "" }));

  expect(execRunner("git", ["status"])).toBe("out");
  expect(error).not.toHaveBeenCalled();
});
```

`result()` builds the `SpawnSyncReturns<string>` annotation named in Global Constraints.

`packages/ghb-pr/test/exec-errors.test.ts` (rewrite). Swap the `execFileSync` mock for `spawnSync`. Keep the `printedError()` helper shape: run, collect `console.error` calls, assert.

```ts
it("prints stderr once when the child fails", () => {
  // mock: { status: 1, stdout: "child stdout", stderr: "child stderr" }
  // printedError() === "child stderr"; the thrown value carries
  // { stderr: "child stderr", stdout: "child stdout" }
});

it("prints the child stdout when stderr is empty", () => {
  // mock: { status: 1, stdout: "child stdout", stderr: "" }
  // printedError() === "child stdout"
});

it("prints the failure message when output is empty", () => {
  // mock: { status: 1, stdout: "", stderr: "" }
  // printedError() contains "Command failed: git status"
});

it("prints and throws result.error when the child cannot spawn", () => {
  // mock: { status: null, stdout: "", stderr: "", error: new Error("only a message") }
  // printedError() === "only a message"; the thrown value is that error
});

it("fails loudly when the child dies to a signal", () => {
  // mock: { status: null, stdout: "", stderr: "" }
  // expect(() => execRunner("git", ["status"])).toThrow()
});
```

- [x] **Step 2: Run the unit tests to verify they fail**

Run: `pnpm exec vitest run --project ghb-pr test/exec-stderr.test.ts test/exec-errors.test.ts`
Expected: FAIL. `exec-stderr` cannot import a `spawnSync` the module never calls; the rewritten `exec-errors` cases fail against the old throw-based catch.

- [x] **Step 3: Write the failing end-to-end test**

`packages/ghb/test/cli-bin.test.ts`, new describe `the installed bin pr sync`. One test: `prints post-merge hook stderr even when the hook fails`.

- Setup with the existing `run` helper: `mkdtempSync` a bare origin and a work clone; `git config user.email`/`user.name` in the clone; commit on `main`, push; branch `feature`, commit, push; `main` commit, push; `git remote set-head origin -a`; checkout `feature`.
- Hook: `writeFileSync(join(work, ".git", "hooks", "post-merge"), '#!/bin/sh\necho "post-merge hook ran" >&2\nexit 1\n')`, then `chmodSync(..., 0o755)`.
- Run: `spawnSync(bin, ["pr", "sync"], { cwd: work, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })`.
- Assert: `status === 0`; `stderr` contains `post-merge hook ran`; `stdout` contains `merged 1 commits`.
- Cleanup: `rmSync` both dirs in a `finally`.

The hook's `exit 1` never reaches the runner — git keeps the merge at exit 0 (spec Evidence) — so this one test covers both acceptance cases: hook stderr on success, and a failing hook's message. Cross-stream ordering is structural: the print happens inside the runner call; `merged 1 commits` prints after it returns.

- [x] **Step 4: Run the end-to-end test to verify it fails**

Run: `pnpm exec vitest run --project ghb test/cli-bin.test.ts`
Expected: FAIL — the hook line is absent from captured stderr. Exit stays 0 and `merged 1 commits` still prints.

- [x] **Step 5: Implement the runner rewrite**

`packages/ghb-pr/src/exec.ts`: `execFileSync` → `spawnSync`, same options (`encoding: "utf8"`, `env` with `NO_COLOR: "1"`, `stdio: ["ignore","pipe","pipe"]`). Body: `result.error` → print its message, throw it; `status !== 0` → build the failure `Error` from the Interfaces block, print the first non-empty of `[stderr, stdout, message]`, throw it; success → print non-empty stderr, return `stdout`. Rewrite the piped-stderr comment: capture now feeds the success print too.

`packages/ghb-pr/src/index.ts:5`: the contract comment reads `quiet on success` — extend it with `unless the child writes stderr`.

- [x] **Step 6: Run the unit tests to verify they pass**

Run: `pnpm exec vitest run --project ghb-pr`
Expected: PASS — 9 test files.

- [x] **Step 7: Run the end-to-end test to verify it passes**

Run: `pnpm exec vitest run --project ghb test/cli-bin.test.ts`
Expected: PASS — the hook line lands in captured stderr next to `merged 1 commits`.

- [x] **Step 8: Commit**

Tick this task's checkboxes in this plan file first — the committed plan is the completion record.

Subject: `fix(pr): print child stderr after the child exits`

Body:

```text
- swap execFileSync for spawnSync in the shared execRunner, which returns
  captured stderr on success
- print non-empty captured stderr on success; keep the failure fallbacks
  printing once, first non-empty of stderr, stdout, message
- keep the thrown-error shape and the ENOENT path
- pin the behavior with unit tests and a packed-bin post-merge hook test

A failing post-merge heal looked like a clean merge: git keeps the merge
at exit 0, and execFileSync discarded the buffered hook stderr.

Closes https://xenoterracide.atlassian.net/browse/XTC-150
Assisted-by: GLM:glm-5.3
```
