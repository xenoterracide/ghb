// SPDX-FileCopyrightText: 2026 Caleb Cushing
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import { execRunner } from "../src/exec.js";

// vitest hoists vi.mock above the imports regardless of position
vi.mock("node:child_process", () => ({ spawnSync: vi.fn() }));

interface ChildResult {
  status: number | null;
  stdout: string;
  stderr: string;
  error?: Error;
}

// the real result carries pid, output, and signal the runner never reads;
// the mock fills them so the shape matches SpawnSyncReturns<string>
const result = (partial: ChildResult): SpawnSyncReturns<string> => ({
  pid: 1,
  output: [null, "", ""],
  signal: null,
  ...partial,
});

// the runner must throw: collect the thrown value and every printed
// line, since each failure path prints exactly once before throwing
function thrownAndPrinted(partial: ChildResult): { thrown: unknown; printed: string[] } {
  vi.mocked(spawnSync).mockReturnValue(result(partial));
  const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  let thrown: unknown;

  try {
    execRunner("git", ["status"]);
  } catch (e) {
    thrown = e;
  }

  return { thrown, printed: error.mock.calls.map((call) => String(call[0])) };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("execRunner failure output", () => {
  it("prints stderr once when the child fails", () => {
    const { thrown, printed } = thrownAndPrinted({ status: 1, stdout: "child stdout", stderr: "child stderr" });

    expect(thrown).toBeInstanceOf(Error);
    expect(printed).toEqual(["child stderr"]);
    expect((thrown as { stderr?: string }).stderr).toBe("child stderr");
    expect((thrown as { stdout?: string }).stdout).toBe("child stdout");
  });
});

describe("execRunner output fallbacks", () => {
  it("prints the child stdout when stderr is empty", () => {
    const { printed } = thrownAndPrinted({ status: 1, stdout: "child stdout", stderr: "" });

    expect(printed.join(" ")).toBe("child stdout");
  });

  it("prints the failure message when output is empty", () => {
    const { printed } = thrownAndPrinted({ status: 1, stdout: "", stderr: "" });

    expect(printed.join(" ")).toContain("Command failed: git status");
  });
});

describe("execRunner spawn failures", () => {
  it("prints and throws result.error when the child cannot spawn", () => {
    const failure = new Error("only a message");
    const { thrown, printed } = thrownAndPrinted({ status: null, stdout: "", stderr: "", error: failure });

    expect(thrown).toBe(failure);
    expect(printed).toEqual(["only a message"]);
  });

  it("fails loudly when the child dies to a signal", () => {
    const { thrown, printed } = thrownAndPrinted({ status: null, stdout: "", stderr: "" });

    expect(thrown).toBeInstanceOf(Error);
    expect(printed.join(" ")).toContain("Command failed: git status");
  });
});

describe("execRunner spawn output", () => {
  it("prints and preserves captured output when result.error carries it", () => {
    const failure = new Error("only a message");
    const { thrown, printed } = thrownAndPrinted({
      status: null,
      stdout: "child stdout",
      stderr: "child stderr",
      error: failure,
    });

    expect(thrown).toBe(failure);
    expect(printed).toEqual(["child stderr"]);
    expect((failure as { stderr?: string }).stderr).toBe("child stderr");
    expect((failure as { stdout?: string }).stdout).toBe("child stdout");
  });
});
