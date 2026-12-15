const fs = require('fs');
const os = require('os');
const path = require('path');
const hook = require('../index.js');

function tmpAgent(frontmatter) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asv-'));
  fs.writeFileSync(path.join(dir, 'AGENT.md'), `---\n${frontmatter}\n---\n\n# Agent\n`);
  return dir;
}

function tmpAgentDocument(content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asv-encoding-'));
  fs.writeFileSync(path.join(dir, 'AGENT.md'), content);
  return dir;
}

describe('agent-spec-validator', () => {
  test('valid frontmatter passes', () => {
    const dir = tmpAgent(
      [
        'name: Test Agent',
        'description: A test agent',
        'version: 1.0.0',
        'status: active',
        'providers:\n  - claude\n  - openai',
        'capabilities:\n  - testing',
      ].join('\n')
    );
    const result = hook.validate(dir);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  test.each([
    ['BOM', '\uFEFF---\nVALID\n---\n'],
    ['CRLF', '---\r\nVALID\r\n---\r\n'],
    ['delimiter whitespace', '--- \t\nVALID\n--- \t\n'],
    ['BOM + CRLF + whitespace', '\uFEFF--- \t\r\nVALID\r\n--- \t\r\n'],
  ])('accepts %s frontmatter', (_label, template) => {
    const frontmatter = [
      'name: Test Agent',
      'description: A test agent',
      'version: 1.0.0',
      'status: active',
      'providers:\n  - claude\n  - openai',
      'capabilities:\n  - testing',
    ].join('\n');
    const content = template.replace(
      'VALID',
      frontmatter.replace(/\n/g, template.includes('\r\n') ? '\r\n' : '\n')
    );
    const dir = tmpAgentDocument(content);
    try {
      expect(hook.validate(dir)).toEqual({ valid: true, errors: [], warnings: [] });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('missing AGENT.md fails', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asv-empty-'));
    const result = hook.validate(dir);
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toMatch(/AGENT.md not found/);
  });

  test.each(['null', '42', '[claude]', '2026-07-22'])(
    'rejects non-mapping frontmatter: %s',
    (frontmatter) => {
      const dir = tmpAgent(frontmatter);
      try {
        expect(hook.validate(dir)).toEqual({
          valid: false,
          errors: ['YAML frontmatter must be a mapping'],
          warnings: [],
        });
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  );

  test('missing required fields fail', () => {
    const dir = tmpAgent('name: Only Name');
    const result = hook.validate(dir);
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/description/);
    expect(result.errors.join(' ')).toMatch(/providers/);
  });

  test('invalid provider and version fail', () => {
    const dir = tmpAgent(
      [
        'name: Bad',
        'description: bad',
        'version: 2.0',
        'providers:\n  - grok',
        'capabilities:\n  - x',
      ].join('\n')
    );
    const result = hook.validate(dir);
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/Invalid providers/);
    expect(result.errors.join(' ')).toMatch(/Invalid version/);
  });

  describe('non-string diagnostics', () => {
    test.each([
      [
        'version',
        /Invalid version/,
        'version: {toString: null}\nname: Test Agent\ndescription: A test agent\nproviders:\n  - claude\ncapabilities:\n  - testing',
      ],
      [
        'status',
        /Invalid status/,
        'version: 1.0.0\nstatus: {toString: null}\nname: Test Agent\ndescription: A test agent\nproviders:\n  - claude\ncapabilities:\n  - testing',
      ],
      [
        'providers',
        /Invalid providers/,
        'version: 1.0.0\nstatus: active\nname: Test Agent\ndescription: A test agent\nproviders:\n  - {toString: null}\ncapabilities:\n  - testing',
      ],
    ])('reports a non-string %s without coercion (no throw)', (_label, diagnostic, frontmatter) => {
      const dir = tmpAgent(frontmatter);
      try {
        let result;
        expect(() => {
          result = hook.validate(dir);
        }).not.toThrow();
        expect(result.valid).toBe(false);
        expect(result.errors.join(' ')).toMatch(diagnostic);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    test('keeps the offending value in invalid-string diagnostics', () => {
      const dir = tmpAgent(
        [
          'name: Test Agent',
          'description: A test agent',
          'version: "2.0"',
          'status: active',
          'providers:\n  - claude',
          'capabilities:\n  - testing',
        ].join('\n')
      );
      try {
        expect(hook.validate(dir).errors.join(' ')).toContain("Invalid version '2.0'");
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  });
});
