#!/bin/sh

# SPDX-FileCopyrightText: 2026 Caleb Cushing
#
# SPDX-License-Identifier: MIT

# Heals the toolchain after tool version or lockfile changes. Hooks, direnv,
# and contribute all call it; every step no-ops fast when nothing changed.
# Always exits 0: a failed heal must not break checkout, merge, direnv, or
# contribute.

[ -n "$CI" ] && exit 0

# Work from the repo root regardless of the caller's cwd.
heal_dir=${0%/*}
[ "$heal_dir" = "$0" ] && heal_dir=.
cd "$heal_dir/../../.." || exit 0

# One lock and one log per user: ~/.asdf and ~/.local/bin are user-global,
# so every worktree and checkout races the same state. An unopenable state
# dir means no logging, not failure.
state_dir=${XDG_STATE_HOME:-$HOME/.local/state}/heal
mkdir -p "$state_dir" 2>/dev/null
# the pid suffix keeps same-second starts from sharing one log
log=$state_dir/heal-$(date -u +%Y%m%dT%H%M%SZ)-$$.log
{
  printf 'heal run %s\nrepo: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(pwd)"
} 2>/dev/null >"$log" || log=/dev/null

# Keep the newest 10 run logs, this run's included; names sort by time.
set -- "$state_dir"/heal-*.log
while [ $# -gt 10 ]; do
  rm -f "$1"
  shift
done

# run_step <name> <cmd...> logs the step and returns its exit status.
run_step() {
  step_name=$1
  shift
  {
    printf '\n== %s %s\n' "$step_name" "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    "$@"
  } >>"$log" 2>&1
}

# warn <message> reaches stderr and the log; the log path follows it.
warn() {
  echo "heal: $*; log: $log" >&2
  echo "heal: $*" >>"$log" 2>/dev/null
}

# verify_pins logs the readable state, then checks every pin directly;
# asdf current exits 0 even when a pin is uninstalled. A line may carry
# several versions; a final line may lack its newline. A `system` pin
# uses PATH binaries and has no install path, so it counts as met.
verify_pins() {
  run_step "asdf current" asdf current
  while read -r tool versions || [ -n "$tool" ]; do
    case $tool in '' | \#*) continue ;; esac
    for version in $versions; do
      case $version in system) continue ;; esac
      asdf where "$tool" "$version" >/dev/null 2>&1 || return 1
    done
  done <.tool-versions
  return 0
}

# Serialize heals. A timeout skips: the next event heals. A missing flock
# or an unopenable lock means no locking, not failure.
if command -v flock >/dev/null 2>&1 && true 2>/dev/null >>"$state_dir/lock"; then
  exec 9>>"$state_dir/lock"
  if ! flock -w "${HEAL_LOCK_WAIT:-300}" 9; then
    warn "another heal holds the lock; skipping"
    exit 0
  fi
fi

if [ -f .tool-versions ]; then
  if command -v asdf >/dev/null 2>&1; then
    run_step "asdf install" asdf install ||
      warn "asdf install failed"
    if ! verify_pins; then
      warn "unmet pin in .tool-versions"
      # stale plugin definitions look like bad versions; refresh, retry once
      run_step "asdf plugin update --all" asdf plugin update --all ||
        warn "asdf plugin update --all failed"
      run_step "asdf install (retry)" asdf install ||
        warn "asdf install (retry) failed"
      verify_pins || warn "unmet pin in .tool-versions (retry)"
    fi
  else
    warn "asdf absent; skipping toolchain pins"
  fi
fi

if [ -f package.json ]; then
  if ! run_step "corepack check" corepack --version; then
    run_step "corepack install" npm install --global corepack ||
      warn "corepack install failed"
    run_step "asdf reshim nodejs" asdf reshim nodejs ||
      warn "asdf reshim nodejs failed"
  fi
  # corepack enable exits ENOENT when the directory is missing
  mkdir -p "$HOME/.local/bin"
  run_step "corepack enable" corepack enable --install-directory ~/.local/bin ||
    warn "corepack enable failed"
  # the shims land outside the default PATH on a clean machine
  export PATH="$HOME/.local/bin:$PATH"
fi

if [ -f package.json ]; then
  if [ -f pnpm-lock.yaml ]; then
    run_step "pnpm install" pnpm install --frozen-lockfile --reporter=silent ||
      warn "pnpm install failed"
  else
    run_step "pnpm install" pnpm install --reporter=silent ||
      warn "pnpm install failed"
  fi
fi

if [ -f pyproject.toml ]; then
  if [ -f uv.lock ]; then
    run_step "uv sync" uv sync --frozen --quiet || warn "uv sync failed"
  else
    run_step "uv sync" uv sync --quiet || warn "uv sync failed"
  fi
fi

run_step "git config hooksPath" git config core.hooksPath .config/git/hooks ||
  warn "hooksPath config failed"

exit 0
