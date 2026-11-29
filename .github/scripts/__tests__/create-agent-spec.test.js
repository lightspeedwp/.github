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

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.join(__dirname, '../../../');
const TEMPLATE_PATH = path.join(PROJECT_ROOT, 'scripts/templates/agent.template.md');
const CREATE_AGENT_SCRIPT = path.join(PROJECT_ROOT, 'scripts/create-agent-spec.js');
const VALIDATOR_SCRIPT = path.join(PROJECT_ROOT, 'scripts/validation/validate-skills.js');
const VALIDATOR_LIB = path.join(PROJECT_ROOT, 'scripts/validation/lib/skills-spec.js');
const VALIDATOR_BASELINE = path.join(PROJECT_ROOT, 'scripts/validation/skills-baseline.json');
let TEST_ROOT;
let TEST_SCRIPT;
let TEST_TEMPLATE;
let TEST_AGENTS_DIR;

process.on('exit', () => {
  if (TEST_ROOT) {
    fs.rmSync(TEST_ROOT, { recursive: true, force: true });
  }
});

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
 * Copy the scaffold into an isolated repository so generation never touches real agents.
 */
function prepareTestRepository() {
  if (TEST_ROOT) {
    fs.rmSync(TEST_ROOT, { recursive: true, force: true });
  }

  TEST_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'create-agent-spec-'));
  TEST_SCRIPT = path.join(TEST_ROOT, 'scripts/create-agent-spec.mjs');
  TEST_TEMPLATE = path.join(TEST_ROOT, 'scripts/templates/agent.template.md');
  TEST_AGENTS_DIR = path.join(TEST_ROOT, 'agents');

  fs.mkdirSync(path.dirname(TEST_SCRIPT), { recursive: true });
  fs.mkdirSync(path.dirname(TEST_TEMPLATE), { recursive: true });
  fs.mkdirSync(TEST_AGENTS_DIR, { recursive: true });
  fs.copyFileSync(CREATE_AGENT_SCRIPT, TEST_SCRIPT);
  fs.copyFileSync(TEMPLATE_PATH, TEST_TEMPLATE);
}

/**
 * Run the batch CLI against a temporary JSON fixture.
 */
function runBatch(agents) {
  prepareTestRepository();
  const batchPath = path.join(TEST_ROOT, 'agents.json');
  fs.writeFileSync(batchPath, JSON.stringify(agents, null, 2), 'utf-8');
  return execFileSync(process.execPath, [TEST_SCRIPT, '--batch', batchPath], {
    cwd: TEST_ROOT,
    encoding: 'utf-8',
  });
}

/**
 * Read a generated profile from the isolated repository.
 */
function readGeneratedProfile(name) {
  return fs.readFileSync(path.join(TEST_AGENTS_DIR, `${name}.agent.md`), 'utf-8');
}

/**
 * Validate generated canonical profiles with the repository gate. The nested
 * implementation skill is checked directly because implementation documents are
 * inventoried outside this gate's scope.
 */
function assertGeneratedProfileValidates() {
  const validationDir = path.join(TEST_ROOT, 'scripts/validation');
  const libDir = path.join(validationDir, 'lib');
  const schemaDir = path.join(TEST_ROOT, '.schemas');
  fs.mkdirSync(libDir, { recursive: true });
  fs.mkdirSync(schemaDir, { recursive: true });
  fs.copyFileSync(VALIDATOR_SCRIPT, path.join(validationDir, 'validate-skills.js'));
  fs.copyFileSync(VALIDATOR_LIB, path.join(libDir, 'skills-spec.js'));
  fs.copyFileSync(VALIDATOR_BASELINE, path.join(validationDir, 'skills-baseline.json'));
  fs.copyFileSync(
    path.join(PROJECT_ROOT, '.schemas/frontmatter.schema.json'),
    path.join(schemaDir, 'frontmatter.schema.json')
  );
  execFileSync(process.execPath, [path.join(validationDir, 'validate-skills.js')], {
    cwd: TEST_ROOT,
    encoding: 'utf8',
    env: { ...process.env, NODE_PATH: path.join(PROJECT_ROOT, 'node_modules') },
  });
}

/**
 * Parse profile frontmatter without YAML's implicit Date conversion.
 */
function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  assert(match, 'Generated profile has no YAML frontmatter');
  const frontmatter = YAML.load(match[1], { schema: YAML.JSON_SCHEMA });
  assert(
    frontmatter && typeof frontmatter === 'object' && !Array.isArray(frontmatter),
    'Generated frontmatter must be a mapping'
  );
  return frontmatter;
}

/**
 * Assert the governance and platform fields required by specification 029.
 */
function assertProfileContract(frontmatter, expected) {
  for (const field of ['name', 'description', 'title']) {
    assert(
      typeof frontmatter[field] === 'string' && frontmatter[field].trim().length > 0,
      `${field} must be a non-empty string`
    );
  }

  assert(frontmatter.name === expected.name, `Unexpected name: ${frontmatter.name}`);
  assert(
    frontmatter.description === expected.description,
    `Unexpected description: ${frontmatter.description}`
  );
  assert(frontmatter.title === expected.title, `Unexpected title: ${frontmatter.title}`);
  assert(frontmatter.file_type === 'agent', 'file_type must be agent');
  assert(/^\d{4}-\d{2}-\d{2}$/.test(frontmatter.last_updated), 'last_updated must use YYYY-MM-DD');
  const parsedDate = new Date(`${frontmatter.last_updated}T00:00:00Z`);
  assert(
    !Number.isNaN(parsedDate.getTime()) &&
      parsedDate.toISOString().slice(0, 10) === frontmatter.last_updated,
    'last_updated must be a valid calendar date'
  );

  if (frontmatter.tools !== undefined) {
    assert(Array.isArray(frontmatter.tools), 'tools must be a YAML list');
    assert(
      frontmatter.tools.every((tool) => typeof tool === 'string' && tool.trim().length > 0),
      'tools must contain non-empty strings'
    );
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
    '{{DISPLAY_NAME_YAML}}',
    '{{DESCRIPTION}}',
    '{{CATEGORY}}',
    '{{STATUS}}',
    '{{VERSION}}',
    '{{CREATED_DATE}}',
    '{{LAST_UPDATED}}',
    '{{AUTHOR}}',
    '{{IMPLEMENTATION}}',
    '{{IMPLEMENTATION_LINK}}',
    '{{TOOLS}}',
    '{{PURPOSE}}',
    '{{#IMPLEMENTATION}}',
    '{{#TOOLS}}',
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
  const content = fs.readFileSync(CREATE_AGENT_SCRIPT, 'utf-8');
  const categories = [
    'governance',
    'automation',
    'planning',
    'tooling',
    'integration',
    'mode',
    'analysis',
    'infrastructure',
  ];

  for (const category of categories) {
    assert(
      content.includes(`'${category}'`),
      `Category "${category}" not found in valid categories`
    );
  }
});

/**
 * Test 10: Valid statuses defined
 */
test('Valid statuses are defined', () => {
  const content = fs.readFileSync(CREATE_AGENT_SCRIPT, 'utf-8');
  assert(/['"]active['"]/.test(content), 'active status not found');
  assert(/['"]draft['"]/.test(content), 'draft status not found');
  assert(/['"]deprecated['"]/.test(content), 'deprecated status not found');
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
  const content = fs.readFileSync(CREATE_AGENT_SCRIPT, 'utf-8');
  const versionMatch = content.match(/DEFAULT_VERSION\s*=\s*['"]([^'"]+)['"]/);
  assert(versionMatch && versionMatch[1] === 'v1.0.0', 'DEFAULT_VERSION should be v1.0.0');
});

/**
 * Test 22: YAML escaping function exists
 */
test('YAML escaping function exists', () => {
  const content = fs.readFileSync(CREATE_AGENT_SCRIPT, 'utf-8');
  assert(content.includes('escapeYamlString'), 'escapeYamlString function not found');
  assert(
    content.includes('escapeYamlString') && content.includes('.replace('),
    'YAML escaping not implemented'
  );
});

/**
 * Test 23: Path validation for batch processing
 */
test('Batch processing validates paths', () => {
  const content = fs.readFileSync(CREATE_AGENT_SCRIPT, 'utf-8');
  assert(
    content.includes('path.resolve') && content.includes('path.relative'),
    'Path resolution missing for security'
  );
  assert(
    content.includes('startsWith') && content.includes('AGENTS_DIR'),
    'Path traversal protection missing'
  );
});

/**
 * Test 24: Batch entry validation implemented
 */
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

test('Batch creates a profile-only agent with governance fields and no attribution footer', () => {
  runBatch([
    {
      name: 'profile-only-agent',
      title: 'Profile Only Agent',
      description: 'A profile-only agent.',
      profileOnly: true,
      tools: ['Read', 'Grep'],
    },
  ]);

  const content = readGeneratedProfile('profile-only-agent');
  const frontmatter = parseFrontmatter(content);
  assertProfileContract(frontmatter, {
    name: 'profile-only-agent',
    title: 'Profile Only Agent',
    description: 'A profile-only agent.',
  });
  assert(
    JSON.stringify(frontmatter.tools) === JSON.stringify(['Read', 'Grep']),
    'Tools were not normalised'
  );
  assert(!content.includes('Generated with'), 'Generated attribution footer is forbidden');
  assert(
    !fs.existsSync(path.join(TEST_AGENTS_DIR, 'profile-only-agent')),
    'Profile-only mode created an implementation folder'
  );
  assert(!frontmatter.implementation, 'Profile-only mode emitted implementation metadata');
  assertGeneratedProfileValidates();
});

test('Batch rejects the CLI profile-only flag before creating any agent files', () => {
  prepareTestRepository();
  const batchPath = path.join(TEST_ROOT, 'agents.json');
  fs.writeFileSync(
    batchPath,
    JSON.stringify([
      {
        name: 'batch-profile-agent',
        description: 'Must not create files when batch mode conflicts with profile-only mode.',
      },
    ]),
    'utf-8'
  );

  let error;
  try {
    execFileSync(process.execPath, [TEST_SCRIPT, '--batch', batchPath, '--profile-only'], {
      cwd: TEST_ROOT,
      encoding: 'utf-8',
    });
  } catch (caughtError) {
    error = caughtError;
  }

  assert(error, 'Conflicting batch and profile-only options were accepted');
  const output = `${error.stdout || ''}${error.stderr || ''}`;
  assert(
    output.includes('--batch cannot be combined with --profile-only'),
    'Conflicting options error was not reported'
  );
  assert(
    !fs.existsSync(path.join(TEST_AGENTS_DIR, 'batch-profile-agent.agent.md')),
    'Profile was created for conflicting options'
  );
  assert(
    !fs.existsSync(path.join(TEST_AGENTS_DIR, 'batch-profile-agent')),
    'Implementation directory was created for conflicting options'
  );
});

test('Batch keeps the complex-agent default and creates implementation support', () => {
  runBatch([
    {
      name: 'complex-agent',
      title: 'Complex Agent',
      description: 'An agent with implementation files.',
    },
  ]);

  const content = readGeneratedProfile('complex-agent');
  const frontmatter = parseFrontmatter(content);
  assertProfileContract(frontmatter, {
    name: 'complex-agent',
    title: 'Complex Agent',
    description: 'An agent with implementation files.',
  });
  assert(
    frontmatter.implementation === 'agents/complex-agent/',
    'Implementation metadata is missing'
  );
  assert(
    content.includes('[SKILL.md](./complex-agent/SKILL.md)'),
    'Ordinary entry-point link changed'
  );
  assert(
    content.includes('[README.md](./complex-agent/README.md)'),
    'Ordinary related link changed'
  );
  assert(
    fs.existsSync(path.join(TEST_AGENTS_DIR, 'complex-agent', 'README.md')),
    'Implementation README is missing'
  );
  const skillPath = path.join(TEST_AGENTS_DIR, 'complex-agent', 'SKILL.md');
  assert(fs.existsSync(skillPath), 'Implementation skill entry is missing');
  const skillFrontmatter = parseFrontmatter(fs.readFileSync(skillPath, 'utf-8'));
  assert(skillFrontmatter.name === 'complex-agent', 'Implementation skill name is invalid');
  assert(
    skillFrontmatter.description === 'An agent with implementation files.',
    'Implementation skill description is invalid'
  );
  assertGeneratedProfileValidates();
});

test('Batch escapes frontmatter values while retaining raw title and purpose text in the body', () => {
  const title = 'Escaping "Quoted" \\ Agent';
  const description = 'Handles "quoted" values and \\ paths.';
  const purpose = 'Preserves "quoted" purpose and \\ paths literally.';
  runBatch([
    {
      name: 'escaping-agent',
      title,
      description,
      purpose,
      profileOnly: true,
    },
  ]);

  const content = readGeneratedProfile('escaping-agent');
  const frontmatter = parseFrontmatter(content);
  assert(frontmatter.title === title, 'YAML escaping changed the title');
  assert(frontmatter.description === description, 'YAML escaping changed the description');
  assert(content.includes(`# ${title}\n`), 'Markdown heading was YAML-escaped');
  assert(content.includes(`## Purpose\n\n${purpose}\n`), 'Markdown purpose was YAML-escaped');
});

test('Batch treats placeholder-like descriptions and dollar sequences literally', () => {
  const description = 'Handles {{TOOLS}}, {{NAME}}, $$ and $& literally.';
  const tools = ['Read', 'Grep'];
  runBatch([
    {
      name: 'literal-description-agent',
      title: 'Literal Description Agent',
      description,
      tools,
      profileOnly: true,
    },
  ]);

  const content = readGeneratedProfile('literal-description-agent');
  const frontmatter = parseFrontmatter(content);
  assert(frontmatter.description === description, 'YAML escaping changed the description');
  assert(
    JSON.stringify(frontmatter.tools) === JSON.stringify(tools),
    'Description replacement changed the tools list'
  );
  assertGeneratedProfileValidates();
});

test('Batch rejects implementation paths outside agents/', () => {
  let error;
  try {
    runBatch([
      {
        name: 'traversal-agent',
        description: 'Must not escape the agents directory.',
        implementation: '../outside/',
      },
    ]);
  } catch (caughtError) {
    error = caughtError;
  }

  assert(error, 'Path traversal was accepted');
  const output = `${error.stdout || ''}${error.stderr || ''}`;
  assert(
    output.includes('implementation path outside agents directory'),
    'Path traversal error was not reported'
  );
  assert(!fs.existsSync(path.join(TEST_ROOT, 'outside')), 'Outside directory was created');
  assert(
    !fs.existsSync(path.join(TEST_AGENTS_DIR, 'traversal-agent.agent.md')),
    'Profile was created for a rejected traversal path'
  );
});

test('Batch URL-encodes quoted Markdown links while keeping implementation metadata raw', () => {
  const implementation = 'agents/quoted-"implementation"/';
  runBatch([
    {
      name: 'quoted-implementation-agent',
      title: 'Quoted Implementation Agent',
      description: 'An agent with a quoted implementation path.',
      implementation,
    },
  ]);

  const content = readGeneratedProfile('quoted-implementation-agent');
  const frontmatter = parseFrontmatter(content);
  assert(
    frontmatter.implementation === implementation,
    'YAML escaping changed the implementation path'
  );
  assert(
    content.includes(`- **Folder:** \`${implementation}\``),
    'Markdown folder reference was YAML-escaped'
  );
  assert(
    content.includes('[SKILL.md](./quoted-%22implementation%22/SKILL.md)'),
    'Markdown entry-point quote was not URL-encoded'
  );
  assert(
    content.includes('[README.md](./quoted-%22implementation%22/README.md)'),
    'Markdown related-link quote was not URL-encoded'
  );
  assertGeneratedProfileValidates();
});

test('Batch URL-encodes spaces, fragments, queries and parentheses per Markdown path segment', () => {
  const implementation = 'agents/space folder/#section?query=1/(draft)/';
  runBatch([
    {
      name: 'encoded-implementation-agent',
      title: 'Encoded Implementation Agent',
      description: 'An agent with reserved characters in its implementation path.',
      implementation,
    },
  ]);

  const content = readGeneratedProfile('encoded-implementation-agent');
  const frontmatter = parseFrontmatter(content);
  assert(
    frontmatter.implementation === implementation,
    'URL encoding changed the implementation metadata'
  );
  assert(
    content.includes(`- **Folder:** \`${implementation}\``),
    'URL encoding changed the raw folder reference'
  );
  assert(
    content.includes('[SKILL.md](./space%20folder/%23section%3Fquery%3D1/%28draft%29/SKILL.md)'),
    'Markdown entry-point path was not encoded segment by segment'
  );
  assert(
    content.includes('[README.md](./space%20folder/%23section%3Fquery%3D1/%28draft%29/README.md)'),
    'Markdown related-link path was not encoded segment by segment'
  );
  assertGeneratedProfileValidates();
});

test('Batch preserves dollar replacement sequences in tool names', () => {
  const tools = ['search/$$', 'search/$&'];
  runBatch([
    {
      name: 'literal-tools-agent',
      title: 'Literal Tools Agent',
      description: 'An agent with literal dollar sequences in tool names.',
      tools,
      profileOnly: true,
    },
  ]);

  const frontmatter = parseFrontmatter(readGeneratedProfile('literal-tools-agent'));
  assert(
    JSON.stringify(frontmatter.tools) === JSON.stringify(tools),
    'Template replacement expanded dollar sequences in tool names'
  );
});

test('Batch falls back to the agent name for a blank explicit title', () => {
  runBatch([
    {
      name: 'blank-title-agent',
      title: '   ',
      description: 'An agent whose explicit title is blank.',
      profileOnly: true,
    },
  ]);

  const content = readGeneratedProfile('blank-title-agent');
  const frontmatter = parseFrontmatter(content);
  assertProfileContract(frontmatter, {
    name: 'blank-title-agent',
    title: 'blank-title-agent',
    description: 'An agent whose explicit title is blank.',
  });
  assert(!content.includes('title: ""'), 'Blank title emitted an empty YAML scalar');
});

test('Interactive tools input starts unset so an empty answer remains optional', () => {
  const content = fs.readFileSync(CREATE_AGENT_SCRIPT, 'utf-8');
  assert(
    /let toolsInput = null;\s*while \(toolsInput === null\)/.test(content),
    'Interactive tools input must start unset and enter the prompt loop'
  );
  assert(
    /prompt\('Tools \(comma-separated, optional\)', '', validateTools\)/.test(content),
    'The tools prompt must continue accepting an empty answer'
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
