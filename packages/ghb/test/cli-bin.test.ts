// SPDX-FileCopyrightText: 2026 Caleb Cushing
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { execFileSync, spawnSync, type SpawnSyncReturns } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { findSigningSubkey, parseColonKeys } from "@xenoterracide/ghb-signing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// The root tsc project compiles test files as CommonJS, so import.meta is
// unavailable here; walk up from the cwd to the workspace root instead.
const findRepoRoot = (start: string): string => {
  let dir = start;
  while (dirname(dir) !== dir) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) {
      return dir;
    }
    dir = dirname(dir);
  }
  throw new Error("could not find the workspace root");
};

const repoRoot = findRepoRoot(process.cwd());
const workDir = mkdtempSync(join(tmpdir(), "ghb-bin-"));
const packsDir = join(workDir, "packs");
const installDir = join(workDir, "install");

const run = (command: string, args: string[], cwd: string): string =>
  execFileSync(command, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

// clipanion writes usage errors to stdout; runtime errors to stderr. The
// bin is executed directly, never through an explicit `node <script>`:
// production always goes through the kernel and the script's shebang
const runExpectingFailure = (bin: string, args: string[]): string => {
  try {
    run(bin, args, workDir);
  } catch (e) {
    return `${(e as { stdout?: string }).stdout ?? ""}${(e as { stderr?: string }).stderr ?? ""}`;
  }
  throw new Error(`expected a nonzero exit: ghb ${args.join(" ")}`);
};

const runWithInput = (
  bin: string,
  args: string[],
  opts: { input: string; env: Record<string, string | undefined> },
): string =>
  execFileSync(bin, args, {
    cwd: workDir,
    encoding: "utf8",
    env: opts.env,
    input: opts.input,
    stdio: ["pipe", "pipe", "pipe"],
  });

const createGnupgHome = (): string => mkdtempSync(join(tmpdir(), "ghb-signing-"));

function generateUid(): string {
  return `Ghb Signing Test <test-${Date.now()}-${Math.random().toString(36).slice(2)}@example.invalid>`;
}

function loopbackArgs(): string[] {
  return ["--batch", "--pinentry-mode", "loopback", "--passphrase-fd", "0"];
}

interface KeyPair {
  primaryFpr: string;
  subkeyFpr: string;
}

function primaryFingerprint(env: Record<string, string>): string {
  const keys = parseColonKeys(execFileSync("gpg", ["--list-keys", "--with-colons"], { encoding: "utf8", env }));
  return keys[0].fingerprint;
}

function subkeyFingerprint(env: Record<string, string>): string {
  const keys = parseColonKeys(execFileSync("gpg", ["--list-keys", "--with-colons"], { encoding: "utf8", env }));
  const subkey = findSigningSubkey(keys[0]);
  if (subkey === undefined) {
    throw new Error("signing subkey missing after key generation");
  }
  return subkey.fingerprint;
}

function generateSigningKey(home: string, passphrase: string, expiry = "1y"): KeyPair {
  const env = { ...process.env, GNUPGHOME: home };
  const uid = generateUid();
  const args = loopbackArgs();

  execFileSync("gpg", [...args, "--quick-generate-key", uid, "ed25519", "cert", expiry], {
    encoding: "utf8",
    env,
    input: passphrase,
  });

  const primaryFpr = primaryFingerprint(env);

  execFileSync("gpg", [...args, "--quick-add-key", primaryFpr, "ed25519", "sign", expiry], {
    encoding: "utf8",
    env,
    input: passphrase,
  });

  const subkeyFpr = subkeyFingerprint(env);

  return { primaryFpr, subkeyFpr };
}

let bin = "";

// pack applies publishConfig (main -> dist) and rewrites workspace:^,
// so only the packed form can run under plain node; prepack builds
function packPackages(): void {
  for (const pkg of ["ghb", "ghb-pr", "ghb-secrets-sync", "ghb-signing"]) {
    run("pnpm", ["pack", "--pack-destination", packsDir], join(repoRoot, "packages", pkg));
  }
}

function packedTarballs(): string[] {
  return run("ls", [packsDir], workDir)
    .split("\n")
    .filter((line) => line.endsWith(".tgz"))
    .map((name) => join(packsDir, name));
}

function installTarballs(tarballs: string[]): void {
  // one prefix, never three globals: npm -g installs each tarball as
  // its own root and nests a clipanion copy per package; option specs
  // carry a module-scoped symbol, so the parser only saw specs from
  // its own copy and every flag and positional of a subpackage's
  // commands died as a syntax error. One root hoists one clipanion
  // every package shares
  run("npm", ["install", "--prefix", installDir, ...tarballs], workDir);
}

beforeAll(() => {
  packPackages();
  installTarballs(packedTarballs());
  bin = join(installDir, "node_modules", ".bin", "ghb");
}, 60000);

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

describe("the installed bin help", () => {
  it("answers help when installed from tarballs and invoked through its bin link", () => {
    const stdout = run(bin, ["--help"], workDir);

    expect(stdout).toContain("ghb <command>");
  });
});

describe("the installed bin pr verify", () => {
  it("binds pr verify's flags and PR selector instead of rejecting them", () => {
    const output = runExpectingFailure(bin, ["pr", "verify", "--interval", "5", "--timeout", "10", "585"]);

    expect(output).toContain("not a git repository");
    expect(output).not.toContain("Unknown Syntax Error");
  });
});

// a true merge needs a commit on both sides: main moves after the feature
// branch, so merging origin/main into feature creates a merge commit and
// fires post-merge
function setupSyncRepo(origin: string, work: string): void {
  const bare = join(origin, "origin.git");
  run("git", ["init", "--bare", "-b", "main", bare], origin);
  run("git", ["clone", bare, work], origin);
  run("git", ["config", "user.email", "test@example.invalid"], work);
  run("git", ["config", "user.name", "test"], work);
  run("git", ["commit", "--quiet", "--allow-empty", "-m", "one"], work);
  run("git", ["push", "--quiet", "-u", "origin", "main"], work);
  run("git", ["checkout", "--quiet", "-b", "feature"], work);
  run("git", ["commit", "--quiet", "--allow-empty", "-m", "two"], work);
  run("git", ["push", "--quiet", "-u", "origin", "feature"], work);
  run("git", ["checkout", "--quiet", "main"], work);
  run("git", ["commit", "--quiet", "--allow-empty", "-m", "three"], work);
  run("git", ["push", "--quiet"], work);
  run("git", ["remote", "set-head", "origin", "-a"], work);
  run("git", ["checkout", "--quiet", "feature"], work);
}

// git runs post-merge after the merge lands; the hook's exit 1 cannot fail
// the merge, so its stderr is the only signal a heal ever ran
function failingPostMergeHook(work: string): void {
  const hook = join(work, ".git", "hooks", "post-merge");
  writeFileSync(hook, '#!/bin/sh\necho "post-merge hook ran" >&2\nexit 1\n');
  chmodSync(hook, 0o755);
}

// the whole scenario in one place: build the repo, install the failing
// hook, run the packed bin, clean up, return the captured run
function runPrSyncWithFailingHook(): SpawnSyncReturns<string> {
  const origin = mkdtempSync(join(tmpdir(), "ghb-sync-origin-"));
  const work = mkdtempSync(join(tmpdir(), "ghb-sync-work-"));

  try {
    setupSyncRepo(origin, work);
    failingPostMergeHook(work);

    return spawnSync(bin, ["pr", "sync"], {
      cwd: work,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } finally {
    rmSync(origin, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
}

describe("the installed bin pr sync", () => {
  it("prints post-merge hook stderr even when the hook fails", () => {
    const outcome = runPrSyncWithFailingHook();

    expect(outcome.status).toBe(0);
    expect(outcome.stderr).toContain("post-merge hook ran");
    expect(outcome.stdout).toContain("merged 1 commits");
  });
});

describe("the installed bin secrets get", () => {
  it("binds the secrets commands' positionals instead of rejecting them", () => {
    const output = runExpectingFailure(bin, ["secrets", "get", "NO_SUCH_SECRET"]);

    expect(output).toContain('Could not resolve secret "NO_SUCH_SECRET"');
    expect(output).not.toContain("Unknown Syntax Error");
  });
});

describe("the installed bin secrets sync env-file", () => {
  it("delivers --env-file to the command instead of node", () => {
    const output = runExpectingFailure(bin, ["secrets", "sync", "--env-file", join(workDir, "no-such.env")]);

    expect(output).toContain("Env file not found");
    expect(output).not.toContain(".env: not found");
  });
});

describe("the installed bin signing check", () => {
  it("binds signing check's --key instead of rejecting it", () => {
    const output = runExpectingFailure(bin, ["signing", "check", "--key", "8042ED9A"]);

    expect(output).toContain("must be a full fingerprint");
    expect(output).not.toContain("Unknown Syntax Error");
  });
});

describe("the installed bin signing export", () => {
  it("exports the armored key from a piped passphrase", () => {
    const home = createGnupgHome();
    const PASS = "correct horse battery staple";
    generateSigningKey(home, PASS);

    try {
      const output = runWithInput(bin, ["signing", "export"], {
        input: PASS,
        env: { ...process.env, GNUPGHOME: home },
      });

      expect(output).toContain("BEGIN PGP PRIVATE KEY BLOCK");
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
