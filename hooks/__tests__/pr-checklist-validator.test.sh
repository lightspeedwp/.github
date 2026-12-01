#!/bin/bash
# Regression: the PR checklist hook stays shellcheck-clean and still runs.
set -euo pipefail
repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
hook="$repo_root/hooks/pr-checklist-validator.sh"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT

# 1. Unused declarations must not come back (SC2034).
if command -v shellcheck >/dev/null 2>&1; then
	status=0
	output=$(shellcheck "$hook" 2>&1) || status=$?
	if [ "$status" -ne 0 ]; then
		printf 'FAIL shellcheck reported warnings:\n%s\n' "$output"
		exit 1
	fi
	printf 'PASS shellcheck clean\n'
else
	printf 'SKIP shellcheck not installed (devcheck fast still gates it)\n'
fi

# 2. Removing the declarations must not break the hook's happy path.
dir=$(mktemp -d "$tmp/repo.XXXXXX")
cd "$dir"
git -c init.defaultBranch=fix/hooks-example-change init -q
printf 'change\n' >file.txt
git add file.txt
status=0
output=$(bash "$hook" 2>&1) || status=$?
if [ "$status" -ne 0 ] || [[ "$output" != *"PRE-COMMIT CHECKS COMPLETE"* ]]; then
	printf 'FAIL hook happy path: exit %s\n%s\n' "$status" "$output"
	exit 1
fi
printf 'PASS hook happy path\n'
