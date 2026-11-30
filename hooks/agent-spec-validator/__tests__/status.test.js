const fs = require('fs');
const os = require('os');
const path = require('path');
const hook = require('../index.js');

function tmpAgent(status) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asv-status-'));
  fs.writeFileSync(
    path.join(dir, 'AGENT.md'),
    `---\nname: Draft Agent\ndescription: A draft agent\nversion: 1.0.0\nstatus: ${status}\nproviders:\n  - claude\n  - openai\ncapabilities:\n  - testing\n---\n`
  );
  return dir;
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
});
