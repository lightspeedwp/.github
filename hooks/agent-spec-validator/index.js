#!/usr/bin/env node

/**
 * Validate a canonical root agent profile.
 *
 * @module hooks/agent-spec-validator
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const Ajv = require('ajv');
const addFormats = require('ajv-formats');
const frontmatterSchema = require('../../.schemas/frontmatter.schema.json');

/**
 * Split YAML frontmatter, accepting a UTF-8 BOM, trailing blanks after the
 * delimiters and LF or CRLF endings. Kept local so the hook stays portable.
 * @param {string} content
 * @returns {{frontmatter: string} | null}
 */
function splitFrontmatter(content) {
  const normalised = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(normalised);
  return match ? { frontmatter: match[1] } : null;
}

const REQUIRED_FIELDS = ['name', 'description', 'file_type', 'title', 'last_updated'];
const MANUALLY_VALIDATED_FIELDS = new Set([...REQUIRED_FIELDS, 'tools', 'metadata']);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// Compile only the canonical root-profile branch. The other oneOf branches are
// unrelated file types, and their failures would add noise to every invalid
// profile. Keeping the branch tied to the schema prevents optional-field drift.
const canonicalProfileSchema = frontmatterSchema.oneOf.find(
  (branch) => branch.properties?.file_type?.const === 'agent'
);
const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
const validateProfile = ajv.compile({
  ...canonicalProfileSchema,
  definitions: frontmatterSchema.definitions,
});

function resolveProfile(target) {
  if (!fs.existsSync(target)) return null;
  if (fs.statSync(target).isFile()) return target.endsWith('.agent.md') ? target : null;

  const siblingProfile = path.join(path.dirname(target), `${path.basename(target)}.agent.md`);
  if (fs.existsSync(siblingProfile)) return siblingProfile;

  const localProfile = path.join(target, `${path.basename(target)}.agent.md`);
  if (fs.existsSync(localProfile)) return localProfile;

  const profiles = fs
    .readdirSync(target, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.agent.md'))
    .map((entry) => path.join(target, entry.name));
  return profiles.length === 1 ? profiles[0] : null;
}

function isCalendarDate(value) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function schemaPath(instancePath) {
  if (!instancePath) return 'frontmatter';
  return instancePath
    .slice(1)
    .split('/')
    .map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'))
    .join('.');
}

/**
 * Validate a root agents/<name>.agent.md profile or its containing directory.
 * @param {string} target Profile path or agents/<name>/ directory.
 * @returns {{valid: boolean, errors: string[], warnings: string[]}}
 */
function validate(target) {
  const errors = [];
  const warnings = [];
  const profilePath = resolveProfile(target);

  if (!profilePath || !fs.existsSync(profilePath)) {
    return { valid: false, errors: ['Canonical <name>.agent.md profile not found'], warnings };
  }

  const content = fs.readFileSync(profilePath, 'utf8');
  const split = splitFrontmatter(content);
  if (!split) {
    return { valid: false, errors: ['No YAML frontmatter found'], warnings };
  }

  let frontmatter;
  try {
    // JSON_SCHEMA keeps unquoted YYYY-MM-DD scalars as strings, matching validate-skills.js.
    frontmatter = yaml.load(split.frontmatter, { schema: yaml.JSON_SCHEMA });
  } catch (error) {
    return { valid: false, errors: [`YAML parse error: ${error.message}`], warnings };
  }

  for (const field of REQUIRED_FIELDS) {
    const value = frontmatter?.[field];
    if (typeof value !== 'string' || !value.trim()) {
      errors.push(`Missing required field: ${field}`);
    }
  }

  if (frontmatter?.file_type !== undefined && frontmatter.file_type !== 'agent') {
    errors.push('file_type must be agent');
  }

  if (frontmatter?.last_updated !== undefined && !isCalendarDate(frontmatter.last_updated)) {
    errors.push('last_updated must be a valid ISO date, YYYY-MM-DD');
  }

  if (frontmatter?.tools !== undefined) {
    if (!Array.isArray(frontmatter.tools)) {
      errors.push('tools must be a YAML list of strings');
    } else if (frontmatter.tools.some((tool) => typeof tool !== 'string' || !tool.trim())) {
      errors.push('tools must contain non-empty strings');
    }
  }

  if (frontmatter?.metadata !== undefined) {
    const metadata = frontmatter.metadata;
    if (metadata === null || typeof metadata !== 'object' || Array.isArray(metadata)) {
      errors.push('metadata must be an object with string-valued entries');
    } else if (Object.values(metadata).some((value) => typeof value !== 'string')) {
      errors.push('metadata values must be strings');
    }
  }

  if (!validateProfile(frontmatter)) {
    const seen = new Set();
    for (const error of validateProfile.errors || []) {
      // Required fields, dates, tools and metadata retain the focused diagnostics
      // above. Every governed optional field is enforced by the canonical schema.
      const rootField = error.instancePath.split('/')[1];
      if (MANUALLY_VALIDATED_FIELDS.has(rootField)) continue;
      const key = `${error.instancePath}:${error.keyword}:${JSON.stringify(error.params)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      errors.push(`${schemaPath(error.instancePath)} ${error.message}`);
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

module.exports = {
  name: 'agent-spec-validator',
  description: 'Validates canonical agent profile frontmatter',
  validate,
};

if (require.main === module) {
  const target = process.argv[2] || process.cwd();
  const result = validate(target);
  for (const warning of result.warnings) console.warn(`⚠️  ${warning}`);
  if (result.valid) {
    console.log(`✅ agent-spec-validator: ${target} is valid`);
    process.exit(0);
  }
  console.error(`❌ agent-spec-validator: ${target}`);
  for (const error of result.errors) console.error(`- ${error}`);
  process.exit(1);
}
