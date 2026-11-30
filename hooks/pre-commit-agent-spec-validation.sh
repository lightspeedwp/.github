#!/bin/bash

# Prevent commits with invalid staged agent specifications.
set -e

hook_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
repo_root=$(git rev-parse --show-toplevel)
cd "$repo_root"

staged_files=$(mktemp)
trap 'rm -f -- "$staged_files"' EXIT
git diff --cached --name-only -z --diff-filter=ACMR -- '*.agent.md' > "$staged_files"
if [ ! -s "$staged_files" ]; then
  echo "No agent specs to validate"
  exit 0
fi

# Resolve dependencies and the schema relative to the installed hook.
node --input-type=commonjs - "$hook_dir" "$staged_files" <<'NODE'
const { execFileSync } = require('child_process');
const fs = require('fs');
const { createRequire } = require('module');
const path = require('path');

const [hookDir, stagedFiles] = process.argv.slice(2);
const requireFromHook = createRequire(path.join(hookDir, 'package.json'));
const yaml = requireFromHook('js-yaml');
const Ajv = requireFromHook('ajv');
const addFormats = requireFromHook('ajv-formats');
const { definitions } = requireFromHook('../schemas/agent-config.schema.json');

const ajv = new Ajv();
addFormats(ajv);
const nonEmpty = { type: 'string', pattern: '\\S' };
const validate = ajv.compile({
  type: 'object',
  required: ['name', 'description', 'file_type', 'category', 'status', 'version',
    'created_date', 'last_updated', 'author', 'language'],
  properties: {
    name: nonEmpty,
    file_type: { const: 'agent' },
    category: nonEmpty,
    status: { enum: ['active', 'draft', 'deprecated'] },
    description: { type: 'string' },
    author: { type: 'string' },
    version: { type: 'string' },
    created_date: definitions.optionalFrontmatterFields.properties.created_date,
    last_updated: {
      anyOf: [
        definitions.requiredFrontmatterFields.properties.last_updated,
        { type: 'string', format: 'date-time' }, // Preserve legacy timestamp compatibility.
      ],
    },
  },
});

const files = fs.readFileSync(stagedFiles, 'utf8').split('\0').filter(Boolean);
for (const file of files) {
  console.log(`Checking: ${file}`);
  try {
    const content = execFileSync('git', ['show', '--end-of-options', `:${file}`], { encoding: 'utf8' });
    const normalised = content.replace(/^\uFEFF/, '');
    const match = normalised.match(/^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?$/m);
    if (!match || match.index !== 0) throw new Error('Missing frontmatter delimiter');

    // Core YAML keeps both quoted and unquoted dates as strings for Ajv.
    if (!validate(yaml.load(match[1], { schema: yaml.CORE_SCHEMA }))) {
      throw new Error(ajv.errorsText(validate.errors));
    }
  } catch (error) {
    console.error(`${file}: ${error.message}`);
    process.exitCode = 1;
  }
}

if (!process.exitCode) console.log('All agent specs are valid');
NODE
