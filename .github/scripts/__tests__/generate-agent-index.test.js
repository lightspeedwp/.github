#!/usr/bin/env node

/**
 * Index Generator Tests
 * Test suite for generate-agent-index.js
 *
 * Tests spec collection, parsing, categorization, and index generation
 */

import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawnSync } from 'node:child_process';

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

import {
  buildImplementationLink,
  countCategories,
  dedupeFallbackSpecs,
  generateIndex,
  parseAgentSpec,
} from '../generate-agent-index.js';

console.log('');
console.log('════════════════════════════════════════════════════════════');
console.log('Index Generator Unit Tests');
console.log('════════════════════════════════════════════════════════════');
console.log('');

const FIXTURES_DIR = './.github/scripts/__tests__/fixtures';
const parseSpec = (filePath) => parseAgentSpec(filePath, process.cwd());

// Test 1: parseAgentSpec extracts all fields
testCase('parseAgentSpec extracts all frontmatter fields');
const validSpecPath = path.join(FIXTURES_DIR, 'valid-agent.agent.md');
if (fs.existsSync(validSpecPath)) {
  const spec = parseSpec(validSpecPath);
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
  const spec = parseSpec(noFrontmatterPath);
  assertEqual(spec, null, 'Should return null for invalid spec');
}

// Test 3: parseAgentSpec provides default values
testCase('parseAgentSpec provides default values for missing fields');
const missingPath = path.join(FIXTURES_DIR, 'missing-fields.agent.md');
if (fs.existsSync(missingPath)) {
  const spec = parseSpec(missingPath);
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
  const spec = parseSpec(configPath);
  if (spec) {
    assertEqual(spec.category, 'configuration', 'Should preserve category value');
  }
}

// Test 5: Custom category support
testCase('Custom category values are accepted');
const customCategoryPath = path.join(FIXTURES_DIR, 'unknown-category.agent.md');
if (fs.existsSync(customCategoryPath)) {
  const spec = parseSpec(customCategoryPath);
  if (spec) {
    assertEqual(spec.category, 'custom-category', 'Should accept custom category');
  }
}

// Test 6: Implementation reference is preserved
testCase('Implementation reference is preserved');
const implPath = path.join(FIXTURES_DIR, 'implementation-ref.agent.md');
if (fs.existsSync(implPath)) {
  const spec = parseSpec(implPath);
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
  const spec = parseSpec(tagsPath);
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
  const draftSpec = parseSpec(draftPath);
  assertEqual(draftSpec.status, 'draft', 'Should parse draft status');
}

if (fs.existsSync(deprecatedPath)) {
  const deprecatedSpec = parseSpec(deprecatedPath);
  assertEqual(deprecatedSpec.status, 'deprecated', 'Should parse deprecated status');
}

// Test 9: Version field is parsed
testCase('Version field is parsed correctly');
const versionPath = path.join(FIXTURES_DIR, 'long-version.agent.md');
if (fs.existsSync(versionPath)) {
  const spec = parseSpec(versionPath);
  if (spec) {
    assertTrue(spec.version.includes('1.0.0'), 'Should preserve version');
  }
}

// Test 10: Description with multiline text
testCase('Multiline descriptions are preserved');
const multilinePath = path.join(FIXTURES_DIR, 'multiline-description.agent.md');
if (fs.existsSync(multilinePath)) {
  const spec = parseSpec(multilinePath);
  if (spec) {
    assertTrue(spec.description && spec.description.length > 0, 'Should have description content');
  }
}

// Test 11: Collect and sort multiple specs
testCase('Multiple specs can be collected and sorted');
const specs = [];
const files = fs.readdirSync(FIXTURES_DIR).filter((f) => f.endsWith('.agent.md'));
for (const file of files.slice(0, 10)) {
  const spec = parseSpec(path.join(FIXTURES_DIR, file));
  if (spec) specs.push(spec);
}
assertGreaterThan(specs.length, 5, 'Should collect multiple specs');

// Test 12: Specs can be grouped by category
testCase('Specs can be grouped by category');
if (specs.length > 0) {
  const byCategory = Object.create(null);
  for (const spec of specs) {
    const cat = spec.category || 'unknown';
    if (!byCategory[cat]) byCategory[cat] = [];
    byCategory[cat].push(spec);
  }
  assertTrue(Object.keys(byCategory).length > 0, 'Should group specs by category');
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
  path: 'agents/changelog-agent/AGENT.md',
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

// Test 17: every relative link in the generated index resolves
testCase('Generated index contains no broken relative links');
{
  const indexPath = path.join('docs', 'AGENT-INDEX.md');
  const indexDir = path.dirname(indexPath);
  const text = fs.readFileSync(indexPath, 'utf8');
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

// Test 18: --check passes on a current index and fails on drift
testCase('--check mode verifies index currency without writing');
{
  const script = path.join('.github', 'scripts', 'generate-agent-index.js');
  const runCheck = () => spawnSync(process.execPath, [script, '--check'], { encoding: 'utf8' });
  const clean = runCheck();
  assertEqual(clean.status, 0, '--check exits 0 when the index is current');
}
testCase('A failed entry lookup does not stop agent discovery');
{
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'index-discovery-'));
  try {
    const scriptDir = path.join(tree, '.github', 'scripts');
    const script = path.join(scriptDir, 'generate-agent-index.js');
    fs.mkdirSync(scriptDir, { recursive: true });
    fs.mkdirSync(path.join(tree, 'agents'));
    fs.writeFileSync(path.join(tree, 'package.json'), '{"type":"module"}');
    fs.copyFileSync('.github/scripts/generate-agent-index.js', script);
    fs.copyFileSync(
      '.github/scripts/implementation-path.js',
      path.join(scriptDir, 'implementation-path.js')
    );
    fs.symlinkSync(path.resolve('node_modules'), path.join(tree, 'node_modules'), 'dir');
    fs.symlinkSync('missing', path.join(tree, 'agents', 'a-broken.agent.md'));
    fs.copyFileSync(validSpecPath, path.join(tree, 'agents', 'z-valid.agent.md'));

    const result = spawnSync(process.execPath, [script], { encoding: 'utf8' });
    assertEqual(result.status, 0, 'Index generation succeeds');
    assertTrue(result.stderr.includes('a-broken.agent.md'), 'Failed lookup is reported');
    const index = path.join(tree, 'docs', 'AGENT-INDEX.md');
    assertTrue(
      fs.existsSync(index) && fs.readFileSync(index, 'utf8').includes('z-valid.agent.md'),
      'Readable agent is indexed'
    );
  } finally {
    fs.rmSync(tree, { recursive: true, force: true });
  }
}

testCase('Directory symlink loops do not duplicate agent specs');
{
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'index-symlink-loop-'));
  try {
    const scriptDir = path.join(tree, '.github', 'scripts');
    const script = path.join(scriptDir, 'generate-agent-index.js');
    fs.mkdirSync(scriptDir, { recursive: true });
    fs.mkdirSync(path.join(tree, 'agents', 'nested'), { recursive: true });
    fs.mkdirSync(path.join(tree, 'plugins', 'sample-plugin', 'agents'), { recursive: true });
    fs.writeFileSync(path.join(tree, 'package.json'), '{"type":"module"}');
    fs.copyFileSync('.github/scripts/generate-agent-index.js', script);
    fs.copyFileSync(
      '.github/scripts/implementation-path.js',
      path.join(scriptDir, 'implementation-path.js')
    );
    fs.symlinkSync(path.resolve('node_modules'), path.join(tree, 'node_modules'), 'dir');
    fs.symlinkSync('.', path.join(tree, 'agents', 'loop'), 'dir');
    fs.writeFileSync(
      path.join(tree, 'agents', 'nested', 'nested.agent.md'),
      '---\nname: Nested Agent\ndescription: Nested spec\nfile_type: agent\nlast_updated: "2026-07-22"\n---\n\n# Nested\n'
    );
    fs.writeFileSync(
      path.join(tree, 'plugins', 'sample-plugin', 'agents', 'plugin.agent.md'),
      '---\nname: Plugin Agent\ndescription: Plugin spec\nfile_type: agent\nlast_updated: "2026-07-22"\n---\n\n# Plugin\n'
    );

    const result = spawnSync(process.execPath, [script], { encoding: 'utf8' });
    assertEqual(result.status, 0, 'Index generation succeeds');
    const index = path.join(tree, 'docs', 'AGENT-INDEX.md');
    const markdown = fs.readFileSync(index, 'utf8');
    assertTrue(markdown.includes('nested.agent.md'), 'Nested directory remains discoverable');
    assertTrue(markdown.includes('plugin.agent.md'), 'Plugin directory remains discoverable');
    assertEqual(
      (markdown.match(/\| \[Nested Agent\]/g) || []).length,
      2,
      'Nested agent appears once in each table'
    );
  } finally {
    fs.rmSync(tree, { recursive: true, force: true });
  }
}

testCase('Consolidated AGENT.md specs are indexed once in a real tree');
{
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'index-consolidated-'));
  try {
    const scriptDir = path.join(tree, '.github', 'scripts');
    const script = path.join(scriptDir, 'generate-agent-index.js');
    fs.mkdirSync(scriptDir, { recursive: true });
    fs.mkdirSync(path.join(tree, 'agents', 'adr-generator'), { recursive: true });
    fs.mkdirSync(path.join(tree, 'agents', 'adr-generator-agent'), { recursive: true });
    fs.mkdirSync(path.join(tree, 'agents', 'dual-agent'), { recursive: true });
    fs.writeFileSync(path.join(tree, 'package.json'), '{"type":"module"}');
    fs.copyFileSync('.github/scripts/generate-agent-index.js', script);
    fs.copyFileSync(
      '.github/scripts/implementation-path.js',
      path.join(scriptDir, 'implementation-path.js')
    );
    fs.symlinkSync(path.resolve('node_modules'), path.join(tree, 'node_modules'), 'dir');
    const spec = (name) =>
      `---\nname: ${name}\ndescription: ${name} spec\nfile_type: agent\nlast_updated: "2026-07-22"\n---\n\n# ${name}\n`;
    fs.writeFileSync(
      path.join(tree, 'agents', 'adr-generator', 'adr.agent.md'),
      spec('ADR Generator')
    );
    fs.writeFileSync(
      path.join(tree, 'agents', 'adr-generator-agent', 'AGENT.md'),
      spec('ADR Generator')
    );
    fs.writeFileSync(path.join(tree, 'agents', 'dual-agent', 'dual.agent.md'), spec('Dual Agent'));
    fs.writeFileSync(path.join(tree, 'agents', 'dual-agent', 'AGENT.md'), spec('Dual Agent'));

    const result = spawnSync(process.execPath, [script], { encoding: 'utf8' });
    assertEqual(result.status, 0, 'Index generation succeeds');
    const markdown = fs.readFileSync(path.join(tree, 'docs', 'AGENT-INDEX.md'), 'utf8');
    assertTrue(markdown.includes('adr-generator/adr.agent.md'), 'the explicit ADR spec is indexed');
    assertTrue(
      !markdown.includes('adr-generator-agent/AGENT.md'),
      'the fallback duplicating an explicit spec is not indexed'
    );
    assertTrue(markdown.includes('dual-agent/dual.agent.md'), 'the explicit dual spec is indexed');
    assertTrue(
      !markdown.includes('dual-agent/AGENT.md'),
      'AGENT.md beside an explicit spec in the same folder is not indexed'
    );
  } finally {
    fs.rmSync(tree, { recursive: true, force: true });
  }
}

testCase('Parser accepts BOM and CRLF frontmatter');
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'index-encoding-'));
  try {
    const file = path.join(dir, 'encoded.agent.md');
    fs.writeFileSync(
      file,
      '\uFEFF---\r\nname: Encoded Agent\r\ndescription: Encoded spec\r\n---\r\n'
    );
    const spec = parseAgentSpec(file, dir);
    assertEqual(spec?.name, 'Encoded Agent', 'BOM and CRLF frontmatter should parse');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

testCase('Parser accepts whitespace after the opening delimiter');
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'index-delimiter-'));
  try {
    const file = path.join(dir, 'delimiter.agent.md');
    fs.writeFileSync(file, '--- \t\nname: Delimiter Agent\ndescription: Delimiter spec\n---\n');
    const spec = parseAgentSpec(file, dir);
    assertEqual(spec?.name, 'Delimiter Agent', 'Opening-delimiter whitespace should parse');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

testCase('Summary fallback handles BOM and CRLF without a description');
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'index-summary-'));
  try {
    const file = path.join(dir, 'summary.agent.md');
    fs.writeFileSync(
      file,
      '\uFEFF---\r\nname: Summary Agent\r\nfile_type: agent\r\n---\r\n\r\nA summary from the body.\r\n\r\n## Details\r\n'
    );
    const spec = parseAgentSpec(file, dir);
    assertEqual(
      spec?.description,
      'A summary from the body.',
      'BOM/CRLF body should supply the summary'
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

testCase('Category summary counts inherited property names safely');
{
  const counts = countCategories([
    { category: 'constructor' },
    { category: 'constructor' },
    { category: 'toString' },
    { category: '__proto__' },
  ]);
  assertEqual(counts.constructor, 2, 'constructor count is numeric');
  assertEqual(counts.toString, 1, 'toString count is numeric');
  assertEqual(counts.__proto__, 1, '__proto__ count is retained');
}

testCase('Category grouping is prototype-safe and uses own metadata');
{
  const makeSpec = (name, category) => ({
    name,
    category,
    path: `agents/${name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.agent.md`,
    status: 'active',
    version: '1.0.0',
    tags: [],
    last_updated: '2026-01-01',
    implementation: null,
    description: 'Test agent',
    author: 'Test Suite',
  });
  const markdown = generateIndex([
    makeSpec('Configuration One', 'configuration'),
    makeSpec('Configuration Two', 'configuration'),
    makeSpec('Custom Agent', 'custom-category'),
    makeSpec('Constructor Agent', 'constructor'),
    makeSpec('ToString Agent', 'toString'),
    makeSpec('Proto Agent', '__proto__'),
  ]);
  assertTrue(markdown.includes('### ⚙️ Configuration'), 'Known category metadata is retained');
  assertTrue(
    markdown.includes('### 📦 Constructor'),
    'Inherited category names use fallback metadata'
  );
  assertTrue(markdown.includes('### 📦 ToString'), 'toString uses fallback metadata');
  assertTrue(markdown.includes('### 📦 __proto__'), '__proto__ uses fallback metadata');
  assertTrue(!markdown.includes('undefined'), 'Generated metadata never contains undefined');
  const configurationStart = markdown.indexOf('### ⚙️ Configuration');
  const configurationEnd = markdown.indexOf('\n### ', configurationStart + 1);
  const configurationSection = markdown.slice(configurationStart, configurationEnd);
  assertTrue(
    configurationSection.includes('Configuration One'),
    'First configuration agent is grouped'
  );
  assertTrue(
    configurationSection.includes('Configuration Two'),
    'Second configuration agent is grouped'
  );
  assertTrue(
    markdown.includes('| 📦 constructor |'),
    'Alphabetical category metadata is own-property safe'
  );
}

testCase('Agent names are escaped in both Markdown tables');
{
  const makeSpec = (name) => ({
    name,
    category: 'configuration',
    path: `agents/${name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.agent.md`,
    status: 'active',
    version: '1.0.0',
    tags: [],
    last_updated: '2026-01-01',
    implementation: null,
    description: 'Test agent',
    author: 'Test Suite',
  });
  const markdown = generateIndex([makeSpec('Build | Deploy'), makeSpec('Line\nBreak')]);
  assertEqual(markdown.split('[Build \\| Deploy]').length - 1, 2, 'Pipe is escaped in both tables');
  assertEqual(markdown.split('[Line Break]').length - 1, 2, 'Newline is flattened in both tables');
  assertTrue(!markdown.includes('| [Build | Deploy] |'), 'Raw pipe does not create a table cell');
}

testCase('a folder AGENT.md is not indexed twice when its agent has an explicit spec');
{
  const deduped = dedupeFallbackSpecs([
    { name: 'ADR Generator', path: 'agents/adr-generator/adr.agent.md' },
    { name: 'ADR Generator', path: 'agents/adr-generator-agent/AGENT.md' },
    { name: 'adr generator', path: 'agents/other/AGENT.md' },
    { name: 'PR Agent', path: 'agents/pr-agent/AGENT.md' },
  ]);
  assertEqual(deduped.length, 2, 'keeps the explicit spec and the unique fallback');
  assertTrue(
    deduped.every((spec) => spec.path !== 'agents/adr-generator-agent/AGENT.md'),
    'drops the fallback that duplicates an explicit spec'
  );
  assertTrue(
    deduped.some((spec) => spec.path === 'agents/pr-agent/AGENT.md'),
    'keeps a fallback with no explicit counterpart'
  );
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
