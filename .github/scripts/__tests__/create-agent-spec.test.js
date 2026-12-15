#!/usr/bin/env node

/**
 * Tests for Agent Specification Generator CLI
 *
 * Tests the create-agent-spec.js CLI tool:
 * - Template file validation
 * - Input validation functions
 * - Spec generation
 * - File writing
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import url from 'url';
import { execFileSync } from 'child_process';
import * as YAML from 'js-yaml';
import {
  DEFAULT_VERSION,
  VALID_CATEGORIES,
  VALID_STATUSES,
  createImplementationDirectory,
  escapeYamlString,
  formatNextSteps,
  generateReadmeContent,
  generateSkillContent,
  generateSpecContent,
  validateImplementationPath,
} from '../../../scripts/create-agent-spec.js';
import { resolveImplementationDir } from '../../../.github/scripts/implementation-path.js';

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.join(__dirname, '../../../');
const TEMPLATE_PATH = path.join(PROJECT_ROOT, 'scripts/templates/agent.template.md');
const CREATE_AGENT_SCRIPT = path.join(PROJECT_ROOT, 'scripts/create-agent-spec.js');

// Test tracking
let passed = 0;
let failed = 0;
const failures = [];

/**
 * Test helper
 */
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`✅ ${name}`);
  } catch (error) {
    failed++;
    failures.push({ name, error: error.message });
    console.error(`❌ ${name}: ${error.message}`);
  }
}

/**
 * Assert helper
 */
function assert(condition, message) {
  if (!condition) {
    throw new Error(message || 'Assertion failed');
  }
}

/**
 * Test 1: Template file exists
 */
test('Template file exists', () => {
  assert(fs.existsSync(TEMPLATE_PATH), `Template file not found: ${TEMPLATE_PATH}`);
});

/**
 * Test 2: Template file has required placeholders
 */
test('Template has required placeholders', () => {
  const content = fs.readFileSync(TEMPLATE_PATH, 'utf-8');
  const requiredPlaceholders = [
    '{{NAME}}',
    '{{DISPLAY_NAME}}',
    '{{DESCRIPTION}}',
    '{{CATEGORY}}',
    '{{STATUS}}',
    '{{VERSION}}',
    '{{CREATED_DATE}}',
    '{{LAST_UPDATED}}',
    '{{AUTHOR}}',
    '{{IMPLEMENTATION}}',
    '{{PURPOSE}}',
  ];

  for (const placeholder of requiredPlaceholders) {
    assert(content.includes(placeholder), `Missing placeholder: ${placeholder}`);
  }
});

/**
 * Test 3: Create agent script exists
 */
test('Create agent script exists', () => {
  assert(fs.existsSync(CREATE_AGENT_SCRIPT), `Script not found: ${CREATE_AGENT_SCRIPT}`);
});

/**
 * Test 4: Script is executable
 */
test('Script is executable', () => {
  const stats = fs.statSync(CREATE_AGENT_SCRIPT);
  assert((stats.mode & 0o111) !== 0, 'Script is not executable');
});

/**
 * Test 5: Script has proper Node.js header
 */
test('Script has proper Node.js header', () => {
  const content = fs.readFileSync(CREATE_AGENT_SCRIPT, 'utf-8');
  assert(content.startsWith('#!/usr/bin/env node'), 'Missing shebang');
});

/**
 * Test 6: Validate agent name function exists
 */
test('Validate agent name function exists', () => {
  const content = fs.readFileSync(CREATE_AGENT_SCRIPT, 'utf-8');
  assert(content.includes('validateAgentName'), 'validateAgentName function not found');
});

/**
 * Test 7: Validate description function exists
 */
test('Validate description function exists', () => {
  const content = fs.readFileSync(CREATE_AGENT_SCRIPT, 'utf-8');
  assert(content.includes('validateDescription'), 'validateDescription function not found');
});

/**
 * Test 8: Validate category function exists
 */
test('Validate category function exists', () => {
  const content = fs.readFileSync(CREATE_AGENT_SCRIPT, 'utf-8');
  assert(content.includes('validateCategory'), 'validateCategory function not found');
});

/**
 * Test 9: Valid categories defined
 */
test('Valid categories are defined', () => {
  for (const category of [
    'governance',
    'automation',
    'planning',
    'tooling',
    'integration',
    'mode',
    'analysis',
    'infrastructure',
  ]) {
    assert(VALID_CATEGORIES.includes(category), `Category "${category}" not found`);
  }
});

/**
 * Test 10: Valid statuses defined
 */
test('Valid statuses are defined', () => {
  assert(VALID_STATUSES.includes('active'), 'active status not found');
  assert(VALID_STATUSES.includes('draft'), 'draft status not found');
  assert(VALID_STATUSES.includes('deprecated'), 'deprecated status not found');
});

/**
 * Test 11: Template generation function exists
 */
test('Template generation function exists', () => {
  const content = fs.readFileSync(CREATE_AGENT_SCRIPT, 'utf-8');
  assert(content.includes('generateSpecContent'), 'generateSpecContent function not found');
});

/**
 * Test 12: Spec file writing function exists
 */
test('Spec file writing function exists', () => {
  const content = fs.readFileSync(CREATE_AGENT_SCRIPT, 'utf-8');
  assert(content.includes('writeSpecFile'), 'writeSpecFile function not found');
});

/**
 * Test 13: Batch file processing function exists
 */
test('Batch file processing function exists', () => {
  const content = fs.readFileSync(CREATE_AGENT_SCRIPT, 'utf-8');
  assert(content.includes('processBatchFile'), 'processBatchFile function not found');
});

/**
 * Test 14: Help message function exists
 */
test('Help message function exists', () => {
  const content = fs.readFileSync(CREATE_AGENT_SCRIPT, 'utf-8');
  assert(content.includes('printHelp'), 'printHelp function not found');
});

/**
 * Test 15: Date formatting function exists
 */
test('Date formatting function exists', () => {
  const content = fs.readFileSync(CREATE_AGENT_SCRIPT, 'utf-8');
  assert(content.includes('getCurrentDate'), 'getCurrentDate function not found');
});

/**
 * Test 16: Interactive prompt function exists
 */
test('Interactive prompt function exists', () => {
  const content = fs.readFileSync(CREATE_AGENT_SCRIPT, 'utf-8');
  assert(content.includes('async function prompt'), 'prompt function not found');
});

/**
 * Test 17: Argument parsing function exists
 */
test('Argument parsing function exists', () => {
  const content = fs.readFileSync(CREATE_AGENT_SCRIPT, 'utf-8');
  assert(content.includes('function parseArgs'), 'parseArgs function not found');
  assert(content.includes('--category'), '--category argument not supported');
  assert(content.includes('--batch'), '--batch argument not supported');
});

/**
 * Test 18: Main entry point exists
 */
test('Main entry point function exists', () => {
  const content = fs.readFileSync(CREATE_AGENT_SCRIPT, 'utf-8');
  assert(content.includes('async function main'), 'main function not found');
});

/**
 * Test 19: npm script is registered
 */
test('npm script is registered', () => {
  const packageJsonPath = path.join(PROJECT_ROOT, 'package.json');
  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf-8'));
  assert(packageJson.scripts['create:agent'], 'npm script "create:agent" not found');
  assert(
    packageJson.scripts['create:agent'].includes('create-agent-spec.js'),
    'npm script does not reference create-agent-spec.js'
  );
});

/**
 * Test 20: CLI --help displays usage information
 */
test('CLI --help displays usage information', () => {
  try {
    const output = execFileSync('node', [CREATE_AGENT_SCRIPT, '--help'], {
      cwd: PROJECT_ROOT,
      encoding: 'utf-8',
    });
    assert(output.includes('Agent Specification Generator'), 'Help text missing title');
    assert(output.includes('--category'), 'Help text missing --category option');
    assert(output.includes('--batch'), 'Help text missing --batch option');
  } catch (error) {
    assert(false, `CLI --help failed: ${error.message}`);
  }
});

/**
 * Test 21: DEFAULT_VERSION is valid (v1.0.0 format)
 */
test('DEFAULT_VERSION is valid semantic version', () => {
  assert(DEFAULT_VERSION === 'v1.0.0', 'DEFAULT_VERSION should be v1.0.0');
});

/**
 * Test 22: YAML escaping produces valid quoted values
 */
test('YAML escaping function exists', () => {
  assert(
    escapeYamlString('quoted "value"\\path\nnext') === 'quoted \\"value\\"\\\\path\\nnext',
    'YAML escaping not implemented'
  );
});

/**
 * Test 23: Implementation paths resolve once and reject traversal.
 */
test('Implementation paths resolve safely', () => {
  const valid = validateImplementationPath('agents/custom-destination/');
  assert(valid.valid, 'Custom implementation path should be valid');
  assert(
    valid.implementationPath === path.join(PROJECT_ROOT, 'agents/custom-destination'),
    'Resolved destination must stay under agents/'
  );
  assert(
    valid.implementationDir === 'agents/custom-destination/',
    'Canonical frontmatter path is wrong'
  );
  assert(valid.implementationLink === './custom-destination', 'Implementation link is wrong');
  assert(
    resolveImplementationDir(valid.implementationDir, PROJECT_ROOT) === valid.implementationPath,
    'Frontmatter path must resolve back to the created folder'
  );

  const defaultPath = validateImplementationPath('agents/worker/');
  assert(defaultPath.valid, 'Default implementation path should be valid');
  assert(
    defaultPath.implementationDir === 'agents/worker/',
    'Default frontmatter path must be repository-root relative'
  );
  assert(
    resolveImplementationDir(defaultPath.implementationDir, PROJECT_ROOT) ===
      defaultPath.implementationPath,
    'Default frontmatter path must resolve back to the created folder'
  );

  for (const invalid of [
    '../agents-old/escape',
    'agents/../../escape',
    '..\\agents-old\\escape',
    '/absolute/path',
    'C:\\absolute\\path',
    '\\\\server\\share\\path',
    '',
    ' ',
    '.',
  ]) {
    assert(!validateImplementationPath(invalid).valid, `Should reject ${invalid}`);
  }
});

/**
 * Test 24: Batch entry validation implemented
 */
test('Symlinked implementation ancestors are rejected', () => {
  const agentsDir = path.join(PROJECT_ROOT, 'agents');
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'create-agent-spec-outside-'));
  const linkName = `symlink-test-${process.pid}`;
  const linkPath = path.join(agentsDir, linkName);
  try {
    fs.symlinkSync(outside, linkPath, 'dir');
    const result = validateImplementationPath(`agents/${linkName}/new-worker/`);
    assert(!result.valid, 'Symlinked ancestor escaping agents/ must be rejected');
  } finally {
    fs.rmSync(linkPath, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('Batch entry validation checks data types', () => {
  const content = fs.readFileSync(CREATE_AGENT_SCRIPT, 'utf-8');
  assert(
    content.includes('typeof agent') && content.includes('typeof agent.name'),
    'Type checking for batch entries missing'
  );
  assert(
    content.includes('String(') && content.includes('.trim()'),
    'String validation for batch fields missing'
  );
});

/**
 * Test 25: Generated content uses the resolved implementation destination.
 */
test('Generated spec and skill use one implementation destination', () => {
  const implementation = validateImplementationPath('agents/shared-worker/');
  const details = {
    agentName: 'worker',
    displayName: 'Worker Agent',
    description: 'Worker "quoted" description',
    category: 'automation',
    status: 'draft',
    version: 'v1.0.0',
    author: 'Test Suite',
    purpose: 'Test purpose',
    implementationDir: implementation.implementationDir,
    implementationPath: implementation.implementationPath,
    implementationLink: implementation.implementationLink,
    createdDate: '2026-11-30',
    lastUpdated: '2026-11-30',
  };
  const spec = generateSpecContent(details);
  assert(
    spec.includes('[SKILL.md](./shared-worker/SKILL.md)'),
    'Spec link must use custom destination'
  );
  assert(
    spec.includes('[README.md](./shared-worker/README.md)'),
    'README link must use custom destination'
  );
  const specFrontmatter = YAML.load(spec.match(/^---\n([\s\S]*?)\n---/)[1]);
  assert(
    specFrontmatter.implementation === 'agents/shared-worker/',
    'Generated implementation must be repository-root relative'
  );
  assert(
    resolveImplementationDir(specFrontmatter.implementation, PROJECT_ROOT) ===
      implementation.implementationPath,
    'Generated implementation must resolve back to the created folder'
  );

  const skill = generateSkillContent(details);
  const match = skill.match(/^---\n([\s\S]*?)\n---/);
  assert(match, 'Generated SKILL.md must contain frontmatter');
  const frontmatter = YAML.load(match[1]);
  assert(frontmatter.name === 'shared-worker', 'Skill name must match destination basename');
  assert(frontmatter.description === details.description, 'Skill description must be preserved');
});

/**
 * Test 26: Implementation creation writes to the resolved path.
 */
test('Implementation creation writes valid skill metadata', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'create-agent-spec-'));
  try {
    const details = {
      displayName: 'Worker Agent',
      description: 'Worker description',
      author: 'Test Suite',
      version: 'v1.0.0',
      status: 'draft',
      category: 'automation',
      lastUpdated: '2026-11-30',
      implementationPath: path.join(dir, 'custom-destination'),
    };
    assert(createImplementationDirectory(details), 'Implementation directory should be created');
    const skill = fs.readFileSync(path.join(details.implementationPath, 'SKILL.md'), 'utf8');
    const match = skill.match(/^---\n([\s\S]*?)\n---/);
    assert(match, 'Written SKILL.md must contain frontmatter');
    assert(YAML.load(match[1]).name === 'custom-destination', 'Written skill name is wrong');
    const readme = fs.readFileSync(path.join(details.implementationPath, 'README.md'), 'utf8');
    const readmeMatch = readme.match(/^---\n([\s\S]*?)\n---/);
    assert(readmeMatch, 'Written README.md must contain frontmatter');
    const readmeFrontmatter = YAML.load(readmeMatch[1]);
    assert(readmeFrontmatter.file_type === 'documentation', 'Written README metadata is wrong');
    assert(readmeFrontmatter.version === 'v1.0.0', 'README version is missing');
    assert(readmeFrontmatter.status === 'draft', 'README status is missing');
    assert(readmeFrontmatter.domain === 'automation', 'README domain is missing');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * Test 27: Generated README includes every required section.
 */
test('Generated README includes all required folder README sections', () => {
  const readme = generateReadmeContent({
    agentName: 'worker',
    displayName: 'Worker Agent',
    description: 'Worker description',
    category: 'automation',
    status: 'draft',
    version: 'v1.0.0',
    author: 'Test Suite',
    lastUpdated: '2026-11-30',
  });
  assert((readme.match(/^# /gm) || []).length === 1, 'README must have exactly one H1');
  for (const heading of [
    'Overview',
    'Quick Start',
    'Installation',
    'Usage',
    'Structure',
    'Template References',
    'Related Files',
  ]) {
    assert(readme.includes(`## ${heading}`), `README must include the ${heading} section`);
  }
  const frontmatter = YAML.load(readme.match(/^---\n([\s\S]*?)\n---/)[1]);
  assert(frontmatter.file_type === 'documentation', 'README file_type must be documentation');
  assert(
    Array.isArray(frontmatter.owners) && frontmatter.owners.length === 1,
    'README owners must be a one-element array'
  );
});

/**
 * Test 28: Next steps print an existing validation command.
 */
test('Body-only placeholders keep raw text and a single Agent suffix', () => {
  const details = {
    agentName: 'worker',
    displayName: 'Worker Agent',
    description: 'Worker description',
    purpose: 'Run "lint" checks and handle $& and $$ safely',
    category: 'automation',
    status: 'draft',
    version: 'v1.0.0',
    author: 'Test Suite',
    createdDate: '2026-11-30',
    lastUpdated: '2026-11-30',
    implementationDir: 'agents/worker/',
    implementationPath: path.join(PROJECT_ROOT, 'agents/worker'),
    implementationLink: './worker',
  };
  const spec = generateSpecContent(details);
  assert(spec.includes('# Worker Agent'), 'Heading must contain exactly one Agent suffix');
  assert(!spec.includes('Agent Agent'), 'Heading must not duplicate the Agent suffix');
  assert(
    spec.includes('Run "lint" checks and handle $& and $$ safely'),
    'Body text must stay literal, without YAML escaping or replacement patterns'
  );
});

test('Names already ending in Agent do not gain a second suffix', () => {
  const details = {
    agentName: 'my-agent',
    displayName: 'My Agent',
    description: 'Desc',
    purpose: 'Purpose',
    category: 'automation',
    status: 'draft',
    version: 'v1.0.0',
    author: 'Test Suite',
    createdDate: '2026-11-30',
    lastUpdated: '2026-11-30',
    implementationDir: 'agents/my-agent/',
    implementationPath: path.join(PROJECT_ROOT, 'agents/my-agent'),
    implementationLink: './my-agent',
  };
  const spec = generateSpecContent(details);
  assert(spec.includes('# My Agent\n'), 'Heading must be exactly My Agent');
  assert(!spec.includes('Agent Agent'), 'Heading must not duplicate the Agent suffix');
});

test('A batch display name with a newline stays on one heading line', () => {
  const details = {
    agentName: 'worker-agent',
    displayName: 'Worker\nAgent',
    description: 'Desc',
    purpose: 'Purpose',
    category: 'automation',
    status: 'draft',
    version: 'v1.0.0',
    author: 'Test Suite',
    createdDate: '2026-11-30',
    lastUpdated: '2026-11-30',
    implementationDir: 'agents/worker-agent/',
    implementationPath: path.join(PROJECT_ROOT, 'agents/worker-agent'),
    implementationLink: './worker-agent',
  };
  const spec = generateSpecContent(details);
  assert(spec.includes('# Worker Agent\n'), 'Heading must be a single line');
  assert(!spec.includes('# Worker\nAgent'), 'Heading must not contain a raw newline');
});

test('Inserted placeholders are not re-expanded in a single pass', () => {
  const details = {
    agentName: 'worker',
    displayName: 'Worker',
    description: 'Desc',
    purpose: 'Uses {{PURPOSE}} literally and $& here',
    category: 'automation',
    status: 'draft',
    version: 'v1.0.0',
    author: 'Test Suite',
    createdDate: '2026-11-30',
    lastUpdated: '2026-11-30',
    implementationDir: 'agents/worker/',
    implementationPath: path.join(PROJECT_ROOT, 'agents/worker'),
    implementationLink: './worker',
  };
  const spec = generateSpecContent(details);
  assert(
    spec.includes('Uses {{PURPOSE}} literally and $& here'),
    'Inserted text must not be re-expanded or interpreted as a replacement pattern'
  );
});

test('Generated README links are relative to the implementation directory', () => {
  const implementationPath = path.join(PROJECT_ROOT, 'agents/custom/nested-worker');
  const readme = generateReadmeContent({
    agentName: 'worker',
    displayName: 'Worker',
    description: 'Worker description',
    category: 'automation',
    status: 'draft',
    version: 'v1.0.0',
    author: 'Test Suite',
    lastUpdated: '2026-11-30',
    implementationPath,
  });
  assert(readme.includes('[Skill entry point](./SKILL.md)'), 'Sibling link must be relative');
  assert(
    /- \[Parent spec\]\(\.\.\/[^)]*worker\.agent\.md\)/.test(readme),
    'Parent spec link must use a computed relative path'
  );
});

test('README links resolve symlinked output directories', () => {
  const agentsDir = path.join(PROJECT_ROOT, 'agents');
  const realDestination = fs.mkdtempSync(path.join(agentsDir, 'link-target-'));
  const aliasName = `link-alias-${process.pid}`;
  const aliasPath = path.join(agentsDir, aliasName);
  try {
    fs.symlinkSync(realDestination, aliasPath, 'dir');
    const readme = generateReadmeContent({
      agentName: 'worker',
      displayName: 'Worker Agent',
      description: 'Worker description',
      category: 'automation',
      status: 'draft',
      version: 'v1.0.0',
      author: 'Test Suite',
      lastUpdated: '2026-11-30',
      implementationPath: path.join(aliasPath, 'worker'),
    });
    // The link must be computed from the resolved destination, not the alias.
    assert(
      !readme.includes('link-alias-'),
      'Generated links must not use the unresolved alias path'
    );
    assert(/\[Parent spec\]\(\.\.\//.test(readme), 'Parent spec link stays relative');
  } finally {
    fs.rmSync(aliasPath, { recursive: true, force: true });
    fs.rmSync(realDestination, { recursive: true, force: true });
  }
});

test('Next steps use the registered validation command', () => {
  const steps = formatNextSteps('/tmp/spec.agent.md', {
    implementationDir: 'agents/worker/',
    implementationPath: path.join(PROJECT_ROOT, 'agents/worker'),
  });
  assert(
    steps.some((step) => step.includes('npm run validate:agents')),
    'Missing validate:agents command'
  );
  assert(
    !steps.some((step) => step.includes('validate:agent-specs')),
    'Must not print removed command'
  );
  assert(
    steps.some((step) => step.includes('agents/worker/')),
    'Must print the repository-relative destination'
  );
});

test('Implementation path segments cannot corrupt YAML or Markdown links', () => {
  for (const invalid of [
    'agents/team"blue/worker/',
    'agents/team)one/worker/',
    'agents/team blue/worker/',
    'agents/team(blue)/worker/',
  ]) {
    assert(
      !validateImplementationPath(invalid).valid,
      `Should reject a path with an unsafe segment: ${invalid}`
    );
  }
  const valid = validateImplementationPath('agents/custom/nested-worker/');
  assert(valid.valid, 'A valid multi-segment path should still be accepted');
  const spec = generateSpecContent({
    agentName: 'worker',
    displayName: 'Worker Agent',
    description: 'Desc',
    category: 'automation',
    status: 'draft',
    version: 'v1.0.0',
    author: 'Test Suite',
    purpose: 'Purpose',
    implementationDir: valid.implementationDir,
    implementationPath: valid.implementationPath,
    implementationLink: valid.implementationLink,
    createdDate: '2026-11-30',
    lastUpdated: '2026-11-30',
  });
  const frontmatter = YAML.load(spec.match(/^---\n([\s\S]*?)\n---/)[1]);
  assert(frontmatter.implementation === 'agents/custom/nested-worker/');
  assert(spec.includes('[SKILL.md](./custom/nested-worker/SKILL.md)'));
});

test('A batch display name with a newline stays on one line in every generator', () => {
  const details = {
    agentName: 'worker-agent',
    displayName: 'Worker\nAgent',
    description: 'Desc',
    purpose: 'Purpose',
    category: 'automation',
    status: 'draft',
    version: 'v1.0.0',
    author: 'Test Suite',
    createdDate: '2026-11-30',
    lastUpdated: '2026-11-30',
    implementationDir: 'agents/worker-agent/',
    implementationPath: path.join(PROJECT_ROOT, 'agents/worker-agent'),
    implementationLink: './worker-agent',
  };
  const spec = generateSpecContent(details);
  const skill = generateSkillContent(details);
  const readme = generateReadmeContent(details);
  assert(!spec.includes('# Worker\nAgent'), 'Spec heading must not contain a raw newline');
  assert(!skill.includes('# Worker\nAgent'), 'SKILL heading must not contain a raw newline');
  assert(!readme.includes('# Worker\nAgent'), 'README must not contain a raw newline');
  assert(skill.includes('# Worker Agent\n'), 'SKILL heading must be a single line');
  assert(readme.includes('# Worker Agent Implementation\n'), 'README H1 must be a single line');
  assert(
    readme.includes('Implementation folder for the Worker Agent specification.'),
    'README overview must use the normalised name'
  );
});

/**
 * Print test summary
 */
console.log('\n' + '='.repeat(60) + '\n');
console.log('TEST SUMMARY');
console.log('='.repeat(60) + '\n');
console.log(`Total: ${passed + failed}`);
console.log(`Passed: ${passed}`);
console.log(`Failed: ${failed}\n`);

if (failures.length > 0) {
  console.log('FAILURES:\n');
  for (const failure of failures) {
    console.error(`  • ${failure.name}`);
    console.error(`    ${failure.error}\n`);
  }
}

console.log('='.repeat(60) + '\n');

// Exit with appropriate code
process.exit(failed > 0 ? 1 : 0);
