const fs = require('fs');
const os = require('os');
const path = require('path');
const hook = require('../index.js');

function tmpDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asa-'));
  for (const [name, content] of Object.entries(files)) {
    const full = path.join(dir, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return dir;
}

describe('agent-security-auditor', () => {
  test('clean directory passes', () => {
    const dir = tmpDir({
      'AGENT.md': '# clean\nUse env vars for BASE_URL.\n',
      'claude/tools.json': '{"provider":"claude"}',
    });
    expect(hook.validate(dir).valid).toBe(true);
  });

  test('quoted hardcoded password is an error', () => {
    const dir = tmpDir({ 'config.json': '{ "password": "hunter2secret" }' });
    const result = hook.validate(dir);
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/credential/i);
  });

  test('unquoted YAML api_key is an error', () => {
    const dir = tmpDir({ 'config.yaml': 'api_key: sk_live_abc123def456\n' });
    expect(hook.validate(dir).valid).toBe(false);
  });

  test('unquoted env-style assignment is an error', () => {
    const dir = tmpDir({
      'config.md': 'API_KEY=example-not-caught\nsecret=realLongSecretValue123\n',
    });
    expect(hook.validate(dir).valid).toBe(false);
  });

  test('.env files are scanned', () => {
    const dir = tmpDir({
      '.env': 'AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMIK7MDENGbPxRfiCYEXAMPLEKEY2\n',
    });
    expect(hook.validate(dir).valid).toBe(false);
  });

  test('env-var references are not flagged', () => {
    const dir = tmpDir({
      'copilot/agent.md':
        'BASE_URL: ${{ secrets.STAGING_BASE_URL }}\napi_key: process.env.API_KEY\ntoken: ${VAULT_TOKEN}\n',
    });
    expect(hook.validate(dir).valid).toBe(true);
  });

  test('placeholder values are not flagged', () => {
    const dir = tmpDir({
      'example.md': 'password: changeme\napi_key: your-key-here\nsecret: <redacted>\n',
    });
    expect(hook.validate(dir).valid).toBe(true);
  });

  test('known runtime property references are not flagged', () => {
    const dir = tmpDir({
      'config.js':
        'const auth = { privateKey: appCredentials.privateKey, token: tokens.coderabbit_token };\n',
    });
    expect(hook.validate(dir).valid).toBe(true);
  });

  test('quoted and non-JavaScript runtime-looking credentials remain literals', () => {
    const dir = tmpDir({
      'config.js': 'const auth = { privateKey: "appCredentials.privateKey" };\n',
      'config.yaml': 'privateKey: appCredentials.privateKey\n',
      '.env': 'PRIVATE_KEY=appCredentials.privateKey\n',
    });
    const result = hook.validate(dir);
    expect(result.valid).toBe(false);
    expect(result.errors).toHaveLength(3);
  });

  test('runtime references are limited to JavaScript and fenced Markdown examples', () => {
    const dir = tmpDir({
      'example.md': '```python\nparams = {"api_key": self.api_key}\n```\n\napi_key: self.api_key\n',
    });
    const result = hook.validate(dir);
    expect(result.valid).toBe(false);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('example.md:5');
  });

  test('mismatched fence markers do not hide literals after a real closing fence', () => {
    const dir = tmpDir({
      'example.md':
        '```python\nparams = {"api_key": self.api_key}\n~~~\n```\n\napi_key: self.api_key\n',
    });
    const result = hook.validate(dir);
    expect(result.valid).toBe(false);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('example.md:6');
  });

  test('many fenced assignments preserve literal and closing fence rules', () => {
    const assignmentCount = 2000;
    const runtimeAssignments = Array.from(
      { length: assignmentCount },
      () => 'token = config.runtimeToken'
    ).join('\n');
    const dir = tmpDir({
      'example.md': [
        '````js',
        runtimeAssignments,
        '```',
        'token = config.stillFencedAfterShortCloser',
        '~~~',
        'token = config.stillFencedAfterWrongCharacter',
        'token = "config.quotedRuntimeReference"',
        '`````',
        'token = config.outsideFence',
      ].join('\n'),
    });
    const result = hook.validate(dir);
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual([
      `Hardcoded credential in example.md:${assignmentCount + 6}`,
      `Hardcoded credential in example.md:${assignmentCount + 8}`,
    ]);
  });

  test('exact repository fixture values are exempt without exempting near misses', () => {
    const dir = tmpDir({
      'config.js':
        'const values = { token: "test-token-12345", apiKey: "valid_key_pem_format", secret: "my-secret" };\n',
    });
    expect(hook.validate(dir).valid).toBe(true);
  });

  test('credential-like prefixes and arbitrary dotted strings are still flagged', () => {
    const dir = tmpDir({
      'config.js':
        'const values = { token: "test-abcdefgh12345", secret: "my-real-secret-12345", apiKey: "abcd.efgh.ijkl" };\n',
    });
    const result = hook.validate(dir);
    expect(result.valid).toBe(false);
    expect(result.errors).toHaveLength(3);
  });

  test('a single profile file can be audited', () => {
    const dir = tmpDir({ 'example.agent.md': 'password: realLongSecretValue123\n' });
    const result = hook.validate(path.join(dir, 'example.agent.md'));
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('example.agent.md');
  });

  test('SKIP directive suppresses findings but surfaces a warning', () => {
    const dir = tmpDir({
      'fixture.md': '<!-- SKIP:agent-security-auditor -->\napi_key = "AKIAEXAMPLE12345"\n',
    });
    const result = hook.validate(dir);
    expect(result.valid).toBe(true);
    expect(result.warnings.join(' ')).toMatch(/skipped/i);
  });

  test('private key block is an error', () => {
    const dir = tmpDir({
      'key.md': '-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n',
    });
    expect(hook.validate(dir).valid).toBe(false);
  });
});
