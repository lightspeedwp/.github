/**
 * @jest-environment node
 */
/**
 * Jest suite for canonical agent validation and YAML display-name uniqueness.
 * @see ../validate-agents.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const repositoryRoot = path.join(__dirname, '..', '..', '..');
const scriptPath = path.join(__dirname, '..', 'validate-agents.js');
const temporaryTrees = [];

function profile(name, extraFrontmatter = '') {
  return `---
name: ${JSON.stringify(name)}
description: Reviews things.
file_type: agent
title: Example Agent
last_updated: "2026-10-01"
${extraFrontmatter}---

Do the thing.
`;
}

/** The dependency directory from a repository-root or scripts/validation install. */
function installedModules() {
  const candidates = [
    path.join(repositoryRoot, 'node_modules'),
    path.join(repositoryRoot, 'scripts', 'validation', 'node_modules'),
  ];
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) {
    throw new Error(
      `Install dependencies first (npm ci at the repository root); looked in ${candidates.join(', ')}`
    );
  }
  return found;
}

/** Build an isolated repository containing the validator, schema and profiles. */
function makeTree(files) {
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'validate-agents-'));
  temporaryTrees.push(tree);

  fs.writeFileSync(path.join(tree, 'package.json'), JSON.stringify({ type: 'module' }));
  fs.symlinkSync(installedModules(), path.join(tree, 'node_modules'), 'dir');

  const validationDirectory = path.join(tree, 'scripts', 'validation');
  const schemasDirectory = path.join(tree, '.schemas');
  fs.mkdirSync(validationDirectory, { recursive: true });
  fs.mkdirSync(schemasDirectory, { recursive: true });
  fs.copyFileSync(scriptPath, path.join(validationDirectory, 'validate-agents.js'));
  fs.copyFileSync(
    path.join(repositoryRoot, '.schemas', 'frontmatter.schema.json'),
    path.join(schemasDirectory, 'frontmatter.schema.json')
  );

  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(tree, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return tree;
}

function run(tree, ...args) {
  const result = spawnSync(
    process.execPath,
    [path.join(tree, 'scripts', 'validation', 'validate-agents.js'), ...args, '--json'],
    {
      cwd: tree,
      encoding: 'utf8',
    }
  );
  return {
    status: result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    report: result.stdout ? JSON.parse(result.stdout) : null,
  };
}

afterEach(() => {
  for (const tree of temporaryTrees.splice(0)) {
    fs.rmSync(tree, { recursive: true, force: true });
  }
});

describe('validate-agents.js', () => {
  it('validates all 67 canonical root profiles with unique YAML names', () => {
    const result = run(repositoryRoot);
    expect(result.status).toBe(0);
    expect(result.report.total).toBe(67);
    expect(result.report.valid).toBe(67);
    expect(result.report.invalid).toBe(0);
  });

  it('accepts a string-valued error frontmatter extension', () => {
    const tree = makeTree({
      'agents/alpha.agent.md': profile('Alpha', 'error: Optional validation status\n'),
    });
    const result = run(tree);

    expect(result.status).toBe(0);
    expect(result.report).toMatchObject({ total: 1, valid: 1, invalid: 0 });
    expect(result.report.agents.alpha.frontmatter.error).toBe('Optional validation status');
    expect(result.report.agents.alpha.errors).toEqual([]);
  });

  it('still rejects malformed YAML frontmatter', () => {
    const tree = makeTree({
      'agents/broken.agent.md': profile('Broken').replace('name: "Broken"', 'name: [unterminated'),
    });
    const result = run(tree);

    expect(result.status).toBe(1);
    expect(result.report).toMatchObject({ total: 1, valid: 0, invalid: 1 });
    expect(result.report.agents.broken.valid).toBe(false);
    expect(result.report.agents.broken.errors).toEqual([
      expect.stringMatching(/^Failed to parse YAML:/),
    ]);
    expect(result.report.errors).toContainEqual(
      expect.stringMatching(/^\[broken\] Failed to parse YAML:/)
    );
  });

  it('reports duplicate canonical YAML names as failures for every involved profile', () => {
    const tree = makeTree({
      'agents/alpha.agent.md': profile('Shared Reviewer', 'error: Optional validation status\n'),
      'agents/beta.agent.md': profile('Shared Reviewer'),
    });
    const result = run(tree);

    expect(result.status).toBe(1);
    expect(result.report.total).toBe(2);
    expect(result.report.valid).toBe(0);
    expect(result.report.invalid).toBe(2);
    expect(
      result.report.errors.filter((error) => error.includes('Duplicate canonical YAML name'))
    ).toHaveLength(2);
    expect(result.report.agents.alpha.valid).toBe(false);
    expect(result.report.agents.beta.valid).toBe(false);
  });

  it('detects duplicate canonical names during a selected-agent run', () => {
    const tree = makeTree({
      'agents/alpha.agent.md': profile('Shared Reviewer'),
      'agents/beta.agent.md': profile('Shared Reviewer'),
      '.github/agents/alpha.agent.md': profile('Override Alpha'),
    });
    const result = run(tree, 'alpha');

    expect(result.status).toBe(1);
    expect(result.report.total).toBe(1);
    expect(result.report.valid).toBe(0);
    expect(result.report.invalid).toBe(1);
    expect(Object.keys(result.report.agents)).toEqual(['alpha']);
    expect(result.report.agents.alpha.frontmatter.name).toBe('Shared Reviewer');
    expect(result.report.agents.alpha.errors).toEqual([
      expect.stringContaining('Duplicate canonical YAML name "Shared Reviewer"'),
    ]);
    expect(result.report.errors).toContain(
      '[alpha] Duplicate canonical YAML name "Shared Reviewer" is also used by beta. ' +
        'Fix: give every root agents/*.agent.md profile a unique YAML name.'
    );
  });

  it('attributes canonical duplicates without invalidating a same-stem override', () => {
    const tree = makeTree({
      'agents/alpha.agent.md': profile('Shared Reviewer'),
      'agents/beta.agent.md': profile('Shared Reviewer'),
      '.github/agents/alpha.agent.md': profile('Override Alpha'),
    });
    const result = run(tree);

    expect(result.status).toBe(1);
    expect(result.report.total).toBe(3);
    expect(result.report.valid).toBe(1);
    expect(result.report.invalid).toBe(2);
    expect(
      result.report.errors.filter((error) => error.includes('Duplicate canonical YAML name'))
    ).toHaveLength(2);
    expect(result.report.errors).toContain(
      '[alpha] Duplicate canonical YAML name "Shared Reviewer" is also used by beta. ' +
        'Fix: give every root agents/*.agent.md profile a unique YAML name.'
    );
    expect(result.report.errors).toContain(
      '[beta] Duplicate canonical YAML name "Shared Reviewer" is also used by alpha. ' +
        'Fix: give every root agents/*.agent.md profile a unique YAML name.'
    );
    expect(result.report.agents.alpha.frontmatter.name).toBe('Override Alpha');
    expect(result.report.agents.alpha.valid).toBe(true);
    expect(result.report.agents.alpha.errors).toEqual([]);
    expect(result.report.agents.beta.valid).toBe(false);
  });

  it('keeps filename IDs distinct from YAML display names', () => {
    const tree = makeTree({
      'agents/alpha.agent.md': profile('beta'),
      'agents/beta.agent.md': profile('alpha'),
    });
    const result = run(tree);

    expect(result.status).toBe(0);
    expect(result.report.valid).toBe(2);
    expect(result.report.invalid).toBe(0);
  });

  it('checks duplicates only in the canonical root profile set', () => {
    const tree = makeTree({
      'agents/alpha.agent.md': profile('Shared Reviewer'),
      '.github/agents/beta.agent.md': profile('Shared Reviewer'),
      'agents/implementation/nested.agent.md': profile('Shared Reviewer'),
    });
    const result = run(tree);

    expect(result.status).toBe(0);
    expect(result.report.total).toBe(2);
    expect(result.report.valid).toBe(2);
    expect(result.report.invalid).toBe(0);
  });
});
