#!/bin/bash

# Pre-commit hook for canonical agent profile validation.

set -euo pipefail

REPO_ROOT=$(git rev-parse --show-toplevel)
VALIDATOR="$REPO_ROOT/hooks/agent-spec-validator/index.js"

agent_specs=()
while IFS= read -r file; do
	agent_specs+=("$file")
done < <(
	git -C "$REPO_ROOT" diff --cached --name-only --diff-filter=ACM |
		grep -E '^agents/[^/]+\.agent\.md$' || true
)

if [ "${#agent_specs[@]}" -eq 0 ]; then
	printf '%s\n' 'No staged agent profiles to validate.'
	exit 0
fi

printf '%s\n' 'Validating staged agent profiles...'
for file in "${agent_specs[@]}"; do
	node "$VALIDATOR" "$REPO_ROOT/$file"
done
