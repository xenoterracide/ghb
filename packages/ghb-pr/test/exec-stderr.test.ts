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

afterEach(() => {
  vi.restoreAllMocks();
});

describe("execRunner captured stderr", () => {
  it("prints captured stderr on success", () => {
    vi.mocked(spawnSync).mockReturnValue(result({ status: 0, stdout: "out", stderr: "hook heal\n" }));
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(execRunner("git", ["merge", "origin/main", "--quiet"])).toBe("out");
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith("hook heal\n");
  });

  it("stays quiet when the child writes no stderr", () => {
    vi.mocked(spawnSync).mockReturnValue(result({ status: 0, stdout: "out", stderr: "" }));
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(execRunner("git", ["status"])).toBe("out");
    expect(error).not.toHaveBeenCalled();
  });

  it("stays quiet when a gh child writes stderr on success", () => {
    vi.mocked(spawnSync).mockReturnValue(result({ status: 0, stdout: "{}\n", stderr: "hint: use gh event listen\n" }));
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(execRunner("gh", ["pr", "view", "--json", "state"])).toBe("{}\n");
    expect(error).not.toHaveBeenCalled();
  });
});
