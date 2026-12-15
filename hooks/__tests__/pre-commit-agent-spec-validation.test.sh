#!/bin/bash

# Exercise the real hook with one staged specification per repository.
set -euo pipefail
repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
hook="$repo_root/hooks/pre-commit-agent-spec-validation.sh"
fixtures="$repo_root/.github/scripts/__tests__/fixtures"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT

# Do not inherit Git's repository/index selection when run from a hook.
while IFS= read -r variable; do
  [ -n "$variable" ] && unset "$variable"
done < <(git rev-parse --local-env-vars)

run_case() (
  local fixture=$1 expected_status=$2 diagnostic=${3:-} worktree=${4:-}
  local dir file="staged spec's.agent.md" output status=0
  dir=$(mktemp -d "$tmp/case.XXXXXX")
  cd "$dir"
  git init -q
  cp -- "$fixture" "$file"
  git add -- "$file"
  if [ -n "$worktree" ]; then
    cp -- "$worktree" "$file"
  fi
  output=$(bash "$hook" 2>&1) || status=$?
  if [ "$status" -ne "$expected_status" ] || [[ "$output" != *"$diagnostic"* ]]; then
    printf 'FAIL %s: expected exit %s and %s, got exit %s\n%s\n' \
      "${fixture##*/}" "$expected_status" "$diagnostic" "$status" "$output"
    return 1
  fi
  printf 'PASS %s\n' "${fixture##*/}"
)

run_case "$fixtures/valid-agent.agent.md" 0 'All agent specs are valid' "$fixtures/no-frontmatter.agent.md"
run_case "$fixtures/missing-fields.agent.md" 1 "'category'"
run_case "$fixtures/invalid-date-format.agent.md" 1 '/created_date'
run_case "$fixtures/invalid-status.agent.md" 1 '/status'
run_case "$fixtures/invalid-file-type.agent.md" 1 '/file_type' "$fixtures/valid-agent.agent.md"
run_case "$fixtures/draft-agent.agent.md" 0 'All agent specs are valid'
run_case "$fixtures/deprecated-agent.agent.md" 0 'All agent specs are valid'
run_case "$fixtures/no-frontmatter.agent.md" 1 'Missing frontmatter delimiter'
run_case "$fixtures/empty-name.agent.md" 1 '/name'
run_case "$fixtures/config-agent.agent.md" 0 'All agent specs are valid'

sed 's/^last_updated:.*/last_updated: 2026-09-02T12:30:00-04:00/' \
  "$fixtures/valid-agent.agent.md" > "$tmp/unquoted-date-time.agent.md"
sed 's/^last_updated:.*/last_updated: "2026-09-02T12:30:00Z"/' \
  "$fixtures/valid-agent.agent.md" > "$tmp/quoted-date-time.agent.md"
run_case "$tmp/unquoted-date-time.agent.md" 1 '/last_updated'
run_case "$tmp/quoted-date-time.agent.md" 1 '/last_updated'


sed 's/^description:.*/description: null/' \
  "$fixtures/valid-agent.agent.md" > "$tmp/null-description.agent.md"
sed 's/^author:.*/author: []/' \
  "$fixtures/valid-agent.agent.md" > "$tmp/list-author.agent.md"
sed 's/^version:.*/version: {}/' \
  "$fixtures/valid-agent.agent.md" > "$tmp/object-version.agent.md"
run_case "$tmp/null-description.agent.md" 1 '/description'
run_case "$tmp/list-author.agent.md" 1 '/author'
run_case "$tmp/object-version.agent.md" 1 '/version'


run_relative_hook_case() (
  dir=$(mktemp -d "$tmp/relative.XXXXXX")
  mkdir -p "$dir/hooks" "$dir/schemas" "$dir/nested"
  cp -- "$hook" "$dir/hooks/pre-commit-agent-spec-validation.sh"
  cp -- "$repo_root/schemas/agent-config.schema.json" "$dir/schemas/agent-config.schema.json"
  ln -s "$repo_root/node_modules" "$dir/node_modules"
  cp -- "$fixtures/valid-agent.agent.md" "$dir/staged.agent.md"
  cd "$dir"
  git init -q
  git add -- staged.agent.md
  cd nested
  output=$(bash ../hooks/pre-commit-agent-spec-validation.sh 2>&1)
  if [[ "$output" != *"All agent specs are valid"* ]]; then
    printf 'FAIL relative hook invocation\n%s\n' "$output"
    return 1
  fi
  printf 'PASS relative hook invocation\n'
)

run_relative_hook_case


printf '\357\273\277' > "$tmp/bom-agent.agent.md"
cat "$fixtures/valid-agent.agent.md" >> "$tmp/bom-agent.agent.md"
run_case "$tmp/bom-agent.agent.md" 0 'All agent specs are valid'


{
  printf '\357\273\277--- \t\r\n' > "$tmp/opening-whitespace.agent.md"
  tail -n +2 "$fixtures/valid-agent.agent.md" | sed 's/$/\r/' >> "$tmp/opening-whitespace.agent.md"
}
run_case "$tmp/opening-whitespace.agent.md" 0 'All agent specs are valid'

# A filename beginning with "0:" must be read as a complete path, not as a
# stage selector for another file. The decoy worker.agent.md is valid;
# 0:worker.agent.md is not, so the hook must report the invalid one.
case_dir=$(mktemp -d "$tmp/zero-case.XXXXXX")
(
  cd "$case_dir"
  git init -q
  cp -- "$fixtures/valid-agent.agent.md" "worker.agent.md"
  cp -- "$fixtures/no-frontmatter.agent.md" "0:worker.agent.md"
  git add -- "worker.agent.md" "0:worker.agent.md"
)
status=0
output=$(cd "$case_dir" && bash "$hook" 2>&1) || status=$?
if [ "$status" -ne 1 ] || [[ "$output" != *"Missing frontmatter delimiter"* ]]; then
  printf 'FAIL 0: filename case: expected exit 1 and a missing-frontmatter error, got %s\n%s\n' \
    "$status" "$output"
  exit 1
fi
printf 'PASS 0: filename case\n'
