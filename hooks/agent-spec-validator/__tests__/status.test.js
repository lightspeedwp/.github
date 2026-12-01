const fs = require('fs');
const os = require('os');
const path = require('path');
const hook = require('../index.js');

function tmpAgentRaw(frontmatter) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asv-contract-'));
  fs.writeFileSync(path.join(dir, 'AGENT.md'), `---\n${frontmatter}\n---\n`);
  return dir;
}

function tmpAgent(status) {
  return tmpAgentRaw(
    `name: Draft Agent\ndescription: A draft agent\nversion: 1.0.0\nstatus: ${status}\nproviders:\n  - claude\n  - openai\ncapabilities:\n  - testing`
  );
}

describe('agent-spec-validator status contract', () => {
  test('accepts draft for work under development', () => {
    const dir = tmpAgent('draft');
    try {
      expect(hook.validate(dir).valid).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('rejects the unsupported in-development status', () => {
    const dir = tmpAgent('in-development');
    try {
      const result = hook.validate(dir);
      expect(result.valid).toBe(false);
      expect(result.errors.join(' ')).toMatch(/Invalid status/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test.each([
    ['name: []', "Field 'name' must be a string"],
    ['description: {}', "Field 'description' must be a string"],
    ['version: 0', 'Invalid version'],
    ['status: false', 'Invalid status'],
  ])('rejects invalid supplied value %s', (field, diagnostic) => {
    const fieldName = field.split(':', 1)[0];
    const base = [
      'name: Draft Agent',
      'description: A draft agent',
      'version: 1.0.0',
      'status: active',
      'providers:',
      '  - claude',
      '  - openai',
      'capabilities:',
      '  - testing',
    ].join('\n');
    const dir = tmpAgentRaw(base.replace(new RegExp(`^${fieldName}:.*$`, 'm'), field));
    try {
      const result = hook.validate(dir);
      expect(result.valid).toBe(false);
      expect(result.errors.join(' ')).toContain(diagnostic);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
