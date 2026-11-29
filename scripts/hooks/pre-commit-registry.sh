#!/bin/bash

# Pre-commit hook: Registry Freshness Validation
# Ensures agent/skills registries reflect current filesystem state before commit
# Prevents stale registry metadata from being committed

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
VALIDATION_SCRIPT="${SCRIPT_DIR}/scripts/validation/validate-registries.js"

# Color output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

log_info() {
	echo -e "${GREEN}[INFO]${NC} $1"
}

log_warn() {
	echo -e "${YELLOW}[WARN]${NC} $1"
}

log_error() {
	echo -e "${RED}[ERROR]${NC} $1"
}

# Check if registry files exist in staging area
# NUL-delimited paths avoid Git's core.quotePath quoting of non-ASCII names.
# Read every record (no early exit) so git is never killed by SIGPIPE under pipefail;
# a bash read loop avoids relying on grep -z, which differs between GNU and BSD.
registry_pattern='^(agents/registry\.json|skills/registry\.json|agents/[^/]+/registry\.json|skills/by-category/[^/]+\.json|skills/[^/]+/registry\.json)$'
registry_staged=0
while IFS= read -r -d '' staged_file; do
	if [[ "$staged_file" =~ $registry_pattern ]]; then
		registry_staged=1
	fi
done < <(git diff --cached --name-only --no-renames -z)

if [ "$registry_staged" -eq 1 ]; then
	log_info "Registry files detected in staged changes. Validating freshness..."

	# Validate only when the registry checker exists; never silently accept
	# an unvalidated registry change.
	if [ -f "$VALIDATION_SCRIPT" ]; then
		if node "$VALIDATION_SCRIPT" --check-freshness; then
			log_info "Registry validation passed ✓"
		else
			log_error "Registry freshness validation failed"
			log_warn "Regenerate stale registries from the current filesystem and stage the updated files."
			exit 1
		fi
	else
		log_error "Registry validation script not found: $VALIDATION_SCRIPT"
		log_error "Registry changes cannot be committed until freshness validation is available."
		exit 1
	fi
fi

exit 0
