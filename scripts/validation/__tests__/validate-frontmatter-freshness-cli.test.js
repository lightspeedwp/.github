const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const repoRoot = path.resolve(__dirname, '../../..');
const scriptSource = path.join(repoRoot, 'scripts/validation/validate-frontmatter-freshness.js');

function runCase(previousDate, currentDate) {
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'freshness-cli-'));
  try {
    const scriptDir = path.join(tree, 'scripts/validation');
    fs.mkdirSync(scriptDir, { recursive: true });
    fs.writeFileSync(path.join(tree, 'package.json'), JSON.stringify({ type: 'commonjs' }));
    fs.copyFileSync(scriptSource, path.join(scriptDir, 'validate-frontmatter-freshness.js'));
    fs.symlinkSync(path.join(repoRoot, 'node_modules'), path.join(tree, 'node_modules'), 'dir');
    fs.writeFileSync(
      path.join(tree, 'doc.md'),
      `---\nlast_updated: "${previousDate}"\nversion: "1.0.0"\n---\n\nOld body\n`
    );
    execFileSync('git', ['init', '-q'], { cwd: tree });
    execFileSync('git', ['add', 'doc.md'], { cwd: tree });
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.com',
        'commit',
        '--no-gpg-sign',
        '-qm',
        'base',
      ],
      { cwd: tree }
    );
    fs.writeFileSync(
      path.join(tree, 'doc.md'),
      `---\nlast_updated: "${currentDate}"\nversion: "1.1.0"\n---\n\nNew body\n`
    );
    execFileSync('git', ['add', 'doc.md'], { cwd: tree });
    return spawnSync(
      process.execPath,
      [path.join(scriptDir, 'validate-frontmatter-freshness.js'), '--staged'],
      {
        cwd: tree,
        encoding: 'utf8',
      }
    );
  } finally {
    fs.rmSync(tree, { recursive: true, force: true });
  }
}

describe('validate-frontmatter-freshness template metadata', () => {
  const today = new Date().toISOString().slice(0, 10);

  it('rejects a stale resolved current date after a placeholder', () => {
    const result = runCase('{{LAST_UPDATED}}', '2000-01-01');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`must be today's UTC date (${today})`);
  });

  it('accepts today after a placeholder', () => {
    expect(runCase('{{LAST_UPDATED}}', today).status).toBe(0);
  });

  it('exempts an unresolved current template date', () => {
    expect(runCase('2026-01-01', '{{LAST_UPDATED}}').status).toBe(0);
  });
});
