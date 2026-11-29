const fs = require('fs');
const os = require('os');
const path = require('path');
const hook = require('../index.js');

function writeProfile(filePath, frontmatter, lineEnding = '\n') {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const content = frontmatter.replace(/\n/g, lineEnding);
  fs.writeFileSync(
    filePath,
    `---${lineEnding}${content}${lineEnding}---${lineEnding}${lineEnding}# Agent${lineEnding}`
  );
}

function tmpAgent(frontmatter, lineEnding) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asv-'));
  writeProfile(path.join(dir, 'sample-agent.agent.md'), frontmatter, lineEnding);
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

  test('accepts CRLF frontmatter delimiter line endings', () => {
    const result = hook.validate(tmpAgent(validFrontmatter, '\r\n'));
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  test('accepts a UTF-8 BOM and spaces after the opening delimiter', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asv-'));
    fs.writeFileSync(
      path.join(dir, 'sample-agent.agent.md'),
      `${String.fromCharCode(0xfeff)}---  \n${validFrontmatter}\n---\n\n# Agent\n`
    );
    const result = hook.validate(dir);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  test('keeps an unquoted YYYY-MM-DD last_updated as a string', () => {
    const result = hook.validate(
      tmpAgent(validFrontmatter.replace('last_updated: "2026-11-27"', 'last_updated: 2026-11-27'))
    );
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

  test('accepts governed optional values and open extension properties', () => {
    const optionalFields = [
      'status: active',
      'permissions: [read]',
      'model: Claude Sonnet 4.6',
      'mode: conversation',
      'domain: governance',
      'stability: stable',
      'handoffs:',
      '  - label: Review',
      '    agent: reviewer',
      '    prompt: Review the change.',
      '    send: false',
      'owners: [LightSpeed Team]',
      'tags: [agents, validation]',
      'extraDomains: [generic]',
      'deprecated: false',
      'replacement: agents/replacement.agent.md',
      'labels: [type:agent]',
      'target: vscode',
      'visibility: public',
      'id: legacy-reviewer',
      'context_window: 8192',
      'temperature: 0.2',
      'max_tokens: 1024',
      'custom_extension:',
      '  any: [true, 42]',
    ].join('\n');
    const result = hook.validate(tmpAgent(`${validFrontmatter}\n${optionalFields}`));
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

  test.each([
    ['unknown permission', 'permissions: [bogus]', 'permissions'],
    ['scalar permissions', 'permissions: read', 'permissions'],
    ['numeric model', 'model: 42', 'model'],
    ['unknown mode', 'mode: bogus', 'mode'],
    ['unknown domain', 'domain: bogus', 'domain'],
    ['unsupported stability', 'stability: deprecated', 'stability'],
    ['scalar handoffs', 'handoffs: reviewer', 'handoffs'],
    ['handoff missing label', 'handoffs:\n  - agent: reviewer\n    prompt: Review.', 'handoffs'],
    [
      'non-boolean handoff send',
      'handoffs:\n  - label: Review\n    agent: reviewer\n    prompt: Review.\n    send: "false"',
      'handoffs',
    ],
    ['scalar owners', 'owners: LightSpeed Team', 'owners'],
    ['too many tags', 'tags: [a, b, c, d, e, f, g, h, i]', 'tags'],
    ['scalar extraDomains', 'extraDomains: generic', 'extraDomains'],
    ['non-boolean deprecated', 'deprecated: "false"', 'deprecated'],
    ['numeric replacement', 'replacement: 42', 'replacement'],
    ['scalar labels', 'labels: type:agent', 'labels'],
    ['unknown target', 'target: bogus', 'target'],
    ['unknown visibility', 'visibility: bogus', 'visibility'],
    ['numeric id', 'id: 42', 'id'],
    ['string context window', 'context_window: "8192"', 'context_window'],
    ['fractional context window', 'context_window: 8192.5', 'context_window'],
    ['temperature below minimum', 'temperature: -0.1', 'temperature'],
    ['temperature above maximum', 'temperature: 2.1', 'temperature'],
    ['string max tokens', 'max_tokens: "1024"', 'max_tokens'],
    ['fractional max tokens', 'max_tokens: 1024.5', 'max_tokens'],
    ['impossible creation date', 'created_date: "2026-02-30"', 'created_date'],
    ['list-valued author', 'author: [LightSpeed Team]', 'author'],
  ])('rejects %s through the canonical schema', (_label, optionalField, field) => {
    const result = hook.validate(tmpAgent(`${validFrontmatter}\n${optionalField}`));
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain(field);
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
