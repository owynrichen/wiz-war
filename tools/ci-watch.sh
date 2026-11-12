#!/bin/sh
# Waits for CI on the current commit to start, watches it to completion, and prints each job's result.
# Usage: tools/ci-watch.sh
sha=$(git rev-parse HEAD)
id=""
for i in $(seq 1 60); do
  id=$(gh run list --commit "$sha" --limit 1 --json databaseId -q '.[0].databaseId' 2>/dev/null)
  [ -n "$id" ] && break
  sleep 5
done
[ -z "$id" ] && { echo "no CI run found for $sha"; exit 1; }
gh run watch "$id" --interval 15 >/dev/null 2>&1
gh run view "$id" --json jobs -q '.jobs[] | "\(.conclusion) \(.name)"'
