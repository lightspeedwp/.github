#!/bin/bash

# Integration tests for scripts/hooks/pre-commit-agent-spec-validation.sh.

set -euo pipefail

TEST_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$TEST_DIR/../.." && pwd)"
TEST_ROOT=$(mktemp -d "${TMPDIR:-/tmp}/agent-profile-hook.XXXXXX")
trap 'rm -rf "$TEST_ROOT"' EXIT

TESTS_PASSED=0
TESTS_FAILED=0
TESTS_TOTAL=0

valid_profile=$(
	cat <<'EOF'
---
name: Example
description: Example agent.
file_type: agent
title: Example Agent
last_updated: '2026-11-28'
tools:
  - Read
status: experimental
---

# Example
EOF
)

run_hook_case() {
	local name="$1"
	local expected="$2"
	local content="${3-}"
	local profile_path="${4:-agents/example.agent.md}"
	local case_dir="$TEST_ROOT/${TESTS_TOTAL}"
	local status=0

	TESTS_TOTAL=$((TESTS_TOTAL + 1))
	mkdir -p "$case_dir/scripts/hooks" "$case_dir/hooks/agent-spec-validator" "$case_dir/agents" "$case_dir/.schemas"
	cp "$REPO_ROOT/scripts/hooks/pre-commit-agent-spec-validation.sh" "$case_dir/scripts/hooks/"
	cp "$REPO_ROOT/hooks/agent-spec-validator/index.js" "$case_dir/hooks/agent-spec-validator/"
	cp "$REPO_ROOT/.schemas/frontmatter.schema.json" "$case_dir/.schemas/"
	git -C "$case_dir" init -q

	if [ -n "$content" ]; then
		mkdir -p "$(dirname "$case_dir/$profile_path")"
		printf '%s\n' "$content" >"$case_dir/$profile_path"
		git -C "$case_dir" add "$profile_path"
	else
		printf '%s\n' '# No agent changes' >"$case_dir/README.md"
		git -C "$case_dir" add README.md
	fi

	(
		cd "$case_dir"
		NODE_PATH="$REPO_ROOT/node_modules" ./scripts/hooks/pre-commit-agent-spec-validation.sh
	) >"$case_dir/output.log" 2>&1 || status=$?

	if { [ "$expected" = 'pass' ] && [ "$status" -eq 0 ]; } ||
		{ [ "$expected" = 'fail' ] && [ "$status" -ne 0 ]; }; then
		TESTS_PASSED=$((TESTS_PASSED + 1))
		printf 'PASS: %s\n' "$name"
	else
		TESTS_FAILED=$((TESTS_FAILED + 1))
		printf 'FAIL: %s (expected %s, exit %s)\n' "$name" "$expected" "$status"
		cat "$case_dir/output.log"
	fi
}

printf '%s\n' 'Pre-commit agent profile hook tests'

TESTS_TOTAL=$((TESTS_TOTAL + 1))
if grep -Fq 'mapfile' "$REPO_ROOT/scripts/hooks/pre-commit-agent-spec-validation.sh"; then
	TESTS_FAILED=$((TESTS_FAILED + 1))
	printf 'FAIL: pre-commit hook must not depend on mapfile\n'
else
	TESTS_PASSED=$((TESTS_PASSED + 1))
	printf 'PASS: pre-commit hook does not depend on mapfile\n'
fi

run_hook_case 'valid profile with list tools and experimental status passes' 'pass' "$valid_profile"
run_hook_case 'missing title fails' 'fail' "${valid_profile/title: Example Agent/}"
run_hook_case 'wrong file_type fails' 'fail' "${valid_profile/file_type: agent/file_type: template}"
run_hook_case 'impossible calendar date fails' 'fail' "${valid_profile/2026-11-28/2026-99-99}"
run_hook_case 'malformed date fails' 'fail' "${valid_profile/2026-11-28/28-11-2026}"
run_hook_case 'comma-separated tools fail' 'fail' "${valid_profile/$'tools:\n  - Read'/tools: Read}"
run_hook_case 'missing frontmatter fails' 'fail' '# Example'
run_hook_case 'draft status passes' 'pass' "${valid_profile/status: experimental/status: draft}"
run_hook_case 'unknown status fails' 'fail' "${valid_profile/status: experimental/status: bogus}"
run_hook_case 'nested implementation definitions are out of hook scope' 'pass' '# Nested reference' 'agents/example/nested.agent.md'
run_hook_case 'empty staged agent profile set succeeds' 'pass' ''

printf '\nTotal: %s\nPassed: %s\nFailed: %s\n' "$TESTS_TOTAL" "$TESTS_PASSED" "$TESTS_FAILED"
[ "$TESTS_FAILED" -eq 0 ]
