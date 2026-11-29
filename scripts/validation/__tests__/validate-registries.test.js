import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REPO_ROOT = path.resolve(__dirname, '../../..');
const VALIDATOR = path.join(REPO_ROOT, 'scripts/validation/validate-registries.js');
const SCHEMA_PATH =
  '.github/specs/014-agents-restructure-consolidate/contracts/registry-schema.json';

function writeFile(rootDir, file, content) {
  const fullPath = path.join(rootDir, file);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content);
}

function writeJson(rootDir, file, document) {
  writeFile(rootDir, file, `${JSON.stringify(document, null, 2)}\n`);
}

function stage(rootDir, file) {
  execFileSync('git', ['add', '--', file], { cwd: rootDir });
}

function commit(rootDir, message) {
  execFileSync(
    'git',
    [
      '-c',
      'user.name=Registry Tests',
      '-c',
      'user.email=registry-tests@example.invalid',
      // A global commit.gpgSign must not break fixture commits.
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-qm',
      message,
    ],
    { cwd: rootDir }
  );
}

function createSkill(rootDir, description = 'Current skill description.') {
  writeFile(
    rootDir,
    'skills/testing/example-skill/SKILL.md',
    [
      '---',
      'name: example-skill',
      `description: ${description}`,
      '---',
      '',
      '# Skill details',
      '',
    ].join('\n')
  );
}

function writeAgentProfile(rootDir, version = 'v1.2', category = 'testing') {
  writeFile(
    rootDir,
    'agents/example-agent.agent.md',
    [
      '---',
      'file_type: agent',
      'name: Example Agent',
      `version: ${version}`,
      `category: ${category}`,
      'status: active',
      '---',
      '',
      '# Example Agent',
      '',
    ].join('\n')
  );
}

function skillMetadata(
  description = 'Current skill description.',
  location = 'root',
  category = 'testing'
) {
  return {
    id: 'example-skill',
    name: 'example-skill',
    category,
    location,
    description,
    type: 'utility',
    version: '1.0.0',
    agentskills_compliant: true,
    compliance_violations: ['hasInputs', 'hasOutputs', 'hasExamples'],
    used_by: [],
  };
}

function skillsRegistry(description = 'Current skill description.') {
  return {
    timestamp: '2026-01-01T00:00:00.000Z',
    version: '1.0.0',
    schema: 'https://agentskills.io/schema/v1',
    summary: {
      total: 1,
      byCategory: { testing: 1 },
      compliant: 1,
      compliancePercentage: 100,
    },
    skills: [skillMetadata(description)],
  };
}

function categoryRegistry(description = 'Current skill description.') {
  return {
    timestamp: '2026-01-01T00:00:00.000Z',
    version: '1.0.0',
    category: 'testing',
    summary: { total: 1, compliant: 1, compliancePercentage: 100 },
    skills: [skillMetadata(description)],
  };
}

function agentEntry(name = 'Example Agent') {
  return {
    id: 'example-agent',
    name,
    version: '1.2.0',
    folder_path: 'agents/example-agent',
    status: 'active',
    skills: [],
    depends_on: [],
  };
}

function combinedRegistry(description = 'Current skill description.') {
  const legacySkill = skillMetadata(description);
  delete legacySkill.description;
  delete legacySkill.compliance_violations;
  return { agents: [agentEntry()], skills: [legacySkill] };
}

function runValidator(rootDir, args = ['--check-freshness']) {
  return spawnSync(process.execPath, [VALIDATOR, ...args], {
    cwd: rootDir,
    encoding: 'utf8',
  });
}

describe('validate-registries --check-freshness', () => {
  let rootDir;

  beforeEach(() => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'registry-freshness-'));
    execFileSync('git', ['init', '-q'], { cwd: rootDir });
    fs.mkdirSync(path.join(rootDir, 'agents', 'example-agent'), { recursive: true });
    writeAgentProfile(rootDir);
    createSkill(rootDir);
    writeFile(rootDir, SCHEMA_PATH, fs.readFileSync(path.join(REPO_ROOT, SCHEMA_PATH), 'utf8'));
  });

  afterEach(() => {
    fs.rmSync(rootDir, { recursive: true, force: true });
  });

  it('accepts a fresh consolidated skills registry from the index', () => {
    writeJson(rootDir, 'skills/registry.json', skillsRegistry());
    stage(rootDir, 'skills/registry.json');

    const result = runValidator(rootDir);

    expect(result.stderr).not.toContain('Registry freshness validation failed:');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Registry freshness validation passed: 1 file(s) checked.');
  });

  it('accepts generator-fresh registries with repeated skill IDs across locations', () => {
    writeFile(
      rootDir,
      'agents/example-agent/skills/example-skill/SKILL.md',
      [
        '---',
        'name: example-skill',
        'description: Agent-local skill description.',
        '---',
        '',
        '# Skill details',
        '',
      ].join('\n')
    );
    writeJson(rootDir, 'skills/registry.json', {
      ...skillsRegistry(),
      summary: {
        total: 2,
        byCategory: { testing: 1, uncategorised: 1 },
        compliant: 2,
        compliancePercentage: 100,
      },
      skills: [
        skillMetadata(),
        skillMetadata('Agent-local skill description.', 'example-agent', 'uncategorised'),
      ],
    });
    stage(rootDir, 'skills/registry.json');

    const result = runValidator(rootDir);

    expect(result.status).toBe(0);
  });

  it('rejects a staged skills registry after source metadata changes', () => {
    writeJson(rootDir, 'skills/registry.json', skillsRegistry());
    stage(rootDir, 'skills/registry.json');
    createSkill(rootDir, 'Changed skill description.');

    const result = runValidator(rootDir);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('skills/registry.json: staged registry is stale');
  });

  it('rejects stale indexed JSON even when the working-tree registry is fresh', () => {
    writeJson(rootDir, 'skills/registry.json', skillsRegistry('Stale description.'));
    stage(rootDir, 'skills/registry.json');
    writeJson(rootDir, 'skills/registry.json', skillsRegistry());

    const result = runValidator(rootDir);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('staged registry is stale');
  });

  it('validates indexed JSON rather than later working-tree registry edits', () => {
    writeJson(rootDir, 'skills/registry.json', skillsRegistry());
    stage(rootDir, 'skills/registry.json');
    writeFile(rootDir, 'skills/registry.json', '{not valid JSON');

    const result = runValidator(rootDir);

    expect(result.status).toBe(0);
  });

  it.each(['skills/by-category/testing.json', 'skills/testing/registry.json'])(
    'accepts a fresh category registry at %s',
    (file) => {
      writeJson(rootDir, file, categoryRegistry());
      stage(rootDir, file);

      const result = runValidator(rootDir);

      expect(result.status).toBe(0);
    }
  );

  it('accepts a fresh combined agent registry', () => {
    writeJson(rootDir, 'agents/registry.json', combinedRegistry());
    stage(rootDir, 'agents/registry.json');

    const result = runValidator(rootDir);

    expect(result.status).toBe(0);
  });

  it.each([
    ['v1.2', '1.2.0'],
    ['1.2.3', '1.2.3'],
    ['v1.2.3-rc.1+build.5', '1.2.3-rc.1+build.5'],
    ['rolling', '1.0.0'],
  ])('accepts canonical profile version %s with an unrestricted category', (version, expected) => {
    writeAgentProfile(rootDir, version, 'Custom Category / Release Train');
    const registry = combinedRegistry();
    registry.agents[0].version = expected;
    writeJson(rootDir, 'agents/registry.json', registry);
    stage(rootDir, 'agents/registry.json');

    const result = runValidator(rootDir);

    expect(result.status).toBe(0);
  });

  it('rejects a combined agent registry after profile metadata changes', () => {
    writeJson(rootDir, 'agents/registry.json', combinedRegistry());
    stage(rootDir, 'agents/registry.json');
    writeFile(
      rootDir,
      'agents/example-agent.agent.md',
      [
        '---',
        'file_type: agent',
        'name: Renamed Agent',
        'version: v1.2',
        'status: active',
        '---',
      ].join('\n')
    );

    const result = runValidator(rootDir);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('agents/registry.json: staged registry is stale');
  });

  it('accepts a fresh per-agent registry', () => {
    writeJson(rootDir, 'agents/example-agent/registry.json', {
      agents: [agentEntry()],
      skills: [],
    });
    stage(rootDir, 'agents/example-agent/registry.json');

    const result = runValidator(rootDir);

    expect(result.status).toBe(0);
  });

  it('rejects malformed staged registry JSON', () => {
    writeFile(rootDir, 'skills/registry.json', '{not valid JSON');
    stage(rootDir, 'skills/registry.json');

    const result = runValidator(rootDir);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('skills/registry.json:');
  });

  it('fails closed when the registry schema is unavailable', () => {
    writeJson(rootDir, 'skills/registry.json', skillsRegistry());
    stage(rootDir, 'skills/registry.json');
    fs.rmSync(path.join(rootDir, SCHEMA_PATH));

    const result = runValidator(rootDir);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Registry schema not found');
  });

  it('fails closed when the registry schema cannot be compiled', () => {
    writeJson(rootDir, 'skills/registry.json', skillsRegistry());
    stage(rootDir, 'skills/registry.json');
    writeJson(rootDir, SCHEMA_PATH, {
      $schema: 'http://json-schema.org/draft-07/schema#',
      $ref: '#/$defs/missing',
      $defs: {},
    });

    const result = runValidator(rootDir);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Registry schema could not be compiled');
  });

  it('ignores an intentional staged registry deletion', () => {
    const file = 'skills/by-category/testing.json';
    writeJson(rootDir, file, categoryRegistry());
    stage(rootDir, file);
    commit(rootDir, 'Add category registry');
    fs.rmSync(path.join(rootDir, file));
    stage(rootDir, file);

    const result = runValidator(rootDir);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('No staged registry files to validate.');
  });

  it('validates a staged registry type change', () => {
    const file = 'skills/registry.json';
    const filePath = path.join(rootDir, file);
    writeJson(rootDir, file, skillsRegistry());
    stage(rootDir, file);
    commit(rootDir, 'Add skills registry');

    fs.rmSync(filePath);
    fs.symlinkSync('missing-registry.json', filePath);
    stage(rootDir, file);

    const result = runValidator(rootDir);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Registry freshness validation failed:');
    expect(result.stderr).toContain(`${file}:`);
    expect(result.stdout).not.toContain('No staged registry files to validate.');
  });

  it('rejects stale added and modified registries alongside an intentional deletion', () => {
    const deletedFile = 'skills/by-category/testing.json';
    const modifiedFile = 'skills/registry.json';
    const addedFile = 'agents/registry.json';
    writeJson(rootDir, deletedFile, categoryRegistry());
    writeJson(rootDir, modifiedFile, skillsRegistry());
    stage(rootDir, deletedFile);
    stage(rootDir, modifiedFile);
    commit(rootDir, 'Add baseline registries');

    fs.rmSync(path.join(rootDir, deletedFile));
    writeJson(rootDir, modifiedFile, skillsRegistry('Stale description.'));
    const addedRegistry = combinedRegistry();
    addedRegistry.agents[0].name = 'Stale Agent';
    writeJson(rootDir, addedFile, addedRegistry);
    stage(rootDir, deletedFile);
    stage(rootDir, modifiedFile);
    stage(rootDir, addedFile);

    const result = runValidator(rootDir);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`${modifiedFile}: staged registry is stale`);
    expect(result.stderr).toContain(`${addedFile}: staged registry is stale`);
    expect(result.stderr).not.toContain(deletedFile);
  });

  it('passes when no registry files are staged', () => {
    const result = runValidator(rootDir);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('No staged registry files to validate.');
  });

  it.each([[[]], [['--unknown']]])('returns usage status 2 for arguments %j', (args) => {
    const result = runValidator(rootDir, args);

    expect(result.status).toBe(2);
    expect(result.stdout).toContain('Usage:');
  });

  it('prints help without running validation', () => {
    const result = runValidator(rootDir, ['--help']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('--check-freshness');
  });
});
