#!/usr/bin/env node
/**
 * Validates agent specs against the agent frontmatter schema and organisational rules.
 *
 * Usage:
 *   node scripts/validate-agents.js                    # Validate all agents
 *   node scripts/validate-agents.js labeling           # Validate specific agent
 *   node scripts/validate-agents.js --json             # Output JSON format
 *
 * @module scripts/validation/validate-agents
 * @see agents/agent.md
 */

import fs from 'fs';
import path from 'path';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { load, JSON_SCHEMA } from 'js-yaml';
import { fileURLToPath } from 'url';
import { globSync } from 'glob';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, '../..');
const CANONICAL_AGENT_DIR = path.join(REPO_ROOT, 'agents');
const AGENT_DIRS = [CANONICAL_AGENT_DIR, path.join(REPO_ROOT, '.github', 'agents')].filter((dir) =>
  fs.existsSync(dir)
);
const SCHEMAS_DIR = path.join(REPO_ROOT, '.schemas');

// Configuration
const args = process.argv.slice(2);
const targetAgent = args.find((a) => !a.startsWith('--'));
const outputJson = args.includes('--json');
const verbose = args.includes('--verbose');

// Initialize Ajv validator
const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);

// Results tracking
const results = {
  total: 0,
  valid: 0,
  invalid: 0,
  skipped: 0,
  warnings: 0,
  errors: [],
  agents: {},
};
const canonicalAgentResults = new Map();

/**
 * Load JSON schema
 */
function loadSchema(schemaPath) {
  try {
    const content = fs.readFileSync(schemaPath, 'utf-8');
    return JSON.parse(content);
  } catch (err) {
    console.error(`Failed to load schema: ${schemaPath}`);
    console.error(err.message);
    process.exit(1);
  }
}

/**
 * Extract frontmatter from agent file
 */
function extractFrontmatter(content) {
  // Same tolerance as the canonical hook: UTF-8 BOM, trailing blanks, LF or CRLF.
  const normalised = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  const match = normalised.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---/);
  if (!match) {
    return null;
  }
  try {
    // JSON_SCHEMA keeps unquoted YYYY-MM-DD scalars as strings, like the hook.
    return { data: load(match[1], { schema: JSON_SCHEMA }), parseError: null };
  } catch (err) {
    return { data: null, parseError: `Failed to parse YAML: ${err.message}` };
  }
}

/**
 * Store a per-file result without losing canonical references to same-stem overrides.
 */
function recordAgentResult(filePath, agentName, agentResult) {
  results.agents[agentName] = agentResult;
  if (path.dirname(filePath) === CANONICAL_AGENT_DIR) {
    canonicalAgentResults.set(filePath, agentResult);
  }
}

/**
 * Validate agent file
 */
function validateAgent(filePath) {
  const fileName = path.basename(filePath);
  const agentName = fileName.replace(/\.agent\.md$/, '').replace(/\.md$/, '');

  results.total++;

  // Read file
  let content;
  try {
    content = fs.readFileSync(filePath, 'utf-8');
  } catch (err) {
    results.invalid++;
    results.errors.push(`[${agentName}] Cannot read file: ${err.message}`);
    recordAgentResult(filePath, agentName, { valid: false, errors: [err.message] });
    return;
  }

  // Extract frontmatter
  const extracted = extractFrontmatter(content);
  if (
    !extracted ||
    (!extracted.parseError &&
      (extracted.data === null || typeof extracted.data !== 'object' || Array.isArray(extracted.data)))
  ) {
    results.invalid++;
    results.errors.push(`[${agentName}] No frontmatter found`);
    recordAgentResult(filePath, agentName, {
      valid: false,
      errors: ['No frontmatter found'],
    });
    return;
  }

  if (extracted.parseError) {
    results.invalid++;
    results.errors.push(`[${agentName}] ${extracted.parseError}`);
    recordAgentResult(filePath, agentName, { valid: false, errors: [extracted.parseError] });
    return;
  }

  const frontmatter = extracted.data;

  if (frontmatter.file_type && frontmatter.file_type !== 'agent') {
    results.invalid++;
    results.errors.push(`[${agentName}] file_type must be agent`);
    recordAgentResult(filePath, agentName, {
      valid: false,
      frontmatter,
      errors: ['file_type must be agent'],
      warnings: [],
    });
    return;
  }

  // Validate against schema
  const schema = loadSchema(path.join(SCHEMAS_DIR, 'frontmatter.schema.json'));
  const validate = ajv.compile(schema);
  const valid = validate(frontmatter);

  const agentResult = {
    valid,
    frontmatter,
    errors: [],
    warnings: [],
  };

  if (!valid) {
    results.invalid++;
    agentResult.errors = validate.errors.map((e) => `${e.dataPath || 'root'}: ${e.message}`);
    results.errors.push(
      `[${agentName}] Schema validation failed: ${agentResult.errors.join('; ')}`
    );
  } else {
    results.valid++;
  }

  // Additional validations
  validateTools(agentName, frontmatter, agentResult);
  validateHandoffs(agentName, frontmatter, agentResult);

  if (agentResult.warnings.length > 0) {
    results.warnings += agentResult.warnings.length;
  }

  recordAgentResult(filePath, agentName, agentResult);
}

/**
 * Validate tools
 */
function validateTools(agentName, frontmatter, result) {
  if (!frontmatter.tools) {
    result.warnings.push('No tools specified (will default to all available)');
    return;
  }

  const validTools = [
    'shell',
    'bash',
    'powershell',
    'read',
    'edit',
    'write',
    'search',
    'grep',
    'glob',
    'custom-agent',
    'task',
    'web',
    'websearch',
    'webfetch',
    'todo',
    'todowrite',
  ];

  if (typeof frontmatter.tools === 'string') {
    if (frontmatter.tools !== '*') {
      result.warnings.push(`Invalid tool string: ${frontmatter.tools}`);
    }
  } else if (Array.isArray(frontmatter.tools)) {
    for (const tool of frontmatter.tools) {
      if (!validTools.includes(tool) && !tool.includes('/') && tool !== '*') {
        result.warnings.push(`Unknown tool: ${tool}`);
      }
    }
  }
}

/**
 * Validate handoffs
 */
function validateHandoffs(agentName, frontmatter, result) {
  if (!frontmatter.handoffs || !Array.isArray(frontmatter.handoffs)) {
    return;
  }

  for (const handoff of frontmatter.handoffs) {
    if (!handoff.agent) {
      result.errors.push('Handoff missing agent name');
      continue;
    }

    // Check for circular dependencies
    if (handoff.agent === agentName) {
      result.errors.push(`Circular handoff: ${agentName} hands off to itself`);
    }

    // Verify target agent exists
    const agentFile = findAgentFileByName(handoff.agent);
    if (!agentFile) {
      result.warnings.push(`Handoff target not found: ${handoff.agent}`);
    }
  }
}

/**
 * Find an agent file by base agent name across active agent directories.
 */
function findAgentFileByName(agentName) {
  for (const dir of AGENT_DIRS) {
    const agentFile = path.join(dir, `${agentName}.agent.md`);
    if (fs.existsSync(agentFile)) {
      return agentFile;
    }
  }
  return null;
}

/**
 * Find all agent files
 */
function findAgentFiles() {
  if (targetAgent) {
    const agentFile = findAgentFileByName(targetAgent);
    if (!agentFile) {
      console.error(`Agent not found: ${targetAgent}`);
      process.exit(1);
    }
    return [agentFile];
  }

  return AGENT_DIRS.flatMap((dir) => globSync(path.join(dir, '*.agent.md')));
}

/**
 * Enforce unique YAML display names across the canonical root profile set.
 * Filename-derived IDs remain separate: a profile's `name` need not equal its
 * filename, and same-named definitions in implementation or `.github/agents`
 * trees do not create a canonical duplicate.
 */
function validateCanonicalProfileNames() {
  const profilesByName = new Map();
  const canonicalFiles = globSync(path.join(CANONICAL_AGENT_DIR, '*.agent.md'));

  for (const filePath of canonicalFiles) {
    let extracted;
    try {
      extracted = extractFrontmatter(fs.readFileSync(filePath, 'utf-8'));
    } catch {
      // The per-file validation has already reported the read failure.
      continue;
    }
    if (!extracted || extracted.parseError) continue;
    const frontmatter = extracted.data;
    if (!frontmatter || typeof frontmatter.name !== 'string') continue;
    if (frontmatter.name.trim() === '') continue;

    const agentName = path.basename(filePath).replace(/\.agent\.md$/, '');
    const profiles = profilesByName.get(frontmatter.name) || [];
    profiles.push({ agentName, filePath });
    profilesByName.set(frontmatter.name, profiles);
  }

  for (const [name, profiles] of profilesByName) {
    if (profiles.length < 2) continue;

    for (const profile of profiles) {
      const otherIds = profiles
        .filter((candidate) => candidate.filePath !== profile.filePath)
        .map((candidate) => candidate.agentName)
        .sort();
      const message =
        `Duplicate canonical YAML name ${JSON.stringify(name)} is also used by ${otherIds.join(', ')}. ` +
        'Fix: give every root agents/*.agent.md profile a unique YAML name.';
      const result = canonicalAgentResults.get(profile.filePath);
      if (!result) continue;

      const wasValid = result.valid;
      result.valid = false;
      result.errors.push(message);
      if (wasValid) {
        results.valid--;
        results.invalid++;
      }
      results.errors.push(`[${profile.agentName}] ${message}`);
    }
  }
}

/**
 * Generate report
 */
function generateReport() {
  if (outputJson) {
    console.log(JSON.stringify(results, null, 2));
    if (results.invalid > 0) {
      process.exit(1);
    }
    return;
  }

  console.log('\n╔════════════════════════════════════════════════════════════╗');
  console.log('║         Agent Frontmatter Validation Report               ║');
  console.log('╚════════════════════════════════════════════════════════════╝\n');

  console.log(`Total agents:    ${results.total}`);
  console.log(`Valid:           ${results.valid} ✓`);
  console.log(`Invalid:         ${results.invalid} ✗`);
  console.log(`Skipped:         ${results.skipped}`);
  console.log(`Warnings:        ${results.warnings} ⚠`);

  if (results.errors.length > 0) {
    console.log('\n📋 ERRORS:\n');
    results.errors.forEach((err) => console.log(`  • ${err}`));
  }

  if (!outputJson) {
    console.log('\n📊 AGENT DETAILS:\n');
    for (const [agentName, agentResult] of Object.entries(results.agents)) {
      const status = agentResult.valid ? '✓ VALID' : '✗ INVALID';
      console.log(`  ${agentName}: ${status}`);

      if (verbose && agentResult.errors.length > 0) {
        agentResult.errors.forEach((err) => console.log(`    • ${err}`));
      }

      if (verbose && agentResult.warnings.length > 0) {
        agentResult.warnings.forEach((warn) => console.log(`    ⚠ ${warn}`));
      }
    }
  }

  console.log('\n');

  // Exit with appropriate code
  if (results.invalid > 0) {
    process.exit(1);
  }
}

/**
 * Main execution
 */
function main() {
  if (verbose) {
    console.log(`Validating agents in: ${AGENT_DIRS.join(', ')}\n`);
  }

  const agentFiles = findAgentFiles();

  if (agentFiles.length === 0) {
    console.error('No agent files found');
    process.exit(1);
  }

  for (const file of agentFiles) {
    validateAgent(file);
  }

  validateCanonicalProfileNames();
  generateReport();
}

main();
