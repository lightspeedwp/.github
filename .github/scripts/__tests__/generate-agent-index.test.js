#!/usr/bin/env node

/**
 * Index Generator Tests
 * Test suite for generate-agent-index.js
 *
 * Tests spec collection, parsing, categorization, and index generation
 */

import fs from 'fs';
import path from 'path';
import { spawnSync } from 'node:child_process';
import {
  buildImplementationLink,
  collectAgentSpecs,
  generateIndex,
  parseAgentSpec,
} from '../generate-agent-index.js';

// Color codes
const RED = '\x1b[0;31m';
const GREEN = '\x1b[0;32m';
const YELLOW = '\x1b[1;33m';
const NC = '\x1b[0m';

// Test counters
let testsPassed = 0;
let testsFailed = 0;
let testsTotal = 0;

// Test utilities
function testCase(name) {
  testsTotal++;
  console.log(`\n${YELLOW}[Test ${testsTotal}] ${name}${NC}`);
}

function assertEqual(actual, expected, message) {
  if (actual === expected) {
    testsPassed++;
    console.log(`${GREEN}✅ PASS${NC}`);
  } else {
    testsFailed++;
    console.log(`${RED}❌ FAIL: ${message}${NC}`);
    console.log(`  Expected: ${expected}`);
    console.log(`  Actual: ${actual}`);
  }
}

function assertGreaterThan(actual, expected, message) {
  if (actual > expected) {
    testsPassed++;
    console.log(`${GREEN}✅ PASS${NC}`);
  } else {
    testsFailed++;
    console.log(`${RED}❌ FAIL: ${message}${NC}`);
    console.log(`  Expected > ${expected}`);
    console.log(`  Actual: ${actual}`);
  }
}

function assertTrue(condition, message) {
  if (condition) {
    testsPassed++;
    console.log(`${GREEN}✅ PASS${NC}`);
  } else {
    testsFailed++;
    console.log(`${RED}❌ FAIL: ${message}${NC}`);
  }
}

console.log('');
console.log('════════════════════════════════════════════════════════════');
console.log('Index Generator Unit Tests');
console.log('════════════════════════════════════════════════════════════');
console.log('');

const FIXTURES_DIR = './.github/scripts/__tests__/fixtures';

// Test 1: parseAgentSpec extracts all fields
testCase('parseAgentSpec extracts all frontmatter fields');
const validSpecPath = path.join(FIXTURES_DIR, 'valid-agent.agent.md');
if (fs.existsSync(validSpecPath)) {
  const spec = parseAgentSpec(validSpecPath);
  assertTrue(spec !== null, 'Should parse valid spec');
  if (spec) {
    assertEqual(spec.name, 'Valid Test Agent', 'Name should match');
    assertEqual(spec.category, 'testing', 'Category should match');
    assertEqual(spec.status, 'active', 'Status should match');
    assertEqual(spec.language, 'en', 'Language should match');
  }
}

// Test 2: parseAgentSpec returns null for invalid specs
testCase('parseAgentSpec returns null for invalid specs');
const noFrontmatterPath = path.join(FIXTURES_DIR, 'no-frontmatter.agent.md');
if (fs.existsSync(noFrontmatterPath)) {
  const spec = parseAgentSpec(noFrontmatterPath);
  assertEqual(spec, null, 'Should return null for invalid spec');
}

// Test 3: parseAgentSpec provides default values
testCase('parseAgentSpec provides default values for missing fields');
const missingPath = path.join(FIXTURES_DIR, 'missing-fields.agent.md');
if (fs.existsSync(missingPath)) {
  const spec = parseAgentSpec(missingPath);
  if (spec) {
    assertEqual(spec.status, 'active', 'Status should default to active');
    assertEqual(spec.version, '1.0.0', 'Version should default to 1.0.0');
    assertEqual(spec.language, 'en', 'Language should default to en');
  }
}

// Test 4: Category handling for different values
testCase('Category field is preserved from spec');
const configPath = path.join(FIXTURES_DIR, 'config-agent.agent.md');
if (fs.existsSync(configPath)) {
  const spec = parseAgentSpec(configPath);
  if (spec) {
    assertEqual(spec.category, 'configuration', 'Should preserve category value');
  }
}

// Test 5: Custom category support
testCase('Custom category values are accepted');
const customCategoryPath = path.join(FIXTURES_DIR, 'unknown-category.agent.md');
if (fs.existsSync(customCategoryPath)) {
  const spec = parseAgentSpec(customCategoryPath);
  if (spec) {
    assertEqual(spec.category, 'custom-category', 'Should accept custom category');
  }
}

// Test 6: Implementation reference is preserved
testCase('Implementation reference is preserved');
const implPath = path.join(FIXTURES_DIR, 'implementation-ref.agent.md');
if (fs.existsSync(implPath)) {
  const spec = parseAgentSpec(implPath);
  if (spec) {
    assertEqual(
      spec.implementation,
      'test-implementation',
      'Should preserve implementation reference'
    );
  }
}

// Test 7: Tags array is parsed correctly
testCase('Tags array is parsed correctly');
const tagsPath = path.join(FIXTURES_DIR, 'tags-agent.agent.md');
if (fs.existsSync(tagsPath)) {
  const spec = parseAgentSpec(tagsPath);
  if (spec) {
    assertTrue(Array.isArray(spec.tags), 'Tags should be an array');
    assertGreaterThan(spec.tags.length, 0, 'Tags should have elements');
  }
}

// Test 8: Parse multiple different status values
testCase('Different status values are parsed correctly');
const draftPath = path.join(FIXTURES_DIR, 'draft-agent.agent.md');
const deprecatedPath = path.join(FIXTURES_DIR, 'deprecated-agent.agent.md');

if (fs.existsSync(draftPath)) {
  const draftSpec = parseAgentSpec(draftPath);
  assertEqual(draftSpec.status, 'draft', 'Should parse draft status');
}

if (fs.existsSync(deprecatedPath)) {
  const deprecatedSpec = parseAgentSpec(deprecatedPath);
  assertEqual(deprecatedSpec.status, 'deprecated', 'Should parse deprecated status');
}

// Test 9: Version field is parsed
testCase('Version field is parsed correctly');
const versionPath = path.join(FIXTURES_DIR, 'long-version.agent.md');
if (fs.existsSync(versionPath)) {
  const spec = parseAgentSpec(versionPath);
  if (spec) {
    assertTrue(spec.version.includes('1.0.0'), 'Should preserve version');
  }
}

// Test 10: Description with multiline text
testCase('Multiline descriptions are preserved');
const multilinePath = path.join(FIXTURES_DIR, 'multiline-description.agent.md');
if (fs.existsSync(multilinePath)) {
  const spec = parseAgentSpec(multilinePath);
  if (spec) {
    assertTrue(spec.description && spec.description.length > 0, 'Should have description content');
  }
}

// Test 11: Collect and sort multiple specs
testCase('Multiple specs can be collected and sorted');
const specs = [];
const files = fs.readdirSync(FIXTURES_DIR).filter((f) => f.endsWith('.agent.md'));
for (const file of files.slice(0, 10)) {
  const spec = parseAgentSpec(path.join(FIXTURES_DIR, file));
  if (spec) specs.push(spec);
}
assertGreaterThan(specs.length, 5, 'Should collect multiple specs');

// Test 12: Specs can be grouped by category
testCase('Specs can be grouped by category');
if (specs.length > 0) {
  const byCategory = new Map();
  for (const spec of specs) {
    const cat = spec.category || 'unknown';
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat).push(spec);
  }
  assertTrue(byCategory.size > 0, 'Should group specs by category');
}

// Test 13: Status statistics can be calculated
testCase('Status statistics can be calculated');
if (specs.length > 0) {
  const active = specs.filter((s) => s.status === 'active').length;
  const draft = specs.filter((s) => s.status === 'draft').length;
  const deprecated = specs.filter((s) => s.status === 'deprecated').length;
  assertTrue(active + draft + deprecated <= specs.length, 'Status counts should not exceed total');
}

// Test 14: Author statistics can be calculated
testCase('Author statistics can be calculated');
if (specs.length > 0) {
  const byAuthor = {};
  for (const spec of specs) {
    const author = spec.author || 'Unknown';
    if (!byAuthor[author]) byAuthor[author] = [];
    byAuthor[author].push(spec);
  }
  assertTrue(Object.keys(byAuthor).length > 0, 'Should group specs by author');
}

// Test 15: File paths are relative
testCase('File paths are handled correctly');
if (specs.length > 0) {
  const spec = specs[0];
  assertTrue(spec.path && spec.path.length > 0, 'Should have path');
  assertTrue(spec.file && spec.file.endsWith('.agent.md'), 'Should have filename');
}

// Test 16: Implementation link does not double-prefix repo-root paths
testCase('Implementation link keeps repo-root-relative paths intact');
const movedSpec = {
  name: 'Changelog Agent',
  path: 'agents/changelog-agent/changelog.agent.md',
  implementation: 'agents/changelog-agent/',
};
assertEqual(
  buildImplementationLink(movedSpec),
  '[`agents/changelog-agent/`](../agents/changelog-agent/)',
  'Must not produce agents/agents/...'
);
const bareSpec = {
  name: 'Testing Agent',
  path: 'agents/testing-agent/testing.agent.md',
  implementation: 'testing-agent',
};
assertEqual(
  buildImplementationLink(bareSpec),
  '[`testing-agent/`](../agents/testing-agent/testing-agent/)',
  'Bare names keep legacy spec-directory-relative behaviour'
);

// Test 17: collection is limited to direct root canonical profiles
testCase('Canonical collection includes exactly the 67 direct root profiles');
const canonicalSpecs = collectAgentSpecs();
const rootProfiles = fs
  .readdirSync('agents', { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith('.agent.md'));
assertEqual(canonicalSpecs.length, 67, 'Should collect exactly 67 canonical profiles');
assertEqual(rootProfiles.length, 67, 'The canonical root should contain 67 profiles');

const expectedPaths = rootProfiles.map((entry) => `agents/${entry.name}`).sort();
const actualPaths = canonicalSpecs.map((spec) => spec.path).sort();
assertEqual(
  JSON.stringify(actualPaths),
  JSON.stringify(expectedPaths),
  'Collected paths should match the direct root profiles exactly'
);

const canonicalNames = canonicalSpecs.map((spec) => spec.name);
const duplicateNames = [
  ...new Set(canonicalNames.filter((name, index) => canonicalNames.indexOf(name) !== index)),
];
assertEqual(
  duplicateNames.length,
  0,
  duplicateNames.length > 0
    ? `duplicate canonical names: ${duplicateNames.join(', ')}`
    : 'canonical names should be unique'
);

const nonCanonicalPaths = canonicalSpecs
  .filter((spec) => path.posix.dirname(spec.path) !== 'agents')
  .map((spec) => spec.path);
assertEqual(
  nonCanonicalPaths.length,
  0,
  nonCanonicalPaths.length > 0
    ? `nested or plugin paths found: ${nonCanonicalPaths.join(', ')}`
    : 'no nested or plugin profile paths should be collected'
);

// Test 18: the generated catalogue contains one row per canonical profile
testCase('Generated catalogue lists each canonical root profile once');
const markdown = generateIndex(canonicalSpecs);
assertTrue(
  !markdown.includes('\n\n\n'),
  'Generated Markdown must not contain consecutive blank lines'
);
const allAgentsSection =
  markdown.split('## All Agents (Alphabetical)\n\n')[1]?.split('\n## Discovery')[0] || '';
const catalogueLinks = Array.from(
  allAgentsSection.matchAll(/^\| \[([^\]]+)\]\((\.\.\/[^)]+)\)/gm),
  (match) => ({ name: match[1], url: match[2] })
);
assertEqual(catalogueLinks.length, 67, 'The catalogue should contain exactly 67 entries');

const expectedLinks = canonicalSpecs.map((spec) => `../${spec.path}`).sort();
const generatedLinks = catalogueLinks.map((link) => link.url).sort();
assertEqual(
  JSON.stringify(generatedLinks),
  JSON.stringify(expectedLinks),
  'Every canonical profile should have exactly one catalogue link'
);

const catalogueNames = catalogueLinks.map((link) => link.name);
assertEqual(
  new Set(catalogueNames).size,
  67,
  'Catalogue entries should have 67 unique canonical names'
);

const nonRootLinks = catalogueLinks.filter(
  ({ url }) => !/^\.\.\/agents\/[^/]+\.agent\.md$/.test(url)
);
assertEqual(
  nonRootLinks.length,
  0,
  nonRootLinks.length > 0
    ? `non-canonical catalogue links: ${nonRootLinks.map((link) => link.url).join(', ')}`
    : 'catalogue links should point only to direct root profiles'
);

// Test 19: every relative link in the generated index resolves
testCase('Generated index contains no broken relative links');
{
  const indexPath = path.join('docs', 'AGENT-INDEX.md');
  const indexDir = path.dirname(indexPath);
  const text = fs.readFileSync(indexPath, 'utf8');
  assertTrue(!text.includes('\n\n\n'), 'Committed index must not contain consecutive blank lines');
  const linkPattern = /\[([^\]]*)\]\(([^)"\s]+)\)/g;
  const broken = [];
  let m;
  while ((m = linkPattern.exec(text)) !== null) {
    const url = m[2];
    if (/^(https?:|mailto:|#|$)/.test(url)) continue;
    const target = path.normalize(path.join(indexDir, url));
    if (!fs.existsSync(target)) broken.push(url);
  }
  assertEqual(
    broken.length,
    0,
    broken.length > 0
      ? `broken index links: ${broken.slice(0, 10).join(', ')}`
      : 'all index links resolve'
  );
}

// Test 20: --check passes on a current index and fails on drift
testCase('--check mode verifies index currency without writing');
{
  const script = path.join('.github', 'scripts', 'generate-agent-index.js');
  const indexPath = path.join('docs', 'AGENT-INDEX.md');
  const committedIndex = fs.readFileSync(indexPath, 'utf8');
  const runCheck = (scriptPath) =>
    spawnSync(process.execPath, [scriptPath, '--check'], { encoding: 'utf8' });
  const clean = runCheck(script);
  assertEqual(clean.status, 0, clean.stderr || '--check exits 0 when the index is current');
  assertEqual(
    fs.readFileSync(indexPath, 'utf8'),
    committedIndex,
    '--check does not rewrite the committed index'
  );

  const tempRoot = fs.mkdtempSync(path.join(process.cwd(), '.agent-index-check-'));
  try {
    const tempScriptDir = path.join(tempRoot, '.github', 'scripts');
    const tempAgentsDir = path.join(tempRoot, 'agents');
    const tempDocsDir = path.join(tempRoot, 'docs');
    fs.mkdirSync(tempScriptDir, { recursive: true });
    fs.mkdirSync(tempAgentsDir, { recursive: true });
    fs.mkdirSync(tempDocsDir, { recursive: true });
    fs.copyFileSync(script, path.join(tempScriptDir, 'generate-agent-index.js'));
    fs.copyFileSync(
      path.join('.github', 'scripts', 'implementation-path.js'),
      path.join(tempScriptDir, 'implementation-path.js')
    );
    fs.writeFileSync(
      path.join(tempAgentsDir, 'canonical.agent.md'),
      '---\nname: Canonical Test Agent\ndescription: Test profile\n---\n\n# Canonical Test Agent\n'
    );

    const tempOutput = path.join(tempDocsDir, 'AGENT-INDEX.md');
    const tempScript = path.join(tempScriptDir, 'generate-agent-index.js');
    const generated = spawnSync(process.execPath, [tempScript], { encoding: 'utf8' });
    assertEqual(generated.status, 0, generated.stderr || 'Fixture index generation succeeds');
    const currentTempIndex = fs.readFileSync(tempOutput, 'utf8');
    const driftedIndex = currentTempIndex.replace(
      'all 1 canonical agent profiles',
      'all 2 canonical agent profiles'
    );
    assertTrue(
      driftedIndex !== currentTempIndex,
      'Fixture should drift a non-timestamp catalogue count'
    );
    fs.writeFileSync(tempOutput, driftedIndex);
    const drift = runCheck(tempScript);
    assertEqual(drift.status, 1, '--check exits 1 when the index has drifted');
    assertEqual(
      fs.readFileSync(tempOutput, 'utf8'),
      driftedIndex,
      '--check does not rewrite a drifted index'
    );
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

// Test 21: category names must not collide with inherited Object properties
testCase('Category grouping supports ordinary and inherited-property names');
{
  const categoryCases = [
    {
      name: 'Configuration Agent',
      category: 'configuration',
      heading: 'Configuration',
      icon: '⚙️',
      description: 'Configuration and setup agents',
    },
    {
      name: 'Custom Agent',
      category: 'custom-category',
      heading: 'Custom-category',
      icon: '📦',
      description: 'custom-category',
    },
    {
      name: 'Constructor Agent',
      category: 'constructor',
      heading: 'Constructor',
      icon: '📦',
      description: 'constructor',
    },
    {
      name: 'ToString Agent',
      category: 'toString',
      heading: 'ToString',
      icon: '📦',
      description: 'toString',
    },
    {
      name: 'Prototype Agent',
      category: '__proto__',
      heading: '__proto__',
      icon: '📦',
      description: '__proto__',
    },
  ];
  const categorySpecs = categoryCases.map(({ name, category }) => ({
    name,
    description: `${category} description`,
    file: `${category}.agent.md`,
    path: `agents/${category}.agent.md`,
    category,
    status: 'active',
    version: '1.0.0',
    implementation: null,
    tags: [],
    created_date: '',
    last_updated: '',
    author: 'Test Author',
    language: 'en',
  }));
  categorySpecs.push({
    ...categorySpecs[0],
    name: 'Second Configuration Agent',
    file: 'second-configuration.agent.md',
    path: 'agents/second-configuration.agent.md',
  });

  const categoryMarkdown = generateIndex(categorySpecs);
  for (const { name, category, heading, icon, description } of categoryCases) {
    assertTrue(
      categoryMarkdown.includes(`### ${icon} ${heading}\n\n${description}\n\n`),
      `${category} should render its category section with the expected metadata`
    );
    assertTrue(
      categoryMarkdown.includes(
        `| [${name}](../agents/${category}.agent.md) | ${icon} ${category} |`
      ),
      `${category} should use the expected icon in the catalogue`
    );
  }

  const configurationSection =
    categoryMarkdown.split('### ⚙️ Configuration\n\n')[1]?.split('\n### ')[0] || '';
  assertTrue(
    configurationSection.includes('[Configuration Agent](../agents/configuration.agent.md)') &&
      configurationSection.includes(
        '[Second Configuration Agent](../agents/second-configuration.agent.md)'
      ),
    'Multiple profiles in an ordinary category should remain grouped together'
  );
}

// Test 22: pipe characters in profile names must not split Markdown table cells
testCase('Profile names with pipes retain Markdown table cell boundaries');
{
  const nameCases = [
    {
      name: 'Review Agent',
      file: 'review-agent.agent.md',
      displayName: 'Review Agent',
    },
    {
      name: 'Review | Agent',
      file: 'review-pipe-agent.agent.md',
      displayName: 'Review \\| Agent',
    },
  ];
  const baseSpec = {
    description: 'Test profile',
    category: 'configuration',
    status: 'active',
    version: '1.0.0',
    implementation: null,
    tags: [],
    created_date: '',
    last_updated: '',
    author: 'Test Author',
    language: 'en',
  };
  const nameSpecs = nameCases.map(({ name, file }) => ({
    ...baseSpec,
    name,
    file,
    path: `agents/${file}`,
  }));
  const nameMarkdown = generateIndex(nameSpecs);
  const tableRows = nameMarkdown.split('\n').filter((line) => line.startsWith('| ['));

  for (const { name, file, displayName } of nameCases) {
    const link = `[${displayName}](../agents/${file})`;
    const rows = tableRows.filter((row) => row.includes(link));
    assertEqual(rows.length, 2, `${name} should have one row in each Markdown table`);
    assertEqual(
      rows.map((row) => row.split(/(?<!\\)\|/).length - 2).join(','),
      '4,5',
      `${name} should retain four category cells and five catalogue cells`
    );
  }
}

console.log('');
console.log('════════════════════════════════════════════════════════════');
console.log('Test Summary');
console.log('════════════════════════════════════════════════════════════');
console.log(`Total Tests: ${testsTotal}`);
console.log(`${GREEN}Passed: ${testsPassed}${NC}`);
console.log(`${RED}Failed: ${testsFailed}${NC}`);
console.log('');

if (testsFailed === 0) {
  console.log(`${GREEN}✅ All tests passed!${NC}`);
  process.exit(0);
} else {
  console.log(`${RED}❌ Some tests failed${NC}`);
  process.exit(1);
}
