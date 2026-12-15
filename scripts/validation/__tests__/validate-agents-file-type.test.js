const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repoRoot = path.resolve(__dirname, '../../..');
const scriptSource = path.join(repoRoot, 'scripts/validation/validate-agents.js');
const schemaSource = path.join(repoRoot, '.schemas/frontmatter.schema.json');

function runRawCase(content, args = []) {
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'validate-agents-'));
  try {
    const scriptDir = path.join(tree, 'scripts/validation');
    fs.mkdirSync(scriptDir, { recursive: true });
    fs.mkdirSync(path.join(tree, '.schemas'), { recursive: true });
    fs.mkdirSync(path.join(tree, 'agents'), { recursive: true });
    fs.writeFileSync(path.join(tree, 'package.json'), JSON.stringify({ type: 'module' }));
    fs.copyFileSync(scriptSource, path.join(scriptDir, 'validate-agents.js'));
    fs.copyFileSync(schemaSource, path.join(tree, '.schemas/frontmatter.schema.json'));
    fs.symlinkSync(path.join(repoRoot, 'node_modules'), path.join(tree, 'node_modules'), 'dir');
    const packageModules = path.join(repoRoot, 'scripts', 'validation', 'node_modules');
    if (fs.existsSync(packageModules)) {
      fs.symlinkSync(packageModules, path.join(scriptDir, 'node_modules'), 'dir');
    }
    fs.writeFileSync(path.join(tree, 'agents/example.agent.md'), content);
    return spawnSync(process.execPath, [path.join(scriptDir, 'validate-agents.js'), ...args], {
      cwd: tree,
      encoding: 'utf8',
    });
  } finally {
    fs.rmSync(tree, { recursive: true, force: true });
  }
}

function runCase(frontmatter) {
  return runRawCase(`---\n${frontmatter}\n---\n\n# Example\n`);
}

describe('validate-agents file_type contract', () => {
  it('rejects a missing file_type before schema validation', () => {
    const result = runCase('name: Example\ndescription: Does a thing');
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain('Missing file_type');
  });

  it('rejects a present non-agent file_type', () => {
    const result = runCase('name: Example\ndescription: Does a thing\nfile_type: documentation');
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain("Invalid file_type: expected 'agent'");
  });

  it.each(['null', '42', '[claude]', '2026-07-22', ''])(
    'rejects non-mapping frontmatter: %s',
    (frontmatter) => {
      const result = runCase(frontmatter);
      expect(result.status).toBe(1);
      expect(result.stdout + result.stderr).toContain('YAML frontmatter must be a mapping');
    }
  );

  it('reports non-mapping frontmatter safely in verbose mode', () => {
    const result = runRawCase('---\n[claude]\n---\n', ['--verbose']);
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain('YAML frontmatter must be a mapping');
    expect(result.stdout + result.stderr).not.toContain('Cannot read properties');
  });

  it.each([
    ['BOM', (text) => `\uFEFF${text}`],
    ['CRLF', (text) => text.replace(/\n/g, '\r\n')],
    [
      'BOM + CRLF + opening whitespace',
      (text) => `\uFEFF${text.replace(/^---/, '--- \t').replace(/\n/g, '\r\n')}`,
    ],
  ])('accepts %s frontmatter', (_label, transform) => {
    const valid =
      '---\nname: Example\ndescription: Does a thing\nfile_type: agent\nlast_updated: "2026-07-22"\n---\n\n# Example\n';
    const result = runRawCase(transform(valid));
    expect(result.status).toBe(0);
  });

  it('does not treat a frontmatter error key as a parse failure', () => {
    const result = runCase(
      'name: Example\ndescription: Does a thing\nfile_type: agent\nlast_updated: "2026-07-22"\nerror: deprecated-flow'
    );
    expect(result.status).toBe(0);
    expect(result.stdout + result.stderr).not.toContain('Failed to parse YAML');
  });

  it('keeps a missing frontmatter block distinct', () => {
    const result = runRawCase('# No frontmatter\n');
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain('No frontmatter found');
  });

  it.each(['---suffix', '--- # comment'])('rejects closing delimiter %s', (delimiter) => {
    const result = runRawCase(
      `---\nname: Example\ndescription: Does a thing\nfile_type: agent\nlast_updated: "2026-07-22"\n${delimiter}\n`
    );
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('No frontmatter found');
  });

  it.each(['', '\n', '\r\n'])('accepts closing delimiter whitespace before %j', (ending) => {
    const result = runRawCase(
      `---\nname: Example\ndescription: Does a thing\nfile_type: agent\nlast_updated: "2026-07-22"\n--- \t${ending}`
    );
    expect(result.status).toBe(0);
  });
});
