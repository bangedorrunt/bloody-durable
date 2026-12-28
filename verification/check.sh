#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
CHECKER="${STATELY_CHECK:-$HOME/.agents/skills/stately/scripts/stately-check}"
if [ ! -f "$CHECKER" ]; then
  printf 'stately-check not found at %s\n' "$CHECKER" >&2
  exit 2
fi
rm -rf verification/runs
mkdir -p verification/runs
sh "$CHECKER" check verification/actors/model.json --rules verification/actors/rules.json --out verification/runs/actors
sh "$CHECKER" check verification/xstate/model.json --rules verification/xstate/rules.json --out verification/runs/xstate
sh "$CHECKER" conform verification/xstate/model.json --rules verification/xstate/rules.json --trace verification/xstate/trace.jsonl --out verification/runs/xstate-conform
