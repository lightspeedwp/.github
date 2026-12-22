/**
 * Phase 2 readiness: the detected WordPress fields must equal the release version.
 * Author: LightSpeed Team
 * Date: 2026-12-15
 * Related: agents/release-agent/release.agent.js,
 *          agents/release-agent/includes/versionManager.cjs
 */
const { describe, it, afterEach } = require('node:test');
const { strict: assert } = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const agent = require('../../release.agent.js');

const FIXTURES = path.join(__dirname, 'fixtures');

describe('Phase 2 readiness', () => {
  let dirs = [];
  const fixture = (name) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phase2-'));
    fs.cpSync(path.join(FIXTURES, name), dir, { recursive: true });
    dirs.push(dir);
    return dir;
  };
  afterEach(() => {
    for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
    dirs = [];
  });

  it('accepts fields that match the release version', async () => {
    const result = await agent.validateRelease({
      repoRoot: fixture('wp-plugin-no-version'),
      expectedVersion: '1.0.0',
    });

    assert.equal(result.isValid, true, result.errors.join('; '));
  });

  it('blocks when a detected field differs from the release version', async () => {
    const result = await agent.validateRelease({
      repoRoot: fixture('wp-plugin-no-version'),
      expectedVersion: '1.1.0',
    });

    assert.equal(result.isValid, false);
    assert.match(
      result.errors.join(' '),
      /my-plugin\.php: 1\.0\.0 \(expected release version 1\.1\.0\)/
    );
    assert.match(
      result.errors.join(' '),
      /readme\.txt: 1\.0\.0 \(expected release version 1\.1\.0\)/
    );
  });
});
