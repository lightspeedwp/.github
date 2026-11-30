const fs = require('fs');
const os = require('os');
const path = require('path');
const hook = require('../index.js');

function tmpDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asa-member-'));
  for (const [name, content] of Object.entries(files)) {
    const full = path.join(dir, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return dir;
}

describe('agent-security-auditor member expressions', () => {
  test('only parsed JavaScript member expressions receive the exemption', () => {
    const dir = tmpDir({
      'real.js': 'const token = credentials.accessToken;',
      'string.js': 'const docs = "token: credentials.accessToken";',
      'template.js': 'const docs = `api_key: credentials.accessToken\nliteral`;',
      'line-comment.js': '// token: credentials.accessToken\nconst ok = true;',
      'block-comment.js': '/* api_key: credentials.accessToken */\nconst ok = true;',
      'mixed.js': 'const token = credentials.accessToken; // token: credentials.literal\n',
      'broken.js': 'const token = credentials.accessToken;\nconst = ;',
    });
    try {
      const { errors } = hook.validate(dir);
      expect(errors).toHaveLength(6);
      for (const file of [
        'string.js',
        'template.js',
        'line-comment.js',
        'block-comment.js',
        'mixed.js',
        'broken.js',
      ]) {
        expect(errors).toContain(`Hardcoded credential in ${file}:1`);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('Markdown JavaScript fences exempt only parsed runtime references', () => {
    const dir = tmpDir({
      'AGENT.md': [
        '# Examples',
        '',
        '```js',
        'const token = credentials.accessToken;',
        '```',
        '',
        '~~~javascript',
        'const key = credentials.accessToken;',
        '~~~',
        '',
        '```js',
        'const token = "credentials.accessToken";',
        '// token: credentials.literal',
        '```',
        '',
        '```python',
        'token = credentials.accessToken',
        '```',
        '',
        'token: credentials.outside',
      ].join('\n'),
    });
    try {
      const { errors } = hook.validate(dir);
      expect(errors).toEqual([
        'Hardcoded credential in AGENT.md:12',
        'Hardcoded credential in AGENT.md:13',
        'Hardcoded credential in AGENT.md:17',
        'Hardcoded credential in AGENT.md:20',
      ]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('non-JavaScript outer fences cannot grant JavaScript exemptions', () => {
    const dir = tmpDir({
      'AGENT.md': [
        '~~~yaml',
        'config: |',
        '  ```js',
        '  token: tenant.production.credential',
        '  ```',
        '~~~',
        '',
        '```js',
        'const token = credentials.accessToken;',
        '```',
      ].join('\n'),
    });
    try {
      expect(hook.validate(dir).errors).toEqual(['Hardcoded credential in AGENT.md:4']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
