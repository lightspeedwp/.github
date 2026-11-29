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
