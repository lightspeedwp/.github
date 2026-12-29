/**
 * @jest-environment node
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const repoRoot = path.resolve(__dirname, '../../..');
const scriptSource = path.join(repoRoot, 'scripts/validation/validate-agents.js');
const schemaSource = path.join(repoRoot, '.schemas/frontmatter.schema.json');

function runJsonCase(files) {
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'validate-agents-dup-'));
  try {
    const scriptDir = path.join(tree, 'scripts/validation');
    fs.mkdirSync(scriptDir, { recursive: true });
    fs.mkdirSync(path.join(tree, '.schemas'), { recursive: true });
    fs.writeFileSync(path.join(tree, 'package.json'), JSON.stringify({ type: 'module' }));
    fs.copyFileSync(scriptSource, path.join(scriptDir, 'validate-agents.js'));
    fs.copyFileSync(schemaSource, path.join(tree, '.schemas/frontmatter.schema.json'));
    fs.symlinkSync(path.join(repoRoot, 'node_modules'), path.join(tree, 'node_modules'), 'dir');
    const packageModules = path.join(repoRoot, 'scripts/validation/node_modules');
    if (fs.existsSync(packageModules)) {
      fs.symlinkSync(packageModules, path.join(scriptDir, 'node_modules'), 'dir');
    }
    for (const rel of files) {
      const target = path.join(tree, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(
        target,
        '---\nname: Dup\ndescription: Does a thing\nfile_type: agent\nlast_updated: "2026-07-22"\n---\n'
      );
    }
    return spawnSync(process.execPath, [path.join(scriptDir, 'validate-agents.js'), '--json'], {
      cwd: tree,
      encoding: 'utf8',
    });
  } finally {
    fs.rmSync(tree, { recursive: true, force: true });
  }
}

describe('validate-agents.js', () => {
  it('exists so tooling has an entry point', () => {
    expect(fs.existsSync(scriptSource)).toBe(true);
  });

  it('keys report entries by path so duplicate basenames are not lost', () => {
    const result = runJsonCase(['agents/dup.agent.md', '.github/agents/dup.agent.md']);
    expect(result.status).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.total).toBe(2);
    expect(Object.keys(report.agents).sort()).toEqual([
      '.github/agents/dup.agent.md',
      'agents/dup.agent.md',
    ]);
    expect(report.agents['agents/dup.agent.md'].valid).toBe(true);
    expect(report.agents['.github/agents/dup.agent.md'].valid).toBe(true);
  });
});
