// SPDX-FileCopyrightText: 2026 Caleb Cushing
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { spawnSync, type SpawnSyncReturns } from "node:child_process";

export type Runner = (cmd: "git" | "gh", args: string[]) => string;

interface CommandFailure extends Error {
  stderr: string;
  stdout: string;
}

// the thrown failure carries the child's captured output; the runner
// prints the first non-empty piece once, before throwing
const commandFailure = (cmd: string, args: string[], result: SpawnSyncReturns<string>): CommandFailure => {
  const failure = Object.assign(new Error(`Command failed: ${cmd} ${args.join(" ")}`), {
    stderr: result.stderr,
    stdout: result.stdout,
  });
  const output = [failure.stderr, failure.stdout, failure.message].find((s) => s.length > 0);
  console.error(output ?? failure.message);
  return failure;
};

// Node sets result.error for more than ENOENT: ENOBUFS (a child over
// maxBuffer) arrives with captured, truncated output, and the old
// execFileSync path preserved it; print the same fallback chain and
// attach the fields so a spawn failure keeps what the child wrote
const spawnFailure = (error: Error, result: SpawnSyncReturns<string>): CommandFailure => {
  const failure = Object.assign(error, { stderr: result.stderr, stdout: result.stdout });
  const output = [failure.stderr, failure.stdout, failure.message].find((s) => s.length > 0);
  console.error(output ?? failure.message);
  return failure;
};

// spawnSync, not execFileSync: execFileSync discarded captured stderr on
// success, so a hook that printed and exited 0 (the post-merge heal)
// vanished; spawnSync hands it back and the runner prints it once
export const execRunner: Runner = (cmd, args) => {
  const result = spawnSync(cmd, args, {
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" },
    // stderr piped, not inherited: the runner owns the single print —
    // the child's failure above, or its hook output right here —
    // instead of a live copy plus a second console.error
    stdio: ["ignore", "pipe", "pipe"],
  });

  if (result.error !== undefined) {
    throw spawnFailure(result.error, result);
  }

  if (result.status !== 0) {
    throw commandFailure(cmd, args, result);
  }

  // the success print is for hook output, and only git children run
  // hooks; gh's success stderr carries hints instead — gh 2.107 puts its
  // gh event listen ad on every pr view — so it is dropped, and the
  // failure paths above keep real gh errors printing
  if (cmd === "git" && result.stderr !== "") {
    console.error(result.stderr);
  }

  return result.stdout;
};
