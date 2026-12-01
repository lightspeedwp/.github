#!/usr/bin/env node

/**
 * Agent Specification Generator CLI
 *
 * Interactive tool to scaffold new agent specifications.
 * Usage: npm run create:agent
 * Usage: npm run create:agent -- --category governance
 * Usage: npm run create:agent -- --batch agents.json
 *
 * @module scripts/create-agent-spec
 */

import fs from 'fs';
import path from 'path';
import url from 'url';
import { resolveImplementationDir } from '../.github/scripts/implementation-path.js';

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));

// Configuration
const REPO_ROOT = path.join(__dirname, '..');
const AGENTS_DIR = path.join(REPO_ROOT, 'agents');
const TEMPLATE_PATH = path.join(__dirname, 'templates/agent.template.md');
const VALID_CATEGORIES = [
  'governance',
  'automation',
  'planning',
  'tooling',
  'integration',
  'mode',
  'analysis',
  'infrastructure',
  'data',
  'communication',
];
const VALID_STATUSES = ['active', 'draft', 'deprecated'];
const DEFAULT_VERSION = 'v1.0.0';

/**
 * Resolve and validate one implementation destination for every generator path.
 * @param {unknown} value User-supplied implementation value.
 * @returns {{valid: boolean, error?: string, implementationDir?: string, implementationPath?: string, implementationLink?: string}}
 */
/**
 * Resolve symlinks in the deepest existing ancestor of a path, then re-append
 * any not-yet-created segments. A destination may not exist yet, so the whole
 * path cannot be passed to realpath directly.
 * @param {string} target Absolute path.
 * @returns {string} Absolute path with existing symlinks resolved.
 */
function resolveExistingAncestor(target) {
  let existing = target;
  const missing = [];
  while (!fs.existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) break;
    missing.unshift(path.basename(existing));
    existing = parent;
  }
  return missing.reduce((acc, segment) => path.join(acc, segment), fs.realpathSync(existing));
}

function validateImplementationPath(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    return { valid: false, error: 'Implementation path cannot be empty' };
  }
  const normalised = value.trim().replace(/\\/g, '/');
  if (path.posix.isAbsolute(normalised) || path.win32.isAbsolute(value.trim())) {
    return { valid: false, error: 'Implementation path must be relative' };
  }
  if (normalised.split('/').includes('..')) {
    return { valid: false, error: 'Implementation path cannot contain parent traversal' };
  }
  // Every segment is written into YAML frontmatter and Markdown link
  // destinations. Restrict all segments (not just the leaf) to the skill-name
  // charset, so quotes, parentheses, backslashes and whitespace cannot corrupt
  // generated files or truncate link destinations.
  const segments = normalised.split('/').filter((segment) => segment !== '' && segment !== '.');
  if (segments.some((segment) => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(segment))) {
    return { valid: false, error: 'Implementation path contains an invalid segment' };
  }

  const implementationPath = resolveImplementationDir(normalised, REPO_ROOT);
  const relative = path.relative(AGENTS_DIR, implementationPath);
  if (
    relative === '' ||
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    return { valid: false, error: 'Implementation path outside agents directory' };
  }

  // A symlinked ancestor can redirect a write outside agents/ even though the
  // lexical path above looks contained. Resolve the deepest existing ancestor
  // and confirm it is still inside the real agents directory.
  const realAgentsDir = fs.realpathSync(AGENTS_DIR);
  const realAncestor = resolveExistingAncestor(implementationPath);
  const realRelative = path.relative(realAgentsDir, realAncestor);
  if (
    realRelative === '..' ||
    realRelative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(realRelative)
  ) {
    return { valid: false, error: 'Implementation path outside agents directory' };
  }

  const relativePosix = relative.split(path.sep).join('/');
  const rootRelativePosix = path.relative(REPO_ROOT, implementationPath).split(path.sep).join('/');
  const skillName = path.basename(implementationPath);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skillName) || skillName.length > 64) {
    return { valid: false, error: 'Implementation directory must be a valid skill name' };
  }

  return {
    valid: true,
    implementationDir: `${rootRelativePosix}/`,
    implementationPath,
    implementationLink: `./${relativePosix}`,
  };
}

/**
 * Parse command-line arguments
 */
function parseArgs() {
  const args = process.argv.slice(2);
  const result = {
    category: null,
    batchFile: null,
    help: false,
    verbose: false,
  };

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--category' && args[i + 1]) {
      result.category = args[++i];
    } else if (args[i] === '--batch' && args[i + 1]) {
      result.batchFile = args[++i];
    } else if (args[i] === '--help' || args[i] === '-h') {
      result.help = true;
    } else if (args[i] === '--verbose' || args[i] === '-v') {
      result.verbose = true;
    }
  }

  return result;
}

/**
 * Print help message
 */
function printHelp() {
  console.log(`
Agent Specification Generator CLI

Usage:
  npm run create:agent [options]

Options:
  --category <name>    Pre-fill category (governance, automation, planning, tooling, integration, mode, analysis, infrastructure, data, communication)
  --batch <file>       Generate multiple agents from JSON file
  --verbose            Show detailed output
  --help               Show this help message

Examples:
  npm run create:agent
  npm run create:agent -- --category governance
  npm run create:agent -- --batch agents.json

Batch File Format (agents.json):
[
  {
    "name": "Agent Name",
    "description": "Agent description",
    "category": "governance",
    "author": "Your Name",
    "implementation": "agents/agent-name/",
    "purpose": "What this agent does"
  }
]
`);
}

/**
 * Validate agent name (kebab-case)
 */
function validateAgentName(name) {
  if (!name || name.trim().length === 0) {
    return { valid: false, error: 'Agent name cannot be empty' };
  }

  const trimmed = name.trim();

  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(trimmed)) {
    return {
      valid: false,
      error: 'Agent name must be lowercase kebab-case (e.g., "my-agent")',
    };
  }

  if (trimmed.length < 3) {
    return { valid: false, error: 'Agent name must be at least 3 characters' };
  }

  if (trimmed.length > 50) {
    return {
      valid: false,
      error: 'Agent name must be no more than 50 characters',
    };
  }

  const agentPath = path.join(AGENTS_DIR, `${trimmed}.agent.md`);
  if (fs.existsSync(agentPath)) {
    return { valid: false, error: `Agent "${trimmed}" already exists` };
  }

  return { valid: true };
}

/**
 * Validate description
 */
function validateDescription(desc) {
  if (!desc || desc.trim().length === 0) {
    return { valid: false, error: 'Description cannot be empty' };
  }

  if (desc.trim().length < 10) {
    return {
      valid: false,
      error: 'Description must be at least 10 characters',
    };
  }

  if (desc.trim().length > 200) {
    return {
      valid: false,
      error: 'Description must be no more than 200 characters',
    };
  }

  return { valid: true };
}

/**
 * Validate category
 */
function validateCategory(category) {
  if (!VALID_CATEGORIES.includes(category)) {
    return {
      valid: false,
      error: `Invalid category. Choose from: ${VALID_CATEGORIES.join(', ')}`,
    };
  }

  return { valid: true };
}

/**
 * Validate status
 */
function validateStatus(status) {
  if (!VALID_STATUSES.includes(status)) {
    return {
      valid: false,
      error: `Invalid status. Choose from: ${VALID_STATUSES.join(', ')}`,
    };
  }

  return { valid: true };
}

/**
 * Validate author name
 */
function validateAuthor(author) {
  if (!author || author.trim().length === 0) {
    return { valid: false, error: 'Author cannot be empty' };
  }

  if (author.trim().length < 2) {
    return { valid: false, error: 'Author name must be at least 2 characters' };
  }

  return { valid: true };
}

/**
 * Validate version format (semantic versioning)
 */
function validateVersion(version) {
  if (!version || version.trim().length === 0) {
    return { valid: false, error: 'Version cannot be empty' };
  }

  if (!/^v?\d+\.\d+\.\d+(?:-[a-z0-9]+)?$/.test(version.trim())) {
    return {
      valid: false,
      error: 'Version must be in semantic format (e.g., "v1.0.0" or "1.0.0")',
    };
  }

  return { valid: true };
}

/**
 * Get current date in YYYY-MM-DD format
 */
function getCurrentDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Interactive prompt for user input
 */
async function prompt(question, defaultValue = null, validator = null) {
  const { createInterface } = await import('readline');
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    const promptText = defaultValue ? `${question} [${defaultValue}]: ` : `${question}: `;

    rl.question(promptText, (answer) => {
      rl.close();
      const value = answer.trim() || defaultValue;

      if (validator) {
        const result = validator(value);
        if (!result.valid) {
          console.error(`❌ ${result.error}`);
          resolve(null);
          return;
        }
      }

      resolve(value);
    });
  });
}

/**
 * Interactive flow to gather agent specification details
 */
async function gatherAgentDetails(prefilledCategory = null) {
  console.log('\n🚀 Agent Specification Generator\n');
  console.log('Answer the following questions to create your agent specification.\n');

  // Agent name
  let agentName = null;
  while (!agentName) {
    agentName = await prompt("Agent name (kebab-case, e.g., 'my-agent')", null, validateAgentName);
  }

  // Display name (for markdown)
  // The display name is the complete heading text: append the suffix only
  // when the title-cased name does not already end in 'Agent'.
  const title = agentName
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
  const displayName = /\bAgent$/i.test(title) ? title : `${title} Agent`;

  // Description
  let description = null;
  while (!description) {
    description = await prompt('Short description (10-200 characters)', null, validateDescription);
  }

  // Category
  let category = prefilledCategory;
  if (!category || !VALID_CATEGORIES.includes(category)) {
    console.log(`\nValid categories: ${VALID_CATEGORIES.join(', ')}`);
    while (!category) {
      category = await prompt('Category', 'automation', validateCategory);
    }
  } else {
    console.log(`Category: ${category} (pre-filled)`);
  }

  // Status
  let status = null;
  console.log(`\nValid statuses: ${VALID_STATUSES.join(', ')}`);
  while (!status) {
    status = await prompt('Status', 'draft', validateStatus);
  }

  // Version
  let version = null;
  while (!version) {
    version = await prompt('Version', DEFAULT_VERSION, validateVersion);
  }

  // Author
  let author = null;
  while (!author) {
    author = await prompt('Author name', 'LightSpeed Team', validateAuthor);
  }

  // Purpose
  let purpose = null;
  while (!purpose) {
    purpose = await prompt('Purpose description (2-3 sentences)', null, (val) =>
      val.length > 0 ? { valid: true } : { valid: false, error: 'Purpose cannot be empty' }
    );
  }

  // Implementation directory
  const implementation = validateImplementationPath(`agents/${agentName}/`);
  if (!implementation.valid) {
    throw new Error(implementation.error);
  }
  const { implementationDir } = implementation;
  console.log(`Implementation directory: ${implementationDir}`);

  const createdDate = getCurrentDate();
  const lastUpdated = getCurrentDate();

  return {
    agentName,
    displayName,
    description,
    category,
    status,
    version,
    author,
    purpose,
    implementationDir,
    implementationPath: implementation.implementationPath,
    implementationLink: implementation.implementationLink,
    createdDate,
    lastUpdated,
  };
}

/**
 * Keep a display name on one line in every generated heading and YAML value.
 * @param {unknown} value
 * @returns {string}
 */
function normaliseDisplayName(value) {
  return String(value).replace(/\s+/g, ' ').trim();
}

/**
 * Escape YAML string values to ensure valid YAML output
 */
function escapeYamlString(value) {
  if (typeof value !== 'string') return String(value);
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

/**
 * Generate spec file content from template and values
 */
function generateSpecContent(details) {
  let content = fs.readFileSync(TEMPLATE_PATH, 'utf-8');

  const replacements = {
    '{{NAME}}': escapeYamlString(details.agentName),
    '{{AGENT_NAME}}': details.agentName,
    // The heading must be a single line; a batch name may contain newlines.
    '{{DISPLAY_NAME}}': normaliseDisplayName(details.displayName),
    '{{DESCRIPTION}}': escapeYamlString(details.description),
    '{{CATEGORY}}': escapeYamlString(details.category),
    '{{STATUS}}': escapeYamlString(details.status),
    '{{VERSION}}': escapeYamlString(details.version),
    '{{CREATED_DATE}}': escapeYamlString(details.createdDate),
    '{{LAST_UPDATED}}': escapeYamlString(details.lastUpdated),
    '{{AUTHOR}}': escapeYamlString(details.author),
    '{{IMPLEMENTATION}}': details.implementationDir,
    '{{IMPLEMENTATION_DIR}}': details.implementationDir.replace(/\/$/, ''),
    '{{IMPLEMENTATION_LINK}}': details.implementationLink,
    '{{PURPOSE}}': details.purpose,
  };

  // One pass with a function replacer: user values are inserted literally, so
  // `$&`, `$$` and `$\`` keep their meaning and inserted text is never
  // re-expanded by a later placeholder substitution.
  return content.replace(/\{\{[A-Z_]+\}\}/g, (token) =>
    Object.hasOwn(replacements, token) ? replacements[token] : token
  );
}

/**
 * Write spec file to disk
 */
function writeSpecFile(details, content) {
  const specFilePath = path.join(AGENTS_DIR, `${details.agentName}.agent.md`);
  fs.writeFileSync(specFilePath, content, 'utf-8');
  return specFilePath;
}

/**
 * Generate the implementation SKILL.md with the required open-spec metadata.
 */
function generateSkillContent(details) {
  const name = path.basename(details.implementationPath);
  return `---
name: "${escapeYamlString(name)}"
description: "${escapeYamlString(details.description)}"
---

# ${normaliseDisplayName(details.displayName)}

${details.description}
`;
}

/**
 * Generate the implementation README with repository document metadata.
 */
function generateReadmeContent(details) {
  // Resolve symlinked ancestors so links are calculated from the directory the
  // README is actually written to, not from a shorter alias path.
  const declaredDir = details.implementationPath || path.join(AGENTS_DIR, details.agentName);
  const implementationDir = resolveExistingAncestor(declaredDir);
  const linkTo = (repoRelative) =>
    path.relative(implementationDir, path.join(REPO_ROOT, repoRelative)).split(path.sep).join('/');
  const displayName = normaliseDisplayName(details.displayName);
  const body = [
    `# ${displayName} Implementation`,
    '',
    details.description,
    '',
    '## Overview',
    '',
    `Implementation folder for the ${displayName} specification. It holds the open-spec skill entry point and the supporting files the agent needs. The parent spec records the agent purpose, responsibilities and operating modes.`,
    '',
    '## Quick Start',
    '',
    'Open SKILL.md for the agent instructions, then run npm run validate:agents to check the generated frontmatter.',
    '',
    '## Installation',
    '',
    'No build step is required. Keep this folder at the repository-relative path recorded in the parent spec and commit it with the spec.',
    '',
    '## Usage',
    '',
    'Load the parent spec and follow its Implementation Reference to SKILL.md. Add assets, scripts and tests here as the implementation grows.',
    '',
    '## Structure',
    '',
    '- SKILL.md: open-spec skill entry point with name and description.',
    '- README.md: this folder guide.',
    '',
    '## Template References',
    '',
    `- [Agent spec template](${linkTo('scripts/templates/agent.template.md')})`,
    `- [README standards](${linkTo('.github/instructions/readme.instructions.md')})`,
    `- [Folder README guidance](${linkTo('instructions/community-standards.instructions.md')})`,
    '',
    '## Related Files',
    '',
    `- [Parent spec](${linkTo(`agents/${details.agentName}.agent.md`)})`,
    '- [Skill entry point](./SKILL.md)',
    `- [Portable README standards](${linkTo('instructions/readme.instructions.md')})`,
  ].join('\n');

  return `---
title: "${escapeYamlString(`${displayName} Implementation`)}"
description: "Implementation notes for ${escapeYamlString(displayName)}."
last_updated: "${escapeYamlString(details.lastUpdated)}"
owners: ["${escapeYamlString(details.author)}"]
file_type: "documentation"
language: "en"
version: "${escapeYamlString(details.version)}"
tags: ["agent", "implementation"]
status: "${escapeYamlString(details.status)}"
stability: "stable"
domain: "${escapeYamlString(details.category)}"
---

${body}
`;
}

/**
 * Create directory structure for implementation
 */
function createImplementationDirectory(details) {
  const implPath = details.implementationPath;

  if (!fs.existsSync(implPath)) {
    fs.mkdirSync(implPath, { recursive: true });

    // Create basic entry files
    const skillMdPath = path.join(implPath, 'SKILL.md');
    const readmePath = path.join(implPath, 'README.md');

    fs.writeFileSync(skillMdPath, generateSkillContent(details), 'utf-8');

    fs.writeFileSync(readmePath, generateReadmeContent(details), 'utf-8');

    return true;
  }

  return false;
}

/**
 * Process batch file for bulk generation
 */
async function processBatchFile(batchFilePath) {
  if (!fs.existsSync(batchFilePath)) {
    console.error(`❌ Batch file not found: ${batchFilePath}`);
    process.exit(1);
  }

  const batchContent = fs.readFileSync(batchFilePath, 'utf-8');
  let agents;

  try {
    agents = JSON.parse(batchContent);
  } catch (error) {
    console.error(`❌ Invalid JSON in batch file: ${error.message}`);
    process.exit(1);
  }

  if (!Array.isArray(agents)) {
    console.error('❌ Batch file must contain an array of agent specifications');
    process.exit(1);
  }

  console.log(`\n📋 Processing ${agents.length} agents from batch file...\n`);

  let successful = 0;
  let failed = 0;

  for (const agent of agents) {
    try {
      if (!agent || typeof agent !== 'object') {
        console.error('❌ Invalid batch entry: must be an object');
        failed++;
        continue;
      }

      if (typeof agent.name !== 'string' || !agent.name.trim()) {
        console.error('❌ Invalid batch entry: name must be a non-empty string');
        failed++;
        continue;
      }

      const agentName = agent.name.toLowerCase().replace(/\s+/g, '-');
      const nameValidation = validateAgentName(agentName);
      if (!nameValidation.valid) {
        console.error(`❌ ${agent.name}: ${nameValidation.error}`);
        failed++;
        continue;
      }

      const description = String(agent.description || '').trim();
      if (!description) {
        console.error(`❌ ${agent.name}: description is required`);
        failed++;
        continue;
      }

      const category = String(agent.category || 'automation').trim();
      const categoryValidation = validateCategory(category);
      if (!categoryValidation.valid) {
        console.error(`❌ ${agent.name}: ${categoryValidation.error}`);
        failed++;
        continue;
      }

      const status = String(agent.status || 'draft').trim();
      if (!VALID_STATUSES.includes(status)) {
        console.error(`❌ ${agent.name}: invalid status "${status}"`);
        failed++;
        continue;
      }

      const version = String(agent.version || DEFAULT_VERSION).trim();
      const versionValidation = validateVersion(version);
      if (!versionValidation.valid) {
        console.error(`❌ ${agent.name}: ${versionValidation.error}`);
        failed++;
        continue;
      }

      const author = String(agent.author || 'LightSpeed Team').trim();
      const purpose = String(agent.purpose || description).trim();

      const implementation = validateImplementationPath(
        agent.implementation || `agents/${agentName}/`
      );
      if (!implementation.valid) {
        console.error(`❌ ${agent.name}: ${implementation.error}`);
        failed++;
        continue;
      }
      const { implementationDir } = implementation;

      const details = {
        agentName,
        displayName: normaliseDisplayName(agent.name),
        description,
        category,
        status,
        version,
        author,
        purpose,
        implementationDir,
        implementationPath: implementation.implementationPath,
        implementationLink: implementation.implementationLink,
        createdDate: getCurrentDate(),
        lastUpdated: getCurrentDate(),
      };

      const content = generateSpecContent(details);
      writeSpecFile(details, content);
      createImplementationDirectory(details);

      console.log(`✅ Created: ${details.agentName}`);
      successful++;
    } catch (error) {
      console.error(`❌ Error processing agent: ${error.message}`);
      failed++;
    }
  }

  console.log(`\n📊 Results: ${successful} successful, ${failed} failed\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

function formatNextSteps(specPath, details) {
  const implementationDisplay = details.implementationPath
    ? `${path.relative(REPO_ROOT, details.implementationPath).split(path.sep).join('/')}/`
    : details.implementationDir;
  return [
    `   1. Review the generated spec at: ${specPath}`,
    `   2. Add implementation files to: ${implementationDisplay}`,
    '   3. Run validation: npm run validate:agents',
    '   4. Commit and push to your branch',
  ];
}

/**
 * Main entry point
 */
async function main() {
  const options = parseArgs();

  if (options.help) {
    printHelp();
    process.exit(0);
  }

  if (options.batchFile) {
    await processBatchFile(options.batchFile);
    return;
  }

  // Interactive mode
  const details = await gatherAgentDetails(options.category);

  if (!details) {
    console.error('\n❌ Specification generation cancelled');
    process.exit(1);
  }

  console.log('\n📝 Generating specification...\n');

  const content = generateSpecContent(details);
  const specPath = writeSpecFile(details, content);

  console.log(`✅ Spec file created: ${specPath}`);

  // Create implementation directory
  const dirCreated = createImplementationDirectory(details);
  if (dirCreated) {
    console.log(`✅ Implementation directory created: ${details.implementationDir}`);
  }

  console.log('\n✨ Agent specification generated successfully!\n');
  console.log('📋 Next steps:');
  for (const step of formatNextSteps(specPath, details)) console.log(step);
  console.log('');
}

const isMain =
  process.argv[1] && url.pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  main().catch((error) => {
    console.error('❌ Error:', error.message);
    process.exit(1);
  });
}

export {
  AGENTS_DIR,
  DEFAULT_VERSION,
  REPO_ROOT,
  VALID_CATEGORIES,
  VALID_STATUSES,
  createImplementationDirectory,
  escapeYamlString,
  formatNextSteps,
  generateReadmeContent,
  generateSkillContent,
  generateSpecContent,
  validateImplementationPath,
};
