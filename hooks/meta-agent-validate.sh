#!/bin/bash
# Meta Agent Pre-commit Validation Hook
# Validates frontmatter and schema compliance before commit

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

REPO_ROOT=$(git rev-parse --show-toplevel)
cd "$REPO_ROOT"

if [ ! -d agents/meta-agent ]; then
  echo -e "${YELLOW}⊘ Meta Agent not found in this repository${NC}"
  exit 0
fi

echo -e "${YELLOW}🔍 Running Meta Agent validation...${NC}"

# Keep the NUL delimiters and propagate failures from Git.
STAGED_FILES=$(mktemp)
trap 'rm -f -- "$STAGED_FILES"' EXIT
git diff --cached --name-only -z --diff-filter=ACMR -- '*.md' > "$STAGED_FILES"
if [ ! -s "$STAGED_FILES" ]; then
  echo -e "${GREEN}✓ No Markdown files to validate${NC}"
  exit 0
fi

ERRORS=0
while IFS= read -r -d '' FILE; do
  echo -n "  Checking: $FILE ... "

  if VALIDATION_OUTPUT=$(node --input-type=commonjs - "$FILE" 2>&1 <<'NODE'
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { validateFrontmatterContent } = require('./agents/meta-agent/skills/frontmatter-validation/frontmatter-validation');
const { detectRepoType } = require('./agents/meta-agent/skills/repo-type-detection/repo-type-detection');

const file = process.argv[2];
// Stream the indexed blob to a temporary file rather than capturing it with
// execFileSync, whose default 1 MiB maxBuffer would fail on larger documents.
// `:0:` keeps a filename beginning with "0:" a complete path instead of a
// stage selector, and the BOM strip preserves BOM-prefixed root profiles.
function readStagedBlob(name) {
  // A private directory and an exclusive create prevent a planted symlink at
  // a predictable /tmp path from redirecting the staged blob elsewhere.
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meta-agent-validate-'));
  const blobPath = path.join(tmpDir, 'staged-blob');
  try {
    const fd = fs.openSync(blobPath, 'wx');
    let shown;
    try {
      shown = spawnSync('git', ['show', '--end-of-options', `:0:${name}`], {
        stdio: ['ignore', fd, 'pipe'],
      });
    } finally {
      fs.closeSync(fd);
    }
    if (shown.error) throw shown.error;
    if (shown.status !== 0) {
      throw new Error(String(shown.stderr || 'git show failed').trim());
    }
    return fs.readFileSync(blobPath, 'utf8');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
const staged = readStagedBlob(file);
const content = staged.charCodeAt(0) === 0xfeff ? staged.slice(1) : staged;
const repoType = detectRepoType('.');
const schemaPath = `./schemas/${repoType}.frontmatter.schema.json`;
// Schema files are optional (generic repos have no bundled schema).
// Warn on a missing, unreadable or invalid schema, but still validate YAML.
let schema = {};
let schemaWarning;
try {
  const parsed = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  if (!Array.isArray(parsed?.required) ||
      parsed.required.some((field) => typeof field !== 'string' || !field)) {
    throw new Error('expected a required array of field names');
  }
  schema = parsed;
} catch (error) {
  schemaWarning = `Warning: Required-field validation skipped for ${repoType} (${schemaPath}): ${error.message}`;
}

const result = validateFrontmatterContent(content, schema);
console.log(result.valid ? 'VALID' : 'INVALID');
if (schemaWarning) console.error(schemaWarning);
for (const error of result.errors) console.error(error);
NODE
  ); then
    if [ "${VALIDATION_OUTPUT%%$'\n'*}" = "VALID" ]; then
      echo -e "${GREEN}✓${NC}"
      printf '%s\n' "$VALIDATION_OUTPUT" | sed '1d; s/^/    /' >&2
    else
      ERRORS=$((ERRORS + 1))
      echo -e "${RED}✗${NC}"
      printf '%s\n' "$VALIDATION_OUTPUT" | sed '1{/^INVALID$/d;}; s/^/    /'
    fi
  else
    ERRORS=$((ERRORS + 1))
    echo -e "${RED}✗ Validator could not run${NC}"
    printf '    %s\n' "$VALIDATION_OUTPUT"
  fi
done < "$STAGED_FILES"

# Report results
echo ""
if [ $ERRORS -eq 0 ]; then
  echo -e "${GREEN}✅ All frontmatter validations passed${NC}"
  exit 0
else
  echo -e "${RED}❌ $ERRORS file(s) failed validation${NC}"
  echo ""
  echo "Suggestions:"
  echo "  1. Fix the frontmatter errors listed above"
  echo "  2. Stage the corrected files: git add <file>"
  echo "  3. Try committing again"
  echo ""
  echo "To bypass this check (not recommended):"
  echo "  git commit --no-verify"
  echo ""
  exit 1
fi
