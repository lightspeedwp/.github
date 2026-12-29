/**
 * Tests for the WordPress version fields of scripts/agents/release.agent.js (#4441).
 * Runs the real ESM entry point in plain Node, against throwaway fixture repositories.
 * Author: LightSpeed Team
 * Date: 2026-12-15
 * Related: scripts/agents/release.agent.js,
 *          agents/release-agent/includes/versionManager.cjs
 */
const { describe, it, beforeEach, afterEach } = require('node:test');
const { strict: assert } = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ENTRY = path.join(__dirname, '../../../../scripts/agents/release.agent.js');
let agentPromise;
const loadAgent = () => {
  agentPromise ??= import(pathToFileURL(ENTRY).href);
  return agentPromise;
};

describe('scripts/agents/release.agent.js WordPress fields', () => {
  let dir;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-agent-script-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const write = (name, content) => {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    return file;
  };
  const read = (name) => fs.readFileSync(path.join(dir, name), 'utf8');
  const writeChangelog = () =>
    write('CHANGELOG.md', '# Changelog\n\n## [Unreleased]\n\n### Added\n\n- Entry.\n');
  const writePlugin = (headerVersion, readmeVersion) => {
    write('.github/workflows/ci.yml', 'name: CI\n');
    write('my-plugin.php', `<?php\n/**\n * Plugin Name: P\n * Version: ${headerVersion}\n */\n`);
    write('readme.txt', `=== P ===\nStable tag: ${readmeVersion}\n`);
  };

  it('validates a plugin without a VERSION file', async () => {
    writePlugin('1.0.0', '1.0.0');
    writeChangelog();
    const { validateRelease } = await loadAgent();

    const result = await validateRelease({ repoRoot: dir, dryRun: true });

    assert.deepEqual(result.errors, []);
    assert.equal(result.valid, true);
  });

  it('blocks when the plugin header and readme disagree', async () => {
    writePlugin('1.0.0', '1.0.1');
    writeChangelog();
    const { validateRelease } = await loadAgent();

    const result = await validateRelease({ repoRoot: dir, dryRun: true });

    assert.equal(result.valid, false);
    assert.match(result.errors.join(' '), /readme\.txt: 1\.0\.1 \(expected 1\.0\.0\)/);
  });

  it('blocks when a field differs from the release version', async () => {
    writePlugin('1.0.0', '1.0.0');
    writeChangelog();
    const { validateRelease } = await loadAgent();

    const result = await validateRelease({
      repoRoot: dir,
      dryRun: true,
      expectedVersion: '1.1.0',
    });

    assert.equal(result.valid, false);
    assert.match(result.errors.join(' '), /1\.0\.0.*expected release version 1\.1\.0/);
  });

  it('bumps every WordPress field and leaves an independent package.json', async () => {
    writePlugin('1.0.0', '1.0.0');
    write('package.json', JSON.stringify({ name: 'tooling', version: '9.9.9' }, null, 2));
    const { bumpVersion } = await loadAgent();

    bumpVersion('1.1.0', { repoRoot: dir });

    assert.match(read('my-plugin.php'), /Version: 1\.1\.0/);
    assert.match(read('readme.txt'), /Stable tag: 1\.1\.0/);
    assert.equal(JSON.parse(read('package.json')).version, '9.9.9');
  });

  it('keeps writing VERSION for a control-plane repository', async () => {
    write('.github/workflows/ci.yml', 'name: CI\n');
    write('VERSION', '1.0.0\n');
    write('package.json', JSON.stringify({ version: '1.0.0' }));
    const { bumpVersion } = await loadAgent();

    bumpVersion('1.1.0', { repoRoot: dir });

    assert.equal(read('VERSION'), '1.1.0\n');
    assert.equal(JSON.parse(read('package.json')).version, '1.0.0');
  });

  it('dry-run writes nothing', async () => {
    writePlugin('1.0.0', '1.0.0');
    const { bumpVersion } = await loadAgent();

    bumpVersion('1.1.0', { repoRoot: dir, dryRun: true });

    assert.match(read('my-plugin.php'), /Version: 1\.0\.0/);
    assert.match(read('readme.txt'), /Stable tag: 1\.0\.0/);
  });

  it('stages the WordPress fields instead of VERSION', async () => {
    writePlugin('1.0.0', '1.0.0');
    const { releaseFilePaths } = await loadAgent();

    assert.deepEqual(releaseFilePaths(dir), ['my-plugin.php', 'readme.txt', 'CHANGELOG.md']);
  });

  it('stages VERSION and package.json only when declared', async () => {
    write('.release-agent.json', '{"versionFiles":["VERSION","package.json"]}');
    write('VERSION', '1.0.0\n');
    write('package.json', '{"version":"1.0.0"}');
    writePlugin('1.0.0', '1.0.0');
    const { releaseFilePaths } = await loadAgent();

    assert.deepEqual(releaseFilePaths(dir).sort(), [
      'CHANGELOG.md',
      'VERSION',
      'my-plugin.php',
      'package.json',
      'readme.txt',
    ]);
  });

  it('keeps the control-plane file list', async () => {
    write('.github/workflows/ci.yml', 'name: CI\n');
    write('VERSION', '1.0.0\n');
    const { releaseFilePaths } = await loadAgent();

    assert.deepEqual(releaseFilePaths(dir), ['VERSION', 'CHANGELOG.md']);
  });

  it('selects a component with componentPath', async () => {
    write('a.php', '<?php\n/**\n * Plugin Name: A\n * Version: 1.0.0\n */\n');
    write('b.php', '<?php\n/**\n * Plugin Name: B\n * Version: 1.0.0\n */\n');
    const { bumpVersion } = await loadAgent();

    bumpVersion('1.1.0', { repoRoot: dir, componentPath: 'b.php' });

    assert.match(read('b.php'), /Version: 1\.1\.0/);
    assert.match(read('a.php'), /Version: 1\.0\.0/);
  });
});
