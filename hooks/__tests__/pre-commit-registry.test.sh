#!/bin/bash

# Exercise the real registry hook in isolated repositories.
set -euo pipefail
repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
hook_source="$repo_root/hooks/pre-commit-registry.sh"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT

run_case() (
  staged_registry=$1 expected_status=$2 diagnostic=$3
  dir=$(mktemp -d "$tmp/case.XXXXXX")
  mkdir -p "$dir/hooks" "$dir/agents"
  cp -- "$hook_source" "$dir/hooks/pre-commit-registry.sh"
  cd "$dir"
  git init -q

  if [ "$staged_registry" = "yes" ]; then
    printf '{}\n' > agents/registry.json
    git add -- agents/registry.json
  fi

  status=0
  output=$(bash hooks/pre-commit-registry.sh 2>&1) || status=$?
  if [ "$status" -ne "$expected_status" ] || [[ "$output" != *"$diagnostic"* ]]; then
    printf 'FAIL registry=%s: expected exit %s and %s, got exit %s\n%s\n' \
      "$staged_registry" "$expected_status" "$diagnostic" "$status" "$output"
    return 1
  fi
  printf 'PASS registry=%s\n' "$staged_registry"
)

run_case yes 1 'Registry validation script is missing'
run_case no 0 ''


run_large_staged_case() (
  dir=$(mktemp -d "$tmp/large.XXXXXX")
  mkdir -p "$dir/hooks" "$dir/agents" "$dir/bulk"
  cp -- "$hook_source" "$dir/hooks/pre-commit-registry.sh"
  cd "$dir"
  git init -q
  printf '{}\n' > agents/registry.json
  for ((i = 1; i <= 5000; i++)); do
    : > "bulk/file-$i"
  done
  git add .

  status=0
  output=$(bash hooks/pre-commit-registry.sh 2>&1) || status=$?
  if [ "$status" -ne 1 ] || [[ "$output" != *"Registry validation script is missing"* ]]; then
    printf 'FAIL large staged set: expected registry validation failure, got exit %s\n%s\n' \
      "$status" "$output"
    return 1
  fi
  printf 'PASS large staged set\n'
)

run_large_staged_case


run_path_case() (
  staged_path=$1 expected_status=$2 diagnostic=$3
  dir=$(mktemp -d "$tmp/path.XXXXXX")
  mkdir -p "$dir/hooks" "$(dirname "$dir/$staged_path")"
  cp -- "$hook_source" "$dir/hooks/pre-commit-registry.sh"
  cd "$dir"
  git init -q
  printf '{}\n' > "$staged_path"
  git add -- "$staged_path"
  status=0
  output=$(bash hooks/pre-commit-registry.sh 2>&1) || status=$?
  if [ "$status" -ne "$expected_status" ] || [[ "$output" != *"$diagnostic"* ]]; then
    printf 'FAIL path=%s: expected exit %s and %s, got exit %s\n%s\n' \
      "$staged_path" "$expected_status" "$diagnostic" "$status" "$output"
    return 1
  fi
  printf 'PASS path=%s\n' "$staged_path"
)

run_path_case skills/registry.json 1 'Registry validation script is missing'
run_path_case agents/example/registry.json 1 'Registry validation script is missing'
run_path_case agents/registry.json.bak 0 ''
run_path_case skills/registry.json.bak 0 ''
run_path_case agents/example/registry.json.bak 0 ''
run_path_case docs/agents/registry.json 0 ''
