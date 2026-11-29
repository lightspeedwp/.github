#!/bin/bash

# Meta Agent pre-commit validation for staged Markdown frontmatter.

set -euo pipefail

REPO_ROOT=$(git rev-parse --show-toplevel)
AGENT_PATH="agents/meta-agent"
cd "$REPO_ROOT"

if [ ! -d "$AGENT_PATH" ]; then
	printf '%s\n' 'Meta Agent not found in this repository.'
	exit 0
fi

printf '%s\n' 'Running Meta Agent validation...'

STAGED_FILES=()
while IFS= read -r FILE; do
	STAGED_FILES+=("$FILE")
done < <(
	git diff --cached --name-only --diff-filter=ACM |
		grep '\.md$' || true
)

if [ "${#STAGED_FILES[@]}" -eq 0 ]; then
	printf '%s\n' 'No staged Markdown files to validate.'
	exit 0
fi

if ! command -v node >/dev/null 2>&1; then
	printf '%s\n' 'Node.js is required for Meta Agent validation.'
	exit 1
fi

ERRORS=0
for FILE in "${STAGED_FILES[@]}"; do
	if [ ! -f "$FILE" ]; then
		continue
	fi

	printf '  Checking: %s ... ' "$FILE"

	# Root agent profiles follow the canonical profile contract, which has no
	# repository-type fields such as `language`; use the canonical validator.
	if [[ "$FILE" =~ ^agents/[^/]+\.agent\.md$ ]]; then
		if CANONICAL_OUTPUT=$(node "$REPO_ROOT/hooks/agent-spec-validator/index.js" "$REPO_ROOT/$FILE" 2>&1); then
			printf '%s\n' 'passed'
		else
			printf '%s\n' 'failed'
			ERRORS=$((ERRORS + 1))
			printf '%s\n' "$CANONICAL_OUTPUT" | sed 's/^/    /'
		fi
		continue
	fi

	VALIDATION_OUTPUT=$(
		AGENT_PATH="$AGENT_PATH" AGENT_FILE="$FILE" node --input-type=commonjs - 2>&1 <<'NODE' || printf '%s\n' 'ERROR'
const fs = require('fs');
const { validateFrontmatter } = require(`./${process.env.AGENT_PATH}/skills/frontmatter-validation/frontmatter-validation.js`);
const { detectRepoType } = require(`./${process.env.AGENT_PATH}/skills/repo-type-detection/repo-type-detection.js`);

const repoType = detectRepoType('.');
let schema = {};
const schemaPath = `./schemas/${repoType}.frontmatter.schema.json`;
if (fs.existsSync(schemaPath)) {
  schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
}

const result = validateFrontmatter(process.env.AGENT_FILE, schema);
if (result.valid) {
  console.log('VALID');
} else {
  console.log('INVALID');
  console.error(`ERRORS: ${result.errors.join('|')}`);
}
NODE
	)

	if [[ "$VALIDATION_OUTPUT" == *INVALID* ]]; then
		printf '%s\n' 'failed'
		ERRORS=$((ERRORS + 1))
		ERROR_MSG=$(printf '%s\n' "$VALIDATION_OUTPUT" | grep '^ERRORS:' | cut -d: -f2- || true)
		if [ -n "$ERROR_MSG" ]; then
			printf '%s\n' "$ERROR_MSG" | tr '|' '\n' | sed 's/^/    /'
		fi
	elif [[ "$VALIDATION_OUTPUT" == *VALID* ]]; then
		printf '%s\n' 'passed'
	else
		printf '%s\n' 'failed'
		ERRORS=$((ERRORS + 1))
		printf '    %s\n' "$VALIDATION_OUTPUT"
	fi
done

if [ "$ERRORS" -eq 0 ]; then
	printf '%s\n' 'All frontmatter validations passed.'
	exit 0
fi

printf '%s\n' "$ERRORS file(s) failed validation. Fix and stage the corrected files."
exit 1
