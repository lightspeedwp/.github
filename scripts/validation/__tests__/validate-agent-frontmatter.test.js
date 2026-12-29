/**
 * @jest-environment node
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const repoRoot = path.join(__dirname, '..', '..', '..');
const scriptSource = path.join(__dirname, '..', 'validate-agent-frontmatter.js');
const schemaSource = path.join(repoRoot, '.schemas', 'frontmatter.schema.json');
const validFixture = path.join(
  repoRoot,
  '.github',
  'scripts',
  '__tests__',
  'fixtures',
  'valid-agent.agent.md'
);

function runCase(content, expectedStatus, diagnostic) {
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-frontmatter-'));
  try {
    const scriptDir = path.join(tree, 'scripts', 'validation');
    fs.mkdirSync(scriptDir, { recursive: true });
    fs.mkdirSync(path.join(tree, '.schemas'), { recursive: true });
    fs.mkdirSync(path.join(tree, 'agents'), { recursive: true });
    fs.mkdirSync(path.join(tree, '.github', 'agents'), { recursive: true });
    fs.copyFileSync(scriptSource, path.join(scriptDir, 'validate-agent-frontmatter.js'));
    fs.copyFileSync(schemaSource, path.join(tree, '.schemas', 'frontmatter.schema.json'));
    fs.symlinkSync(path.join(repoRoot, 'node_modules'), path.join(tree, 'node_modules'), 'dir');
    const packageModules = path.join(repoRoot, 'scripts', 'validation', 'node_modules');
    if (fs.existsSync(packageModules)) {
      fs.symlinkSync(packageModules, path.join(scriptDir, 'node_modules'), 'dir');
    }
    fs.writeFileSync(path.join(tree, 'agents', 'example.agent.md'), content);

    const result = spawnSync(
      process.execPath,
      [path.join(scriptDir, 'validate-agent-frontmatter.js')],
      { cwd: tree, encoding: 'utf8' }
    );
    const output = result.stdout + result.stderr;
    expect(result.status).toBe(expectedStatus);
    expect(output).toContain(diagnostic);
  } finally {
    fs.rmSync(tree, { recursive: true, force: true });
  }
}

describe('Agent Frontmatter Validation', () => {
  const valid = fs.readFileSync(validFixture, 'utf8');

  it('accepts a valid agent specification', () => {
    runCase(valid, 0, 'All agent files validated successfully');
  });

  it('rejects a present non-agent file_type', () => {
    runCase(
      valid.replace(/^file_type:.*$/m, 'file_type: documentation'),
      1,
      "Invalid file_type: expected 'agent'"
    );
  });

  it('rejects a missing file_type', () => {
    runCase(valid.replace(/^file_type:.*\n/m, ''), 1, 'Missing file_type');
  });

  it.each(['name', 'last_updated'])('rejects a missing %s', (field) => {
    runCase(
      valid.replace(new RegExp(`^${field}:.*\n`, 'm'), ''),
      1,
      `must have required property '${field}'`
    );
  });

  it.each(['name', 'description'])('rejects an empty %s', (field) => {
    runCase(
      valid.replace(new RegExp(`^${field}:.*$`, 'm'), `${field}: ""`),
      1,
      'must NOT have fewer than 1 characters'
    );
  });

  it.each([
    ['name', '" "'],
    ['name', '"\\t"'],
    ['description', '" "'],
    ['description', '"\\t"'],
  ])('rejects a whitespace-only %s', (field, value) => {
    runCase(
      valid.replace(new RegExp(`^${field}:.*$`, 'm'), `${field}: ${value}`),
      1,
      'must match pattern'
    );
  });

  it('accepts a BOM-prefixed specification', () => {
    runCase(`\uFEFF${valid}`, 0, 'All agent files validated successfully');
  });

  it('accepts a CRLF specification', () => {
    runCase(valid.replace(/\n/g, '\r\n'), 0, 'All agent files validated successfully');
  });

  it('accepts BOM and CRLF together', () => {
    runCase(`\uFEFF${valid.replace(/\n/g, '\r\n')}`, 0, 'All agent files validated successfully');
  });

  it('accepts spaces and tabs after the opening delimiter with BOM and CRLF', () => {
    runCase(
      `\uFEFF${valid.replace(/^---/, '--- \t').replace(/\n/g, '\r\n')}`,
      0,
      'All agent files validated successfully'
    );
  });
});

describe('validate-agent-frontmatter closing delimiter', () => {
  const frontmatter =
    '---\nname: Example\ndescription: Does a thing\nfile_type: agent\nlast_updated: "2026-07-22"\n';

  it.each(['---suffix', '----', '--- # comment'])(
    'rejects a closing delimiter with trailing text %s',
    (delimiter) => {
      runCase(`${frontmatter}${delimiter}\n`, 1, 'No frontmatter found');
    }
  );

  it.each(['', ' \t'])('accepts whitespace after the closing delimiter %j', (ws) => {
    runCase(`${frontmatter}---${ws}\n`, 0, 'All agent files validated successfully');
  });
});
