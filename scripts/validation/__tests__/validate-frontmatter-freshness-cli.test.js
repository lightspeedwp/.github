const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const repoRoot = path.resolve(__dirname, '../../..');
const scriptSource = path.join(repoRoot, 'scripts/validation/validate-frontmatter-freshness.js');

function runCase(previousDate, currentDate, file = 'doc.md', currentVersion = '1.1.0') {
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'freshness-cli-'));
  try {
    const scriptDir = path.join(tree, 'scripts/validation');
    fs.mkdirSync(scriptDir, { recursive: true });
    fs.writeFileSync(path.join(tree, 'package.json'), JSON.stringify({ type: 'commonjs' }));
    fs.copyFileSync(scriptSource, path.join(scriptDir, 'validate-frontmatter-freshness.js'));
    fs.symlinkSync(path.join(repoRoot, 'node_modules'), path.join(tree, 'node_modules'), 'dir');
    const document = path.join(tree, file);
    fs.mkdirSync(path.dirname(document), { recursive: true });
    fs.writeFileSync(
      document,
      `---\nlast_updated: "${previousDate}"\nversion: "1.0.0"\n---\n\nOld body\n`
    );
    execFileSync('git', ['init', '-q'], { cwd: tree });
    execFileSync('git', ['add', file], { cwd: tree });
    execFileSync(
      'git',
      [
        '-c',
        'core.hooksPath=/dev/null',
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
      document,
      `---\nlast_updated: "${currentDate}"\nversion: "${currentVersion}"\n---\n\nNew body\n`
    );
    execFileSync('git', ['add', file], { cwd: tree });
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

function runFrontmatterOnlyCase({ dropFinalNewline = false } = {}) {
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'freshness-trim-'));
  try {
    const scriptDir = path.join(tree, 'scripts/validation');
    fs.mkdirSync(scriptDir, { recursive: true });
    fs.writeFileSync(path.join(tree, 'package.json'), JSON.stringify({ type: 'commonjs' }));
    fs.copyFileSync(scriptSource, path.join(scriptDir, 'validate-frontmatter-freshness.js'));
    fs.symlinkSync(path.join(repoRoot, 'node_modules'), path.join(tree, 'node_modules'), 'dir');
    const document = path.join(tree, 'doc.md');
    const original = '---\nlast_updated: "2026-07-22"\nversion: "1.0.0"\n---\n\nSteady body\n';
    fs.writeFileSync(document, original);
    execFileSync('git', ['init', '-q'], { cwd: tree });
    execFileSync('git', ['add', 'doc.md'], { cwd: tree });
    execFileSync(
      'git',
      [
        '-c',
        'core.hooksPath=/dev/null',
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
    // Frontmatter-only edit (or removal of the body's final newline), with an
    // unchanged version and date.
    fs.writeFileSync(
      document,
      '---\nlast_updated: "2026-07-22"\nversion: "1.0.0"\ntitle: Added\n---\n\nSteady body' +
        (dropFinalNewline ? '' : '\n')
    );
    execFileSync('git', ['add', 'doc.md'], { cwd: tree });
    return spawnSync(
      process.execPath,
      [path.join(scriptDir, 'validate-frontmatter-freshness.js'), '--staged'],
      { cwd: tree, encoding: 'utf8' }
    );
  } finally {
    fs.rmSync(tree, { recursive: true, force: true });
  }
}

function runStagedPlaceholderCase() {
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'freshness-staged-'));
  try {
    const scriptDir = path.join(tree, 'scripts/validation');
    fs.mkdirSync(scriptDir, { recursive: true });
    fs.writeFileSync(path.join(tree, 'package.json'), JSON.stringify({ type: 'commonjs' }));
    fs.copyFileSync(scriptSource, path.join(scriptDir, 'validate-frontmatter-freshness.js'));
    fs.symlinkSync(path.join(repoRoot, 'node_modules'), path.join(tree, 'node_modules'), 'dir');
    const document = path.join(tree, 'scripts/templates/agent.template.md');
    fs.mkdirSync(path.dirname(document), { recursive: true });
    const original = '---\nlast_updated: "2026-07-22"\nversion: "1.0.0"\n---\n\nSteady body\n';
    fs.writeFileSync(document, original);
    execFileSync('git', ['init', '-q'], { cwd: tree });
    execFileSync('git', ['add', 'scripts/templates/agent.template.md'], { cwd: tree });
    execFileSync(
      'git',
      [
        '-c',
        'core.hooksPath=/dev/null',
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
    // Stage a real body change with an unchanged version and stale date.
    fs.writeFileSync(
      document,
      '---\nlast_updated: "2026-07-22"\nversion: "1.0.0"\n---\n\nChanged body\n'
    );
    execFileSync('git', ['add', 'scripts/templates/agent.template.md'], { cwd: tree });
    // Now replace both fields with unresolved placeholders in the WORKING TREE
    // only, without staging. The validator must still read the staged blob.
    fs.writeFileSync(
      document,
      '---\nlast_updated: "{{LAST_UPDATED}}"\nversion: "{{VERSION}}"\n---\n\nChanged body\n'
    );
    return spawnSync(
      process.execPath,
      [path.join(scriptDir, 'validate-frontmatter-freshness.js'), '--staged'],
      { cwd: tree, encoding: 'utf8' }
    );
  } finally {
    fs.rmSync(tree, { recursive: true, force: true });
  }
}

describe('validate-frontmatter-freshness staged content', () => {
  it('does not let unstaged template placeholders bypass staged validation', () => {
    const result = runStagedPlaceholderCase();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('last_updated was not updated');
  });
});

describe('validate-frontmatter-freshness whitespace symmetry', () => {
  it('accepts a frontmatter-only edit with an unchanged version', () => {
    const result = runFrontmatterOnlyCase();
    expect(result.status).toBe(0);
  });

  it('detects removal of the body final newline as a body edit', () => {
    const result = runFrontmatterOnlyCase({ dropFinalNewline: true });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('version was not updated');
  });
});

describe('validate-frontmatter-freshness template metadata', () => {
  const today = new Date().toISOString().slice(0, 10);
  const templatePath = 'scripts/templates/agent.template.md';

  it('rejects a stale resolved current date after a placeholder', () => {
    const result = runCase('{{LAST_UPDATED}}', '2000-01-01', templatePath);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`must be today's UTC date (${today})`);
  });

  it('accepts today after a placeholder', () => {
    expect(runCase('{{LAST_UPDATED}}', today, templatePath).status).toBe(0);
  });

  it('exempts unresolved metadata in a template source', () => {
    expect(runCase(today, '{{LAST_UPDATED}}', templatePath, '{{VERSION}}').status).toBe(0);
  });

  it('rejects unresolved metadata in an ordinary document', () => {
    const result = runCase(today, '{{LAST_UPDATED}}', 'docs/templates/example.md', 'v{{VERSION}}');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('last_updated must not contain an unresolved placeholder');
    expect(result.stderr).toContain('version must not contain an unresolved placeholder');
  });

  it('checks resolved version freshness even for a template source', () => {
    const result = runCase(today, '{{LAST_UPDATED}}', templatePath, '1.0.0');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('version was not updated');
  });
});

describe('validate-frontmatter-freshness fixture isolation', () => {
  it('ignores an external commit-msg hook when committing fixtures', () => {
    const hooksDir = fs.mkdtempSync(path.join(os.tmpdir(), 'freshness-hooks-'));
    const configPath = path.join(hooksDir, 'gitconfig');
    const previous = process.env.GIT_CONFIG_GLOBAL;
    try {
      fs.writeFileSync(path.join(hooksDir, 'commit-msg'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
      fs.writeFileSync(configPath, `[core]\n\thooksPath = ${hooksDir}\n`);
      process.env.GIT_CONFIG_GLOBAL = configPath;
      const result = runStagedScenario({
        committed: { 'doc.md': FRESHNESS_BASE },
        staged: { 'doc.md': FRESHNESS_BASE },
      });
      expect(result.status).toBe(0);
    } finally {
      if (previous === undefined) delete process.env.GIT_CONFIG_GLOBAL;
      else process.env.GIT_CONFIG_GLOBAL = previous;
      fs.rmSync(hooksDir, { recursive: true, force: true });
    }
  });
});

const FRESHNESS_BASE = '---\nlast_updated: "2026-07-22"\nversion: "1.0.0"\n---\n\nOld body\n';

function runStagedScenario({ committed, staged, workingTree = {}, removeWorkingTree = [] }) {
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'freshness-scenario-'));
  try {
    const scriptDir = path.join(tree, 'scripts/validation');
    fs.mkdirSync(scriptDir, { recursive: true });
    fs.writeFileSync(path.join(tree, 'package.json'), JSON.stringify({ type: 'commonjs' }));
    fs.copyFileSync(scriptSource, path.join(scriptDir, 'validate-frontmatter-freshness.js'));
    fs.symlinkSync(path.join(repoRoot, 'node_modules'), path.join(tree, 'node_modules'), 'dir');

    const write = (rel, content) => {
      const target = path.join(tree, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    };
    for (const [rel, content] of Object.entries(committed)) write(rel, content);
    execFileSync('git', ['init', '-q'], { cwd: tree });
    for (const rel of Object.keys(committed))
      execFileSync('git', ['add', '--', rel], { cwd: tree });
    execFileSync(
      'git',
      [
        '-c',
        'core.hooksPath=/dev/null',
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
    for (const [rel, content] of Object.entries(staged)) {
      write(rel, content);
      execFileSync('git', ['add', '--', rel], { cwd: tree });
    }
    for (const [rel, content] of Object.entries(workingTree)) write(rel, content);
    for (const rel of removeWorkingTree) fs.rmSync(path.join(tree, rel), { force: true });
    return spawnSync(
      process.execPath,
      [path.join(scriptDir, 'validate-frontmatter-freshness.js'), '--staged'],
      { cwd: tree, encoding: 'utf8' }
    );
  } finally {
    fs.rmSync(tree, { recursive: true, force: true });
  }
}

describe('validate-frontmatter-freshness staged blob integrity', () => {
  it('still validates a staged blob larger than 1 MiB', () => {
    const huge = '---\nlast_updated: "2026-07-22"\nversion: "1.0.0"\n---\n\n' + 'x'.repeat(1200000);
    const result = runStagedScenario({
      committed: { 'doc.md': FRESHNESS_BASE },
      staged: { 'doc.md': huge },
      // A valid working-tree copy must not mask an unreadable staged blob.
      workingTree: { 'doc.md': FRESHNESS_BASE },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('last_updated was not updated');
  });

  it('keeps staged modifications whose working-tree copy was removed', () => {
    const result = runStagedScenario({
      committed: { 'doc.md': FRESHNESS_BASE },
      staged: {
        'doc.md': '---\nlast_updated: "2026-07-22"\nversion: "1.0.0"\n---\n\nChanged body\n',
      },
      removeWorkingTree: ['doc.md'],
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('last_updated was not updated');
  });

  it('reads a staged filename beginning with 0: as a complete path', () => {
    const result = runStagedScenario({
      committed: { 'notes.md': FRESHNESS_BASE, '0:notes.md': FRESHNESS_BASE },
      staged: {
        '0:notes.md': '---\nlast_updated: "2026-07-22"\nversion: "1.0.0"\n---\n\nChanged body\n',
      },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('0:notes.md');
  });
});
