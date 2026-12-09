const { describe, it } = require('node:test');
const { strict: assert } = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

describe('githubOps legacy guard', () => {
  it('does not use execSync or define executeGh', () => {
    const filePath = path.join(__dirname, '..', 'githubOps.cjs');
    const src = fs.readFileSync(filePath, 'utf8');
    assert.ok(!/\bexecSync\b/.test(src), 'should not use execSync');
    assert.ok(!/function\s+executeGh\s*\(/.test(src), 'should not define executeGh');
  });
});
