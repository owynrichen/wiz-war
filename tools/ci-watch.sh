#!/bin/sh
# Waits for the current branch's PR checks to register, then watches them to completion.
# Usage: tools/ci-watch.sh [pr]
pr="$1"
for i in $(seq 1 30); do
  gh pr checks $pr >/dev/null 2>&1 && break
  sleep 5
done
gh pr checks $pr --watch --interval 15 >/dev/null 2>&1
gh pr checks $pr 2>&1 | awk '{print $1, $2}' | sort -u
