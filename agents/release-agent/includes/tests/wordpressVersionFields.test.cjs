/**
 * Tests for WordPress version fields in the release agent (#4441).
 * Covers detection fields, coupling declarations, strict values, content
 * preservation, repeat runs and restore after a late write failure.
 * Author: LightSpeed Team
 * Date: 2026-12-15
 * Related: agents/release-agent/includes/versionManager.cjs,
 *          agents/release-agent/includes/repoDetector.cjs
 */
const { describe, it, afterEach } = require('node:test');
const { strict: assert } = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const repoDetector = require('../repoDetector.cjs');
const versionManager = require('../versionManager.cjs');

const FIXTURES = path.join(__dirname, 'fixtures');

/** Copy a checked-in fixture repo into a throwaway directory. */
function copyFixture(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-fields-'));
  fs.cpSync(path.join(FIXTURES, name), dir, { recursive: true });
  return dir;
}

describe('WordPress version fields', () => {
  let dirs = [];
  const fixture = (name) => {
    const dir = copyFixture(name);
    dirs.push(dir);
    return dir;
  };
  const detect = (dir) => versionManager.detectAllVersionFiles(repoDetector.detectRepoType(dir));

  afterEach(() => {
    for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
    dirs = [];
  });

  it('declares only the plugin header and readme for a plugin with .github and no VERSION', () => {
    const map = detect(fixture('wp-plugin-no-version'));
    assert.deepEqual(Object.keys(map).sort(), ['plugin', 'readme']);
    assert.equal(map.plugin.current, '1.0.0');
    assert.equal(map.readme.current, '1.0.0');
  });

  it('declares the theme style.css and readme for a theme', () => {
    const map = detect(fixture('wp-theme-no-version'));
    assert.deepEqual(Object.keys(map).sort(), ['readme', 'theme']);
    assert.equal(map.theme.current, '1.0.0');
  });

  it('bumps every declared field together', () => {
    const dir = fixture('wp-plugin-no-version');
    const map = detect(dir);
    const result = versionManager.applyVersionBump(map, '1.1.0');

    assert.equal(result.success, true, result.failed.join('; '));
    assert.match(fs.readFileSync(path.join(dir, 'my-plugin.php'), 'utf8'), /Version: 1\.1\.0/);
    assert.match(fs.readFileSync(path.join(dir, 'readme.txt'), 'utf8'), /Stable tag: 1\.1\.0/);
  });

  it('ignores an independent package.json', () => {
    const dir = fixture('wp-plugin-independent-package');
    const map = detect(dir);
    assert.equal(map.packageJson, undefined);

    const result = versionManager.applyVersionBump(map, '1.1.0');
    assert.equal(result.success, true, result.failed.join('; '));
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version,
      '9.9.9'
    );
  });

  it('includes VERSION and package.json when .release-agent.json declares them coupled', () => {
    const dir = fixture('wp-plugin-coupled');
    const map = detect(dir);
    assert.deepEqual(Object.keys(map).sort(), ['VERSION', 'packageJson', 'plugin', 'readme']);

    const result = versionManager.applyVersionBump(map, '1.1.0');
    assert.equal(result.success, true, result.failed.join('; '));
    assert.equal(fs.readFileSync(path.join(dir, 'VERSION'), 'utf8'), '1.1.0\n');
    const originalPackage = fs.readFileSync(
      path.join(FIXTURES, 'wp-plugin-coupled/package.json'),
      'utf8'
    );
    assert.equal(
      fs.readFileSync(path.join(dir, 'package.json'), 'utf8'),
      originalPackage.replace('"1.0.0"', '"1.1.0"'),
      'package.json formatting is preserved'
    );
  });

  it('reads the coupling declaration from AGENTS.md', () => {
    const dir = fixture('wp-plugin-no-version');
    fs.writeFileSync(path.join(dir, 'VERSION'), '1.0.0\n');
    fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Rules\n\nVersion files: VERSION\n');

    const map = detect(dir);
    assert.ok(map.VERSION, 'VERSION is declared coupled in AGENTS.md');
  });

  it('fails on Stable tag trunk', () => {
    const dir = fixture('wp-theme-readme-trunk');
    const map = detect(dir);
    const consistency = versionManager.validateVersionConsistency(map);

    assert.equal(consistency.isConsistent, false);
    assert.match(consistency.mismatches.join(' '), /trunk/);

    const result = versionManager.applyVersionBump(map, '1.1.0');
    assert.equal(result.success, false);
    assert.match(result.failed.join(' '), /trunk/);
  });

  it('fails on a malformed Version and Stable tag', () => {
    const dir = fixture('wp-plugin-malformed');
    const map = detect(dir);
    const consistency = versionManager.validateVersionConsistency(map);

    assert.equal(consistency.isConsistent, false);
    assert.match(consistency.mismatches.join(' '), /"1\.0" is not valid SemVer/);

    const result = versionManager.applyVersionBump(map, '1.1.0');
    assert.equal(result.success, false);
  });

  it('fails on duplicate Version headers', () => {
    const dir = fixture('wp-plugin-duplicate-version');
    const map = detect(dir);
    const consistency = versionManager.validateVersionConsistency(map);

    assert.equal(consistency.isConsistent, false);
    assert.match(consistency.mismatches.join(' '), /2 Version headers/);
    assert.equal(versionManager.applyVersionBump(map, '1.1.0').success, false);
  });

  it('fails on a Version header after the 8 KB window', () => {
    const dir = fixture('wp-plugin-late-version');
    const map = detect(dir);
    const consistency = versionManager.validateVersionConsistency(map);

    assert.equal(consistency.isConsistent, false);
    assert.match(consistency.mismatches.join(' '), /8192-byte window/);
  });

  it('accepts a prerelease in every field', () => {
    const dir = fixture('wp-plugin-prerelease');
    const map = detect(dir);
    assert.equal(versionManager.validateVersionConsistency(map).isConsistent, true);

    const result = versionManager.applyVersionBump(map, '1.0.0');
    assert.equal(result.success, true, result.failed.join('; '));
    assert.match(fs.readFileSync(path.join(dir, 'my-plugin.php'), 'utf8'), /Version: 1\.0\.0\n/);
  });

  it('ignores build metadata when comparing fields', () => {
    const map = {
      plugin: { path: 'p.php', fullPath: 'p.php', current: '1.0.0+build.5' },
      readme: { path: 'readme.txt', fullPath: 'readme.txt', current: '1.0.0' },
    };
    const consistency = versionManager.validateVersionConsistency(map);

    assert.equal(consistency.isConsistent, true);
  });

  it('preserves CRLF line endings, Unicode text and every other byte', () => {
    const dir = fixture('wp-plugin-crlf-unicode');
    const files = ['my-plugin.php', 'readme.txt'];
    const before = Object.fromEntries(
      files.map((file) => [file, fs.readFileSync(path.join(dir, file), 'utf8')])
    );

    const result = versionManager.applyVersionBump(detect(dir), '1.1.0');
    assert.equal(result.success, true, result.failed.join('; '));

    for (const file of files) {
      const after = fs.readFileSync(path.join(dir, file), 'utf8');
      assert.equal(after.replace(/\r\n/g, '').includes('\n'), false, `${file} keeps CRLF`);
      assert.equal(after.replace(/1\.1\.0/g, '1.0.0'), before[file], `${file} keeps its bytes`);
    }
    assert.match(fs.readFileSync(path.join(dir, 'my-plugin.php'), 'utf8'), /Café Éditeur/);
  });

  it('changes nothing on a repeat run', () => {
    const dir = fixture('wp-plugin-coupled');
    const map = detect(dir);
    assert.equal(versionManager.applyVersionBump(map, '1.1.0').success, true);
    const afterFirst = Object.fromEntries(
      ['VERSION', 'package.json', 'my-plugin.php', 'readme.txt'].map((file) => [
        file,
        fs.readFileSync(path.join(dir, file), 'utf8'),
      ])
    );

    const second = versionManager.applyVersionBump(map, '1.1.0');
    assert.equal(second.success, true);
    assert.deepEqual(second.updated, []);
    for (const [file, content] of Object.entries(afterFirst)) {
      assert.equal(fs.readFileSync(path.join(dir, file), 'utf8'), content, file);
    }
  });

  it('restores every written file when a later write fails', () => {
    const dir = fixture('wp-plugin-coupled');
    const map = detect(dir);
    const before = Object.fromEntries(
      ['VERSION', 'package.json', 'my-plugin.php', 'readme.txt'].map((file) => [
        file,
        fs.readFileSync(path.join(dir, file)),
      ])
    );

    const realWrite = fs.writeFileSync;
    let failedOnce = false;
    fs.writeFileSync = (file, ...args) => {
      if (!failedOnce && String(file).endsWith('readme.txt')) {
        failedOnce = true;
        // A real failed write can leave partial content behind.
        realWrite.call(fs, file, 'partial');
        throw new Error('disk full');
      }
      return realWrite.call(fs, file, ...args);
    };
    let result;
    try {
      result = versionManager.applyVersionBump(map, '1.1.0');
    } finally {
      fs.writeFileSync = realWrite;
    }

    assert.equal(result.success, false);
    assert.match(result.failed.join(' '), /readme\.txt.*disk full/);
    assert.deepEqual(result.updated, []);
    assert.deepEqual(result.restored.sort(), [
      'VERSION',
      'my-plugin.php',
      'package.json',
      'readme.txt',
    ]);
    for (const [file, bytes] of Object.entries(before)) {
      assert.deepEqual(fs.readFileSync(path.join(dir, file)), bytes, `${file} restored`);
    }
  });

  it('ignores a VERSION file that is not declared coupled', () => {
    const dir = fixture('wp-plugin-independent-package');
    fs.writeFileSync(path.join(dir, 'VERSION'), '1.0.0\n');

    const map = detect(dir);

    assert.equal(map.VERSION, undefined);
    assert.equal(versionManager.applyVersionBump(map, '1.1.0').success, true);
    assert.equal(fs.readFileSync(path.join(dir, 'VERSION'), 'utf8'), '1.0.0\n');
  });

  it('records a problem for each declared coupled file that is missing', () => {
    const dir = fixture('wp-plugin-no-version');
    fs.writeFileSync(
      path.join(dir, '.release-agent.json'),
      JSON.stringify({ versionFiles: ['VERSION', 'package.json'] })
    );

    const map = detect(dir);

    assert.match(map.VERSION.problem, /declared as coupled, but the file is missing/);
    assert.match(map.packageJson.problem, /declared as coupled, but the file is missing/);
    const consistency = versionManager.validateVersionConsistency(map);
    assert.equal(consistency.isConsistent, false);
    assert.match(
      consistency.mismatches.join(' '),
      /VERSION: declared as coupled, but the file is missing/
    );
    assert.equal(versionManager.applyVersionBump(map, '1.1.0').success, false);
  });

  it('repairs a stale owned version constant on a repeat request', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-fields-constant-'));
    dirs.push(dir);
    const mainFile = path.join(dir, 'my-plugin.php');
    fs.writeFileSync(
      mainFile,
      "<?php\n/**\n * Plugin Name: My Plugin\n * Version: 1.1.0\n */\ndefine( 'MY_PLUGIN_VERSION', '1.0.0' );\n"
    );
    fs.writeFileSync(path.join(dir, 'readme.txt'), 'Stable tag: 1.1.0\n');
    const map = versionManager.detectAllVersionFiles({
      root: dir,
      type: 'plugin',
      mainFile,
      readmeFile: path.join(dir, 'readme.txt'),
    });

    const result = versionManager.applyVersionBump(map, '1.1.0');

    assert.equal(result.success, true, result.failed.join('; '));
    assert.match(fs.readFileSync(mainFile, 'utf8'), /'MY_PLUGIN_VERSION', '1\.1\.0'/);
  });

  it('repairs a stale owned version constant when bumping to a new version', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-fields-constant-'));
    dirs.push(dir);
    const mainFile = path.join(dir, 'my-plugin.php');
    fs.writeFileSync(
      mainFile,
      "<?php\n/**\n * Plugin Name: My Plugin\n * Version: 1.1.0\n */\ndefine( 'MY_PLUGIN_VERSION', '1.0.0' );\n"
    );
    const map = versionManager.detectAllVersionFiles({
      root: dir,
      type: 'plugin',
      mainFile,
      readmeFile: null,
    });

    const result = versionManager.applyVersionBump(map, '1.2.0');

    assert.equal(result.success, true, result.failed.join('; '));
    const raw = fs.readFileSync(mainFile, 'utf8');
    assert.match(raw, /Version: 1\.2\.0/);
    assert.match(raw, /'MY_PLUGIN_VERSION', '1\.2\.0'/);
  });

  it('treats an absent optional version constant as complete', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-fields-constant-'));
    dirs.push(dir);
    const mainFile = path.join(dir, 'my-plugin.php');
    fs.writeFileSync(mainFile, '<?php\n/**\n * Plugin Name: My Plugin\n * Version: 1.1.0\n */\n');
    const map = versionManager.detectAllVersionFiles({
      root: dir,
      type: 'plugin',
      mainFile,
      readmeFile: null,
    });

    const result = versionManager.applyVersionBump(map, '1.1.0');

    assert.equal(result.success, true);
    assert.deepEqual(result.updated, []);
  });

  it('records a missing coupled file declared in AGENTS.md', () => {
    const dir = fixture('wp-plugin-no-version');
    fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Rules\n\nVersion files: VERSION\n');

    const map = detect(dir);

    assert.match(map.VERSION.problem, /declared as coupled, but the file is missing/);
    assert.equal(versionManager.applyVersionBump(map, '1.1.0').success, false);
  });

  it('refuses two owned constants when their values differ', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-fields-constant-'));
    dirs.push(dir);
    const mainFile = path.join(dir, 'my-plugin.php');
    fs.writeFileSync(
      mainFile,
      "<?php\n/**\n * Plugin Name: My Plugin\n * Version: 1.0.0\n */\ndefine( 'MY_PLUGIN_VERSION', '1.0.0' );\ndefine( 'MYPLUGIN_VERSION', '2.0.0' );\n"
    );
    const map = versionManager.detectAllVersionFiles({
      root: dir,
      type: 'plugin',
      mainFile,
      readmeFile: null,
    });
    const before = fs.readFileSync(mainFile, 'utf8');

    const result = versionManager.applyVersionBump(map, '1.0.1');

    assert.equal(result.success, false);
    assert.match(
      result.failed.join(' '),
      /cannot tell which of MY_PLUGIN_VERSION, MYPLUGIN_VERSION is the plugin version/
    );
    assert.equal(fs.readFileSync(mainFile, 'utf8'), before, 'no file was changed');
  });

  it('leaves a requirement constant alone when the plugin has no owned constant', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-fields-constant-'));
    dirs.push(dir);
    const mainFile = path.join(dir, 'minimum-php.php');
    fs.writeFileSync(
      mainFile,
      "<?php\n/**\n * Plugin Name: Minimum PHP\n * Version: 1.0.0\n */\ndefine( 'MIN_PHP_VERSION', '1.0.0' );\n"
    );
    const map = versionManager.detectAllVersionFiles({
      root: dir,
      type: 'plugin',
      mainFile,
      readmeFile: null,
    });

    const result = versionManager.applyVersionBump(map, '1.0.1');

    assert.equal(result.success, true, result.failed.join('; '));
    const raw = fs.readFileSync(mainFile, 'utf8');
    assert.match(raw, /Version: 1\.0\.1/);
    assert.match(raw, /'MIN_PHP_VERSION', '1\.0\.0'/);
  });

  it('accepts a coupling declaration symlink that stays inside the repository', () => {
    const dir = fixture('wp-plugin-no-version');
    const componentDir = path.join(dir, 'nested');
    fs.mkdirSync(componentDir);
    fs.copyFileSync(path.join(dir, 'my-plugin.php'), path.join(componentDir, 'my-plugin.php'));
    fs.writeFileSync(path.join(dir, 'AGENTS.md'), 'Version files: VERSION\n');
    fs.writeFileSync(path.join(componentDir, 'VERSION'), '1.0.0\n');
    fs.symlinkSync(path.join('..', 'AGENTS.md'), path.join(componentDir, 'AGENTS.md'));

    const map = versionManager.detectAllVersionFiles({
      root: dir,
      componentRoot: componentDir,
      type: 'plugin',
      mainFile: path.join(componentDir, 'my-plugin.php'),
      readmeFile: null,
    });

    assert.equal(map.VERSION.current, '1.0.0');
  });

  it('fails on a malformed coupling declaration', () => {
    const dir = fixture('wp-plugin-no-version');
    fs.writeFileSync(path.join(dir, '.release-agent.json'), '{not json');

    assert.throws(() => detect(dir), /\.release-agent\.json/);
  });

  it('bumps a nested component selected by componentPath', () => {
    const dir = fixture('wp-nested');
    const target = repoDetector.detectRepoType(dir, {
      componentPath: 'plugins/inner-plugin',
    });
    const map = versionManager.detectAllVersionFiles(target);
    assert.equal(map.plugin.current, '1.0.0');

    const result = versionManager.applyVersionBump(map, '1.1.0');

    assert.equal(result.success, true, result.failed.join('; '));
    assert.match(
      fs.readFileSync(path.join(dir, 'plugins/inner-plugin/inner-plugin.php'), 'utf8'),
      /Version: 1\.1\.0/
    );
  });
});
