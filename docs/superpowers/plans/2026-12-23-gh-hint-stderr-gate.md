<!--
SPDX-FileCopyrightText: 2026 Caleb Cushing

SPDX-License-Identifier: CC-BY-NC-SA-4.0
SPDX-License-Identifier: GPL-3.0-or-later
-->

# gh hint stderr gate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `execRunner` stops printing a successful `gh` child's stderr, so `ghb pr verify` no longer emits gh's eight-line `gh event listen` hint.

**Architecture:** Gate the success-stderr print in the shared runner, `packages/ghb-pr/src/exec.ts`, on `cmd === "git"`. Only git children run hooks, and the success print exists for hook output (XTC-150). gh children are reads: stdout is the data, stderr carries hints. Failure paths keep the fallback chain, so real gh errors still print.

**Tech Stack:** TypeScript, Node `child_process.spawnSync`, vitest project `ghb-pr`.

**Spec:** XTC-197 — https://xenoterracide.atlassian.net/browse/XTC-197

## Global Constraints

- Commit subject ≤ 72 chars, conventional type from `git-conventional-commits.yaml`, mandatory body, `Assisted-by: GLM:glm-5.3` trailer.
- SPDX headers: the pre-commit hook's `reuse annotate` adds them.
- Targeted tests only; hooks and CI own the full suites.
- `stdio` stays `["ignore","pipe","pipe"]`; stdout parsing stays.
- Runner signature unchanged: `(cmd: "git" | "gh", args: string[]) => string`.
- No new dependencies.

## Review Focus

- gh failure output: a failing `gh` child must still print its stderr first. Pinned by `exec-errors.test.ts`; keep green.
- git hook regression: XTC-150's success-stderr test in `exec-stderr.test.ts` and the packed-bin post-merge test in `cli-bin.test.ts` must stay green.
- Double print on gh failure: stderr prints once. Pinned by `exec-errors.test.ts`.
- Quiet success with empty stderr: either command prints nothing. Pinned by `exec-stderr.test.ts`.
- The gate must not swallow failure diagnostics: only success stderr is gated.

---

### Task 1: gate success-stderr printing on git children

**Files:**

- Modify: `packages/ghb-pr/src/exec.ts`
- Modify: `packages/ghb-pr/src/index.ts:5` (runner contract comment)
- Modify: `packages/ghb-pr/test/exec-stderr.test.ts`

**Interfaces:**

- Consumes: `Runner = (cmd: "git" | "gh", args: string[]) => string`; call sites unchanged.
- Produces: same signature. Success-stderr printing now git-only; failure paths and the thrown-error shape unchanged.

- [x] **Step 1: Write the failing unit test**

`packages/ghb-pr/test/exec-stderr.test.ts`, new case in the existing describe:

```ts
it("stays quiet when a gh child writes stderr on success", () => {
  vi.mocked(spawnSync).mockReturnValue(
    result({ status: 0, stdout: "{}\n", stderr: "hint: use gh event listen\n" }),
  );
  const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

  expect(execRunner("gh", ["pr", "view", "--json", "state"])).toBe("{}\n");
  expect(error).not.toHaveBeenCalled();
});
```

- [x] **Step 2: Run the test to verify it fails**

Run: `pnpm exec vitest run --project ghb-pr test/exec-stderr.test.ts`
Expected: FAIL — the runner prints the gh child's stderr.

- [x] **Step 3: Implement the gate**

`packages/ghb-pr/src/exec.ts`: `if (result.stderr !== "")` becomes `if (cmd === "git" && result.stderr !== "")`. Comment says why: only git children run hooks and the success print exists for hook output (XTC-150); gh's success stderr carries hints, like gh 2.107's `gh event listen` ad on every `pr view`.

`packages/ghb-pr/src/index.ts:5`: contract comment reads `quiet on success unless a git child writes stderr, loud on failure`.

- [x] **Step 4: Run the project suite to verify it passes**

Run: `pnpm exec vitest run --project ghb-pr`
Expected: PASS — every test file.

- [x] **Step 5: Live check against real gh**

Write `/tmp/opencode/live-check.ts` importing the worktree's `src/exec.js`; run it with `pnpm exec tsx`, stderr to `/tmp/opencode/live-stderr.txt`. The runner calls `gh pr view 229 --repo xenoterracide/kalix --json state`. Expected: the stderr file stays empty; stdout prints the JSON state.

- [x] **Step 6: Commit**

Tick this task's checkboxes first.

Subject: `fix(pr): stop printing gh child stderr on success`

Body:

```text
- gate the runner's success-stderr print on git children; only they run
  hooks, and the print exists for hook output
- gh children are reads: stdout carries the data, stderr carries hints,
  like gh 2.107's gh event listen ad on every pr view
- failure paths keep the fallback chain, so gh errors still print

Closes https://xenoterracide.atlassian.net/browse/XTC-197
Assisted-by: GLM:glm-5.3
```
