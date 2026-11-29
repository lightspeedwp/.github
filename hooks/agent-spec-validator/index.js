#!/usr/bin/env node

/**
 * Validate a canonical root agent profile.
 *
 * @module hooks/agent-spec-validator
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const REQUIRED_FIELDS = ['name', 'description', 'file_type', 'title', 'last_updated'];
const VALID_STATUSES = new Set(['active', 'draft', 'deprecated', 'experimental']);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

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
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) {
    return { valid: false, errors: ['No YAML frontmatter found'], warnings };
  }

  let frontmatter;
  try {
    frontmatter = yaml.load(match[1]);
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

  if (frontmatter?.status !== undefined && !VALID_STATUSES.has(frontmatter.status)) {
    errors.push('status must be active, draft, deprecated or experimental');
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
