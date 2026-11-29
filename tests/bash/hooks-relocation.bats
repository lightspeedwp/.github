#!/usr/bin/env bats

# Regression coverage for executable shell hook entry points under scripts/hooks/.

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  HOOKS_DIR="$REPO_ROOT/scripts/hooks"
  TEST_REPO="$BATS_TEST_TMPDIR/repo"
  mkdir -p "$TEST_REPO"
  cd "$TEST_REPO"
  git init -q
}

@test "shell hook entry points live under scripts/hooks" {
  for hook in \
    meta-agent-validate.sh \
    pr-checklist-validator.sh \
    pr-merge-governance-validator.sh \
    pre-commit-agent-spec-validation.sh \
    pre-commit-registry.sh; do
    [ -f "$HOOKS_DIR/$hook" ]
    [ -x "$HOOKS_DIR/$hook" ]
    [ ! -e "$REPO_ROOT/hooks/$hook" ]
  done
}

@test "registry hook resolves the repository root from scripts/hooks" {
  mkdir -p scripts/hooks scripts/validation agents
  cp "$HOOKS_DIR/pre-commit-registry.sh" scripts/hooks/pre-commit-registry.sh
  cat > scripts/validation/validate-registries.js <<'JS'
const fs = require('node:fs');
fs.writeFileSync(process.env.VALIDATION_MARKER, process.argv.slice(2).join('\n'));
JS
  printf '{"version":"v1.0.0"}\n' > agents/registry.json
  git add agents/registry.json
  export VALIDATION_MARKER="$BATS_TEST_TMPDIR/validation.args"

  run bash scripts/hooks/pre-commit-registry.sh

  [ "$status" -eq 0 ]
  [ "$(cat "$VALIDATION_MARKER")" = "--check-freshness" ]
}

@test "PR checklist tolerates an unset editor and drains a large staged diff" {
  mkdir -p scripts/hooks
  cp "$HOOKS_DIR/pr-checklist-validator.sh" scripts/hooks/
  git checkout -q -b docs/hook-test
  seq 1 100 | sed 's/^/line /' > staged.txt
  git add staged.txt

  run env -u GIT_EDITOR bash scripts/hooks/pr-checklist-validator.sh

  [ "$status" -eq 0 ]
  [[ "$output" == *"PRE-COMMIT CHECKS COMPLETE"* ]]
}

@test "PR merge hook preserves the current-PR fallback under pipefail" {
  mkdir -p scripts/hooks bin
  cp "$HOOKS_DIR/pr-merge-governance-validator.sh" scripts/hooks/
  cat > bin/gh <<'SH'
#!/bin/bash
set -euo pipefail
if [ "$1 $2 $3" = "pr view --json" ]; then
  printf '%s\n' '4141'
  printf '%s\n' 'called' > "${FALLBACK_MARKER:?}"
elif [ "$1 $2 $3" = "pr view 4141" ]; then
  printf '%s\n' '{"body":"Closes #4142","headRefName":"docs/test-hook","template":"pr_docs.md"}'
else
  exit 1
fi
SH
  chmod +x bin/gh

  export FALLBACK_MARKER="$BATS_TEST_TMPDIR/fallback.called"
  run bash -c 'printf "%s\n" "{\"tool_input\":{\"command\":\"gh pr merge --squash\"}}" | PATH="$1:$PATH" bash scripts/hooks/pr-merge-governance-validator.sh' _ "$TEST_REPO/bin"

  [ "$status" -eq 0 ]
  [ "$(cat "$FALLBACK_MARKER")" = "called" ]
}
