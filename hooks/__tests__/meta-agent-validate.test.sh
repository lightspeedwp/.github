#!/bin/bash
# Exercise the meta-agent frontmatter validation hook in isolated repositories.
set -euo pipefail
repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
hook_source="$repo_root/hooks/meta-agent-validate.sh"
skills_source="$repo_root/agents/meta-agent/skills"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT

valid='---
title: Demo
---

Body
'

new_repo() {
	local dir
	dir=$(mktemp -d "$tmp/case.XXXXXX")
	mkdir -p "$dir/agents/meta-agent/skills" "$dir/hooks"
	cp -- "$hook_source" "$dir/hooks/meta-agent-validate.sh"
	cp -R -- "$skills_source/frontmatter-validation" "$dir/agents/meta-agent/skills/frontmatter-validation"
	cp -R -- "$skills_source/repo-type-detection" "$dir/agents/meta-agent/skills/repo-type-detection"
	ln -s "$repo_root/node_modules" "$dir/node_modules"
	(cd "$dir" && git init -q)
	printf '%s' "$dir"
}

assert_hook() {
	local dir=$1 expected_status=$2 diagnostic=$3 name=$4
	local status=0 output
	output=$(cd "$dir" && bash hooks/meta-agent-validate.sh 2>&1) || status=$?
	if [ "$status" -ne "$expected_status" ] || [[ "$output" != *"$diagnostic"* ]]; then
		printf 'FAIL %s: expected exit %s and %s, got exit %s\n%s\n' \
			"$name" "$expected_status" "$diagnostic" "$status" "$output"
		return 1
	fi
	printf 'PASS %s\n' "$name"
}

# A filename beginning with "0:" must be read as a complete path, not as a
# stage selector for another file. The decoy notes.md is valid; 0:notes.md is
# not, so the hook must report the invalid one.
dir=$(new_repo)
printf '%s' "$valid" >"$dir/notes.md"
printf '%s' 'no frontmatter here' >"$dir/0:notes.md"
(cd "$dir" && git add -- notes.md '0:notes.md')
assert_hook "$dir" 1 'No frontmatter found' '0: filename is a complete path'

# A staged document larger than 1 MiB must not hit execFileSync's maxBuffer.
dir=$(new_repo)
{
	printf '%s' "$valid"
	head -c 1200000 /dev/zero | tr '\0' 'x'
} >"$dir/large.md"
(cd "$dir" && git add -- large.md)
assert_hook "$dir" 0 'All frontmatter validations passed' 'large staged blob'

# A BOM-prefixed root profile must still validate.
dir=$(new_repo)
printf '\357\273\277%s' "$valid" >"$dir/bom.md"
(cd "$dir" && git add -- bom.md)
assert_hook "$dir" 0 'All frontmatter validations passed' 'BOM-prefixed profile'
