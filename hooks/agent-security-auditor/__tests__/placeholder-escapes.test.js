const fs = require('fs');
const os = require('os');
const path = require('path');
const hook = require('../index.js');

// Literal two-character "\n" as it appears in JS source/docs, not a real newline.
const ESCAPED_LINE_BREAK = '\\n';
const REAL_SECRET = 'sk_live_a1b2c3d4e5f6g7h8';

describe('agent-security-auditor escaped documentation placeholders', () => {
  test.each(['changeme', 'redacted', 'my-secret', 'valid_key_pem_format', 'your-key-here'])(
    'keeps the complete placeholder %s exempt',
    (value) => {
      expect(hook.isLikelySecret(value)).toBe(false);
    }
  );

  test('flags two short alphanumeric fragments hiding a longer value', () => {
    expect(hook.isLikelySecret(`abcdefg${ESCAPED_LINE_BREAK}hijklmn`)).toBe(true);
  });

  test('keeps long ASCII symbol-only credentials eligible for detection', () => {
    expect(hook.isLikelySecret('!@!@!@!@!@!@')).toBe(true);
  });

  test('trims escaped fragments before checking placeholders', () => {
    expect(hook.isLikelySecret(`xxx${ESCAPED_LINE_BREAK}  redacted  `)).toBe(false);
  });

  test('keeps an escaped documentation example exempt', () => {
    // Mirrors agents/prompt-engineer-agent/rules/.github-rules.js:258
    expect(hook.isLikelySecret(`my-secret${ESCAPED_LINE_BREAK}✅`)).toBe(false);
  });

  test.each(['redacted', 'test', 'none', 'my-secret', 'your-key-here', 'valid_key_pem_format'])(
    'flags a real credential appended after an escaped break past %s',
    (placeholder) => {
      expect(hook.isLikelySecret(`${placeholder}${ESCAPED_LINE_BREAK}${REAL_SECRET}`)).toBe(true);
    }
  );

  test('reports a credential hidden behind an escaped break in a file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asa-escape-'));
    fs.writeFileSync(
      path.join(dir, 'example.js'),
      `const docs = "password: redacted${ESCAPED_LINE_BREAK}${REAL_SECRET}";`
    );
    try {
      expect(hook.validate(dir).errors).toEqual(['Hardcoded credential in example.js:1']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('agent-security-auditor decoration-only values', () => {
  test.each([
    ['emoji-only', '🔑'.repeat(12)],
    ['decoration-only', '✅'.repeat(8)],
  ])('flags an %s value as secret-eligible', (_label, value) => {
    expect(hook.isLikelySecret(value)).toBe(true);
  });

  test('still exempts a decoration marker inside an escaped example', () => {
    expect(hook.isLikelySecret(`my-secret${ESCAPED_LINE_BREAK}✅`)).toBe(false);
  });
});

describe('agent-security-auditor exact fixture exemptions', () => {
  test.each([
    'test-token-12345',
    'gh_test_token',
    'secret123',
    'FAKE_TOKEN_1234567890abcdef',
    'secret-key-123',
  ])('keeps the exact fixture value %s exempt', (value) => {
    expect(hook.isLikelySecret(value)).toBe(false);
  });

  test.each([
    'test-token-12345-production',
    'gh_test_token_production',
    'fake-token-12345-production',
  ])('flags near-miss value %s as secret-eligible', (value) => {
    expect(hook.isLikelySecret(value)).toBe(true);
  });
});
