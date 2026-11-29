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

@test "meta-agent hook avoids mapfile and tolerates an empty staged set" {
  run grep -n 'mapfile' "$HOOKS_DIR/meta-agent-validate.sh"
  [ "$status" -eq 1 ]

  mkdir -p agents/meta-agent
  run bash "$HOOKS_DIR/meta-agent-validate.sh"

  [ "$status" -eq 0 ]
  [[ "$output" == *"No staged Markdown files to validate."* ]]
}

@test "meta-agent hook validates staged Markdown only" {
  mkdir -p docs \
    agents/meta-agent/skills/frontmatter-validation \
    agents/meta-agent/skills/repo-type-detection
  cat > agents/meta-agent/skills/frontmatter-validation/frontmatter-validation.js <<'JS'
const fs = require('node:fs');

exports.validateFrontmatter = (file) => {
  fs.appendFileSync(process.env.VALIDATED_FILES, `${file}\n`);
  return { valid: true, errors: [] };
};
JS
  cat > agents/meta-agent/skills/repo-type-detection/repo-type-detection.js <<'JS'
exports.detectRepoType = () => 'test';
JS
  printf '# Staged Markdown\n' > 'docs/staged note.md'
  printf 'not markdown\n' > staged.txt
  git add 'docs/staged note.md' staged.txt
  export VALIDATED_FILES="$BATS_TEST_TMPDIR/validated-files"

  run bash "$HOOKS_DIR/meta-agent-validate.sh"

  [ "$status" -eq 0 ]
  [ "$(cat "$VALIDATED_FILES")" = 'docs/staged note.md' ]
  [[ "$output" == *"Checking: docs/staged note.md ... passed"* ]]
  [[ "$output" != *"Checking: staged.txt"* ]]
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

@test "registry hook fails closed when the checker is unavailable" {
  mkdir -p scripts/hooks agents
  cp "$HOOKS_DIR/pre-commit-registry.sh" scripts/hooks/pre-commit-registry.sh
  printf '{"version":"v1.0.0"}\n' > agents/registry.json
  git add agents/registry.json

  run bash scripts/hooks/pre-commit-registry.sh

  [ "$status" -eq 1 ]
  [[ "$output" == *"Registry validation script not found"* ]]
}

@test "registry hook fails closed when the checker rejects the registry" {
  mkdir -p scripts/hooks scripts/validation agents
  cp "$HOOKS_DIR/pre-commit-registry.sh" scripts/hooks/pre-commit-registry.sh
  printf 'exit 1\n' > scripts/validation/validate-registries.js
  printf '{"version":"v1.0.0"}\n' > agents/registry.json
  git add agents/registry.json

  run bash scripts/hooks/pre-commit-registry.sh

  [ "$status" -eq 1 ]
  [[ "$output" == *"Registry freshness validation failed"* ]]
}

@test "PR checklist tolerates an unset editor and drains a large staged diff" {
  mkdir -p scripts/hooks
  cp "$HOOKS_DIR/pr-checklist-validator.sh" scripts/hooks/
  git checkout -q -b docs/hook-test
  dd if=/dev/zero bs=1048576 count=4 2>/dev/null | tr '\0' 'x' > staged.txt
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

@test "PR merge hook accepts governance matches at the start of a large body" {
  mkdir -p scripts/hooks bin
  cp "$HOOKS_DIR/pr-merge-governance-validator.sh" scripts/hooks/
  {
    printf '## Summary\n\nFixes #4142\n\n'
    head -c 1048576 /dev/zero | tr '\0' x
  } > "$BATS_TEST_TMPDIR/pr-body.md"
  jq -n --rawfile body "$BATS_TEST_TMPDIR/pr-body.md" \
    '{body:$body,headRefName:"feat/large-body",template:"pr_feature.md"}' \
    > "$BATS_TEST_TMPDIR/pr.json"
  cat > bin/gh <<'SH'
#!/bin/bash
set -euo pipefail
if [ "$1 $2 $3" = "pr view 9001" ]; then
  cat "${PR_JSON:?}"
else
  exit 1
fi
SH
  chmod +x bin/gh

  export PR_JSON="$BATS_TEST_TMPDIR/pr.json"
  run bash -c 'printf "%s\n" "{\"tool_input\":{\"command\":\"gh pr merge 9001 --squash\"}}" | PATH="$1:$PATH" bash scripts/hooks/pr-merge-governance-validator.sh' _ "$TEST_REPO/bin"

  [ "$status" -eq 0 ]
  [ -z "$output" ]
}
