const fs = require('fs');
const os = require('os');
const path = require('path');
const hook = require('../index.js');

function writeProfile(filePath, frontmatter) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `---\n${frontmatter}\n---\n\n# Agent\n`);
}

function tmpAgent(frontmatter) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asv-'));
  writeProfile(path.join(dir, 'sample-agent.agent.md'), frontmatter);
  return dir;
}

const validFrontmatter = [
  'name: sample-agent',
  'description: A test agent',
  'file_type: agent',
  'title: Sample Agent',
  'last_updated: "2026-11-27"',
  'tools:',
  '  - Read',
  '  - Grep',
].join('\n');

describe('agent-spec-validator', () => {
  test('valid sole-file profile passes', () => {
    const result = hook.validate(tmpAgent(validFrontmatter));
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  test('accepts string metadata values', () => {
    const result = hook.validate(
      tmpAgent(
        `${validFrontmatter}\nmetadata:\n  guardrails: Review changes.\n  original_status: draft`
      )
    );
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  test.each([
    ['scalar', 'metadata: draft'],
    ['list', 'metadata:\n  - draft'],
    ['null', 'metadata:'],
    ['numeric', 'metadata:\n  original_status: 42'],
    ['nested', 'metadata:\n  migration:\n    original_status: draft'],
  ])('rejects %s metadata', (_label, metadata) => {
    const result = hook.validate(tmpAgent(`${validFrontmatter}\n${metadata}`));
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/metadata/);
  });

  test('prefers a canonical sibling profile over a nested local profile', () => {
    const agentsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asv-agents-'));
    const agentDir = path.join(agentsDir, 'sample-agent');
    writeProfile(path.join(agentsDir, 'sample-agent.agent.md'), validFrontmatter);
    writeProfile(path.join(agentDir, 'sample-agent.agent.md'), 'name: local\ndescription: Local.');

    const result = hook.validate(agentDir);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  test('falls back to a nested local profile without a canonical sibling', () => {
    const agentsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asv-agents-'));
    const agentDir = path.join(agentsDir, 'sample-agent');
    writeProfile(path.join(agentDir, 'sample-agent.agent.md'), validFrontmatter);

    const result = hook.validate(agentDir);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  test('missing canonical profile fails', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asv-empty-'));
    const result = hook.validate(dir);
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toMatch(/Canonical .*agent\.md profile not found/);
  });

  test('missing governance fields fail', () => {
    const result = hook.validate(tmpAgent('name: sample-agent\ndescription: Sample.'));
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/file_type/);
    expect(result.errors.join(' ')).toMatch(/title/);
    expect(result.errors.join(' ')).toMatch(/last_updated/);
  });

  test('unknown status fails', () => {
    const result = hook.validate(tmpAgent(`${validFrontmatter}\nstatus: bogus`));
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/status/);
  });

  test('invalid date and comma-separated tools fail', () => {
    const result = hook.validate(
      tmpAgent(
        [
          'name: sample-agent',
          'description: Sample.',
          'file_type: agent',
          'title: Sample Agent',
          'last_updated: "2026-11-27T00:00:00Z"',
          'tools: Read, Grep',
        ].join('\n')
      )
    );
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/last_updated/);
    expect(result.errors.join(' ')).toMatch(/tools/);
  });
});
