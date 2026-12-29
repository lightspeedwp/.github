const { describe, it, before, after } = require('node:test');
const { strict: assert } = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const versionManager = require('../versionManager.cjs');

const testDir = path.join(__dirname, '..', '..', 'test-repos-vm');

describe('versionManager', () => {
  before(() => {
    if (!fs.existsSync(testDir)) {
      fs.mkdirSync(testDir, { recursive: true });
    }
  });

  after(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
  });

  describe('detectAllVersionFiles()', () => {
    it('should detect all version files in control-plane repo', () => {
      const dir = path.join(testDir, 'control-plane');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'VERSION'), '1.0.0');
      fs.writeFileSync(path.join(dir, 'package.json'), '{"version":"1.0.0"}');

      const repoConfig = {
        type: 'control-plane',
        root: dir,
        mainFile: null,
        readmeFile: null,
      };

      const result = versionManager.detectAllVersionFiles(repoConfig);

      assert.strictEqual(result.VERSION.current, '1.0.0');
      assert.strictEqual(result.packageJson.current, '1.0.0');
    });

    it('should detect version files in plugin repo', () => {
      const dir = path.join(testDir, 'plugin-versions');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, '.release-agent.json'), '{"versionFiles":["VERSION"]}');
      fs.writeFileSync(path.join(dir, 'VERSION'), '2.0.0');
      fs.writeFileSync(
        path.join(dir, 'plugin.php'),
        '<?php\n/**\n * Plugin Name: Test\n * Version: 2.0.0\n */\n'
      );
      fs.writeFileSync(path.join(dir, 'readme.txt'), 'Stable tag: 2.0.0');

      const repoConfig = {
        type: 'plugin',
        root: dir,
        mainFile: path.join(dir, 'plugin.php'),
        readmeFile: path.join(dir, 'readme.txt'),
      };

      const result = versionManager.detectAllVersionFiles(repoConfig);

      assert.strictEqual(result.VERSION.current, '2.0.0');
      assert.strictEqual(result.plugin.current, '2.0.0');
      assert.strictEqual(result.readme.current, '2.0.0');
    });

    it('should detect version files in theme repo', () => {
      const dir = path.join(testDir, 'theme-versions');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, '.release-agent.json'), '{"versionFiles":["VERSION"]}');
      fs.writeFileSync(path.join(dir, 'VERSION'), '3.0.0');
      fs.writeFileSync(
        path.join(dir, 'style.css'),
        '/*\n * Theme Name: Test Theme\n * Version: 3.0.0\n */\n'
      );

      const repoConfig = {
        type: 'theme',
        root: dir,
        mainFile: path.join(dir, 'style.css'),
        readmeFile: null,
      };

      const result = versionManager.detectAllVersionFiles(repoConfig);

      assert.strictEqual(result.VERSION.current, '3.0.0');
      assert.strictEqual(result.theme.current, '3.0.0');
    });

    it('should detect and bump a plugin with headers but no VERSION file', () => {
      const dir = path.join(testDir, 'plugin-no-version');
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const mainFile = path.join(dir, 'my-plugin.php');
      fs.writeFileSync(
        mainFile,
        "<?php\n/**\n * Plugin Name: My Plugin\n * Version: 1.0.0\n */\ndefine( 'MYPLUGIN_VERSION', '1.0.0' );\n"
      );

      const detected = versionManager.detectAllVersionFiles({
        root: dir,
        type: 'plugin',
        mainFile,
        readmeFile: null,
      });

      assert.strictEqual(detected.plugin.current, '1.0.0');
      assert.strictEqual(versionManager.validateVersionConsistency(detected).isConsistent, true);
      assert.strictEqual(versionManager.applyVersionBump(detected, '1.0.1').success, true);
      const raw = fs.readFileSync(mainFile, 'utf8');
      assert.match(raw, /Version: 1\.0\.1/);
      assert.match(raw, /'MYPLUGIN_VERSION', '1\.0\.1'/);
    });

    it('reads a version whose trailing spaces run past the header window', () => {
      const dir = path.join(testDir, 'plugin-window');
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const mainFile = path.join(dir, 'my-plugin.php');
      const version = '1.2.3';
      const head = '<?php\n/*\n * Plugin Name: Window\n * Description: ';
      const tail = `\n * Version: ${version}`;
      // The value ends just inside the 8 KB window; the terminating newline
      // sits beyond what the windowed read can see, after 100 spaces.
      const target = 8180;
      const pad = 'x'.repeat(target - head.length - tail.length);
      fs.writeFileSync(mainFile, head + pad + tail + ' '.repeat(100) + '\n');

      assert.strictEqual(versionManager.readVersionFromPluginFile(mainFile), version);
      // The bump must accept the same header the reader accepted.
      assert.doesNotThrow(() => versionManager.writeVersionToPluginFile(mainFile, '1.2.4'));
      assert.match(fs.readFileSync(mainFile, 'utf8'), /Version: 1\.2\.4/);
    });

    it('rejects a closing delimiter split by the header window', () => {
      const dir = path.join(testDir, 'plugin-split');
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const mainFile = path.join(dir, 'my-plugin.php');
      const head = '<?php\n/*\n * Plugin Name: Split\n * Description: ';
      const tail = '\n * Version: 1.2.3';
      // The value ends at 8180; `*/` starts at 8191: one byte is visible, one is not.
      const target = 8180;
      const pad = 'x'.repeat(target - head.length - tail.length);
      fs.writeFileSync(mainFile, head + pad + tail + ' '.repeat(11) + '*/');
      assert.throws(
        () => versionManager.writeVersionToPluginFile(mainFile, '1.2.4'),
        /would be split/
      );
    });

    it('reads back a version whose closing delimiter is cut by the header read', () => {
      const dir = path.join(testDir, 'plugin-read-cut');
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const mainFile = path.join(dir, 'my-plugin.php');
      const head = '<?php\n/*\n * Plugin Name: Cut\n * Description: ';
      const tail = '\n * Version: 1.2.9';
      const target = 8180;
      const pad = 'x'.repeat(target - head.length - tail.length);
      // 42 spaces put `*/` at 8222-8223, inside the 8224-byte read.
      fs.writeFileSync(mainFile, head + pad + tail + ' '.repeat(42) + '*/');
      // The bump makes the value one byte longer: the read then stops after `*`,
      // and the reader must look ahead instead of reporting a missing version.
      versionManager.writeVersionToPluginFile(mainFile, '1.2.10');
      assert.equal(versionManager.readVersionFromPluginFile(mainFile), '1.2.10');
    });

    it('accepts a closing delimiter wholly beyond the header window', () => {
      const dir = path.join(testDir, 'plugin-beyond');
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const mainFile = path.join(dir, 'my-plugin.php');
      const head = '<?php\n/*\n * Plugin Name: Beyond\n * Description: ';
      const tail = '\n * Version: 1.2.3';
      // `*/` starts at 8200: WordPress never sees any of it.
      const target = 8180;
      const pad = 'x'.repeat(target - head.length - tail.length);
      fs.writeFileSync(mainFile, head + pad + tail + ' '.repeat(20) + '*/');
      assert.doesNotThrow(() => versionManager.writeVersionToPluginFile(mainFile, '1.2.4'));
      // A write that silently skipped the header would not throw either.
      assert.equal(versionManager.readVersionFromPluginFile(mainFile), '1.2.4');
    });

    it('recognises the global define imported without an alias', () => {
      const dir = path.join(testDir, 'plugin-imported-define');
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const mainFile = path.join(dir, 'my-plugin.php');
      // `use function \define;` imports the global define: the constant counts.
      fs.writeFileSync(
        mainFile,
        "<?php\n/**\n * Plugin Name: My Plugin\n * Version: 1.0.0\n */\nuse function \\define;\ndefine( 'MY_PLUGIN_VERSION', '1.0.0' );\n"
      );

      const detected = versionManager.detectAllVersionFiles({
        root: dir,
        type: 'plugin',
        mainFile,
        readmeFile: null,
      });

      assert.strictEqual(versionManager.applyVersionBump(detected, '1.0.1').success, true);
      const raw = fs.readFileSync(mainFile, 'utf8');
      assert.match(raw, /'MY_PLUGIN_VERSION', '1\.0\.1'/);
    });
    it('applies a function import only after its declaration', () => {
      const dir = path.join(testDir, 'plugin-import-after-call');
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const mainFile = path.join(dir, 'my-plugin.php');
      // PHP compiles in order: the call before `use function Vendor\define;`
      // is the global define, so the constant must still be bumped. Verified
      // with php: the same order prints the global define's effect.
      fs.writeFileSync(
        mainFile,
        "<?php\n/**\n * Plugin Name: My Plugin\n * Version: 1.0.0\n */\nnamespace Plugin;\ndefine( 'MY_PLUGIN_VERSION', '1.0.0' );\nuse function Vendor\\define;\n"
      );

      const detected = versionManager.detectAllVersionFiles({
        root: dir,
        type: 'plugin',
        mainFile,
        readmeFile: null,
      });

      assert.strictEqual(versionManager.applyVersionBump(detected, '1.0.1').success, true);
      const raw = fs.readFileSync(mainFile, 'utf8');
      assert.match(raw, /'MY_PLUGIN_VERSION', '1\.0\.1'/);
    });

    it('does not apply an imported alias to a namespace-relative call', () => {
      const dir = path.join(testDir, 'plugin-relative-alias');
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const mainFile = path.join(dir, 'my-plugin.php');
      // `namespace\record(...)` resolves to Plugin\record, not the `record`
      // imported from define: only the unqualified call may be rewritten.
      fs.writeFileSync(
        mainFile,
        "<?php\n/**\n * Plugin Name: My Plugin\n * Version: 1.0.0\n */\nnamespace Plugin {\n  function record($name, $value) {}\n}\nnamespace Plugin {\n  use function \\define as record;\n  namespace\\record( 'MY_PLUGIN_VERSION', '1.0.0' );\n  record( 'MY_PLUGIN_VERSION', '1.0.0' );\n}\n"
      );

      const detected = versionManager.detectAllVersionFiles({
        root: dir,
        type: 'plugin',
        mainFile,
        readmeFile: null,
      });

      assert.strictEqual(versionManager.applyVersionBump(detected, '1.0.1').success, true);
      const raw = fs.readFileSync(mainFile, 'utf8');
      assert.match(raw, /namespace\\record\( 'MY_PLUGIN_VERSION', '1\.0\.0' \)/);
      assert.match(raw, /\n {2}record\( 'MY_PLUGIN_VERSION', '1\.0\.1' \)/);
    });
    it('recognises namespace-relative define in the global namespace', () => {
      const dir = path.join(testDir, 'plugin-relative-global');
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const mainFile = path.join(dir, 'my-plugin.php');
      // In the global namespace `namespace\define` is the built-in define.
      fs.writeFileSync(
        mainFile,
        "<?php\n/**\n * Plugin Name: My Plugin\n * Version: 1.0.0\n */\nnamespace\\define( 'MY_PLUGIN_VERSION', '1.0.0' );\n"
      );

      const detected = versionManager.detectAllVersionFiles({
        root: dir,
        type: 'plugin',
        mainFile,
        readmeFile: null,
      });

      assert.strictEqual(versionManager.applyVersionBump(detected, '1.0.1').success, true);
      const raw = fs.readFileSync(mainFile, 'utf8');
      assert.match(raw, /'MY_PLUGIN_VERSION', '1\.0\.1'/);
    });
    it('resolves namespace-relative define without the import table', () => {
      const dir = path.join(testDir, 'plugin-relative-imported');
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const mainFile = path.join(dir, 'my-plugin.php');
      // `use function Vendor\define;` rebinds the name define, but
      // `namespace\define` in the global namespace is still the built-in.
      fs.writeFileSync(
        mainFile,
        "<?php\n/**\n * Plugin Name: My Plugin\n * Version: 1.0.0\n */\nuse function Vendor\\define;\nnamespace\\define( 'MY_PLUGIN_VERSION', '1.0.0' );\n"
      );

      const detected = versionManager.detectAllVersionFiles({
        root: dir,
        type: 'plugin',
        mainFile,
        readmeFile: null,
      });

      assert.strictEqual(versionManager.applyVersionBump(detected, '1.0.1').success, true);
      const raw = fs.readFileSync(mainFile, 'utf8');
      assert.match(raw, /'MY_PLUGIN_VERSION', '1\.0\.1'/);
    });
    it('does not treat a grouped function import as the global define', () => {
      const dir = path.join(testDir, 'plugin-grouped-define');
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const mainFile = path.join(dir, 'my-plugin.php');
      // `use Vendor\{function define};` imports Vendor\define, not the built-in.
      fs.writeFileSync(
        mainFile,
        "<?php\n/**\n * Plugin Name: My Plugin\n * Version: 1.0.0\n */\nuse Vendor\\{function define};\ndefine( 'MY_PLUGIN_VERSION', '1.0.0' );\n"
      );

      const detected = versionManager.detectAllVersionFiles({
        root: dir,
        type: 'plugin',
        mainFile,
        readmeFile: null,
      });

      assert.strictEqual(versionManager.applyVersionBump(detected, '1.0.1').success, true);
      const raw = fs.readFileSync(mainFile, 'utf8');
      // The imported function is not define(): its argument is not the plugin version.
      assert.doesNotMatch(raw, /'MY_PLUGIN_VERSION', '1\.0\.1'/);
      assert.match(raw, /'MY_PLUGIN_VERSION', '1\.0\.0'/);
    });

    it('refuses to write through a main-file symlink that leaves the repository root', () => {
      const repo = path.join(testDir, 'symlink-main-repo');
      const outside = path.join(testDir, 'symlink-main-outside');
      for (const dir of [repo, outside]) fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(repo, { recursive: true });
      fs.mkdirSync(outside, { recursive: true });
      const outsideFile = path.join(outside, 'my-plugin.php');
      fs.writeFileSync(
        outsideFile,
        "<?php\n/**\n * Plugin Name: My Plugin\n * Version: 1.0.0\n */\ndefine( 'MY_PLUGIN_VERSION', '1.0.0' );\n"
      );
      const mainFile = path.join(repo, 'my-plugin.php');
      fs.symlinkSync(outsideFile, mainFile);

      assert.throws(() => {
        const detected = versionManager.detectAllVersionFiles({
          root: repo,
          type: 'plugin',
          mainFile,
          readmeFile: null,
        });
        versionManager.applyVersionBump(detected, '1.0.1');
      }, /outside the repository root/);
      assert.match(fs.readFileSync(outsideFile, 'utf8'), /Version: 1\.0\.0/);
    });

    it('refuses a coupled VERSION file that is a symlink outside the repository root', () => {
      const repo = path.join(testDir, 'symlink-coupled-repo');
      const outside = path.join(testDir, 'symlink-coupled-outside');
      for (const dir of [repo, outside]) fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(repo, { recursive: true });
      fs.mkdirSync(outside, { recursive: true });
      const outsideVersion = path.join(outside, 'VERSION');
      fs.writeFileSync(outsideVersion, '1.0.0\n');
      fs.writeFileSync(path.join(repo, '.release-agent.json'), '{"versionFiles":["VERSION"]}');
      fs.writeFileSync(
        path.join(repo, 'my-plugin.php'),
        '<?php\n/**\n * Plugin Name: My Plugin\n * Version: 1.0.0\n */\n'
      );
      fs.symlinkSync(outsideVersion, path.join(repo, 'VERSION'));

      assert.throws(
        () =>
          versionManager.detectAllVersionFiles({
            root: repo,
            type: 'plugin',
            mainFile: path.join(repo, 'my-plugin.php'),
            readmeFile: null,
          }),
        /outside the repository root/
      );
      assert.equal(fs.readFileSync(outsideVersion, 'utf8'), '1.0.0\n');
    });

    it('reads every Version files declaration from AGENTS.md', () => {
      const repo = path.join(testDir, 'coupled-multi-declaration');
      fs.rmSync(repo, { recursive: true, force: true });
      fs.mkdirSync(repo, { recursive: true });
      fs.writeFileSync(
        path.join(repo, 'AGENTS.md'),
        'Version files: VERSION\n\nSome prose between the declarations.\n\nVersion files: package.json\n'
      );
      fs.writeFileSync(path.join(repo, 'VERSION'), '1.2.3\n');
      fs.writeFileSync(path.join(repo, 'package.json'), '{"version":"1.2.3"}');
      fs.writeFileSync(
        path.join(repo, 'my-plugin.php'),
        '<?php\n/**\n * Plugin Name: My Plugin\n * Version: 1.2.3\n */\n'
      );

      const detected = versionManager.detectAllVersionFiles({
        root: repo,
        type: 'plugin',
        mainFile: path.join(repo, 'my-plugin.php'),
        readmeFile: null,
      });

      assert.strictEqual(detected.VERSION.current, '1.2.3');
      assert.strictEqual(detected.packageJson.current, '1.2.3');
    });

    it('refuses a coupled declaration that is not an array', () => {
      const repo = path.join(testDir, 'coupled-not-array');
      fs.rmSync(repo, { recursive: true, force: true });
      fs.mkdirSync(repo, { recursive: true });
      fs.writeFileSync(path.join(repo, '.release-agent.json'), '{"versionFiles":"VERSION"}');
      fs.writeFileSync(
        path.join(repo, 'my-plugin.php'),
        '<?php\n/**\n * Plugin Name: My Plugin\n * Version: 1.0.0\n */\n'
      );

      const detect = () =>
        versionManager.detectAllVersionFiles({
          root: repo,
          type: 'plugin',
          mainFile: path.join(repo, 'my-plugin.php'),
          readmeFile: null,
        });
      assert.throws(detect, /"versionFiles" must be an array/);

      fs.writeFileSync(path.join(repo, '.release-agent.json'), 'null');
      assert.throws(detect, /expected a JSON object/);

      fs.writeFileSync(path.join(repo, '.release-agent.json'), '{"versionFiles":[0]}');
      assert.throws(detect, /must be non-empty strings/);

      // An explicit null is malformed, not "no coupled files".
      fs.writeFileSync(path.join(repo, '.release-agent.json'), '{"versionFiles":null}');
      assert.throws(detect, /must be an array/);
    });

    it('skips a readme.txt that declares no Stable tag', () => {
      const repo = path.join(testDir, 'theme-plain-readme');
      fs.rmSync(repo, { recursive: true, force: true });
      fs.mkdirSync(repo, { recursive: true });
      fs.writeFileSync(path.join(repo, 'style.css'), '/*\nTheme Name: T\nVersion: 1.0.0\n*/\n');
      fs.writeFileSync(path.join(repo, 'readme.txt'), '=== T ===\n\n== Description ==\nA theme.\n');

      const detected = versionManager.detectAllVersionFiles({
        root: repo,
        type: 'theme',
        mainFile: path.join(repo, 'style.css'),
        readmeFile: path.join(repo, 'readme.txt'),
      });

      assert.strictEqual(detected.readme, undefined);
      assert.strictEqual(versionManager.applyVersionBump(detected, '1.0.1').success, true);
    });

    it('ignores a directory named readme.txt instead of crashing', () => {
      const repo = path.join(testDir, 'readme-directory');
      fs.rmSync(repo, { recursive: true, force: true });
      fs.mkdirSync(path.join(repo, 'readme.txt'), { recursive: true });
      fs.writeFileSync(
        path.join(repo, 'my-plugin.php'),
        '<?php\n/**\n * Plugin Name: My Plugin\n * Version: 1.0.0\n */\n'
      );

      const detected = versionManager.detectAllVersionFiles({
        root: repo,
        type: 'plugin',
        mainFile: path.join(repo, 'my-plugin.php'),
        readmeFile: path.join(repo, 'readme.txt'),
      });

      assert.strictEqual(detected.readme, undefined);
    });

    it('resolves a symlinked plugin main file to the same version constant', () => {
      const repo = path.join(testDir, 'symlink-main-constant');
      fs.rmSync(repo, { recursive: true, force: true });
      fs.mkdirSync(path.join(repo, 'real'), { recursive: true });
      const realFile = path.join(repo, 'real', 'my-plugin.php');
      fs.writeFileSync(
        realFile,
        "<?php\n/**\n * Plugin Name: My Plugin\n * Version: 1.0.0\n */\ndefine( 'MY_PLUGIN_VERSION', '1.0.0' );\n"
      );
      const linked = path.join(repo, 'linked.php');
      fs.symlinkSync(realFile, linked);

      const detected = versionManager.detectAllVersionFiles({
        root: repo,
        type: 'plugin',
        mainFile: linked,
        readmeFile: null,
      });
      const result = versionManager.applyVersionBump(detected, '1.0.1');

      assert.strictEqual(result.success, true, result.failed.join('; '));
      assert.match(fs.readFileSync(realFile, 'utf8'), /'MY_PLUGIN_VERSION', '1\.0\.1'/);
    });
  });

  describe('validateVersionConsistency()', () => {
    it('should validate consistent versions', () => {
      const versionMap = {
        VERSION: { path: 'VERSION', current: '1.0.0' },
        packageJson: { path: 'package.json', current: '1.0.0' },
      };

      const result = versionManager.validateVersionConsistency(versionMap);

      assert.strictEqual(result.isConsistent, true);
      assert.strictEqual(result.mismatches.length, 0);
    });

    it('should detect inconsistent versions', () => {
      const versionMap = {
        VERSION: { path: 'VERSION', current: '1.0.0' },
        packageJson: { path: 'package.json', current: '1.0.1' },
      };

      const result = versionManager.validateVersionConsistency(versionMap);

      assert.strictEqual(result.isConsistent, false);
      assert.strictEqual(result.mismatches.length, 1);
    });

    it('should return false for empty map', () => {
      const result = versionManager.validateVersionConsistency({});

      assert.strictEqual(result.isConsistent, false);
    });
  });

  describe('isValidSemVer()', () => {
    it('should validate correct SemVer', () => {
      assert.strictEqual(versionManager.isValidSemVer('1.0.0'), true);
      assert.strictEqual(versionManager.isValidSemVer('10.20.30'), true);
      assert.strictEqual(versionManager.isValidSemVer('0.0.1'), true);
    });

    it('should reject invalid SemVer', () => {
      assert.strictEqual(versionManager.isValidSemVer('1.0'), false);
      assert.strictEqual(versionManager.isValidSemVer('v1.0.0'), false);
      assert.strictEqual(versionManager.isValidSemVer('1.0.0.0'), false);
    });
  });

  describe('bumpVersion()', () => {
    it('should bump patch version', () => {
      const result = versionManager.bumpVersion('1.2.3', 'patch');
      assert.strictEqual(result, '1.2.4');
    });

    it('should bump minor version', () => {
      const result = versionManager.bumpVersion('1.2.3', 'minor');
      assert.strictEqual(result, '1.3.0');
    });

    it('should bump major version', () => {
      const result = versionManager.bumpVersion('1.2.3', 'major');
      assert.strictEqual(result, '2.0.0');
    });

    it('should throw error for invalid scope', () => {
      assert.throws(() => versionManager.bumpVersion('1.2.3', 'invalid'), /Invalid scope/);
    });
  });

  describe('getNextVersion()', () => {
    it('should return next patch version by default', () => {
      const result = versionManager.getNextVersion('1.0.0');
      assert.strictEqual(result, '1.0.1');
    });

    it('should return next minor version', () => {
      const result = versionManager.getNextVersion('1.0.0', 'minor');
      assert.strictEqual(result, '1.1.0');
    });
  });

  describe('Version file read/write', () => {
    it('should read and write VERSION file', () => {
      const dir = path.join(testDir, 'version-rw');
      fs.mkdirSync(dir, { recursive: true });
      const filePath = path.join(dir, 'VERSION');

      versionManager.writeVersionFile(filePath, '1.5.0');
      const version = versionManager.readVersionFile(filePath);

      assert.strictEqual(version, '1.5.0');
    });

    it('should read and write package.json version', () => {
      const dir = path.join(testDir, 'package-rw');
      fs.mkdirSync(dir, { recursive: true });
      const filePath = path.join(dir, 'package.json');

      fs.writeFileSync(filePath, '{"name":"test","version":"1.0.0"}');
      versionManager.writeVersionToPackageJson(filePath, '2.0.0');
      const version = versionManager.readVersionFromPackageJson(filePath);

      assert.strictEqual(version, '2.0.0');
    });

    it('should preserve tab indentation in package.json (GIT-3060)', () => {
      const dir = path.join(testDir, 'package-tabs');
      fs.mkdirSync(dir, { recursive: true });
      const filePath = path.join(dir, 'package.json');
      fs.writeFileSync(filePath, '{\n\t"name": "test",\n\t"version": "1.0.0"\n}\n');
      versionManager.writeVersionToPackageJson(filePath, '2.0.0');
      const raw = fs.readFileSync(filePath, 'utf8');
      assert.ok(raw.includes('\t"version": "2.0.0"'), 'should keep tabs');
      assert.ok(!raw.includes('  "version"'), 'should not convert to spaces');
    });

    it('reports an empty package.json version as a found value', () => {
      const dir = path.join(testDir, 'package-empty');
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"test","version":""}');
      const detected = versionManager.detectAllVersionFiles({ root: dir, type: 'control-plane' });
      assert.strictEqual(detected.packageJson.current, null);
      assert.match(
        versionManager.describeVersionProblem(detected.packageJson),
        /"" is not valid SemVer/
      );
    });

    it('rejects a non-string package.json version and names the value found', () => {
      const dir = path.join(testDir, 'package-nonstring');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"test","version":["1.0.0"]}');
      const detected = versionManager.detectAllVersionFiles({ root: dir, type: 'control-plane' });
      assert.strictEqual(detected.packageJson.current, null);
      const message = versionManager.describeVersionProblem(detected.packageJson);
      assert.match(message, /\["1\.0\.0"\]/);
      assert.doesNotMatch(message, /no version found/);
    });

    it('updates the effective version when package.json repeats the key', () => {
      const dir = path.join(testDir, 'package-duplicate');
      fs.mkdirSync(dir, { recursive: true });
      const filePath = path.join(dir, 'package.json');
      fs.writeFileSync(
        filePath,
        '{\n  "name": "test",\n  "version": "1.0.0",\n  "version": "2.0.0"\n}\n'
      );
      versionManager.writeVersionToPackageJson(filePath, '2.0.1');
      const raw = fs.readFileSync(filePath, 'utf8');
      assert.strictEqual(JSON.parse(raw).version, '2.0.1');
      assert.match(raw, /"version": "1\.0\.0"/, 'the shadowed first key stays as written');
    });

    it('should read and write plugin file version', () => {
      const dir = path.join(testDir, 'plugin-rw');
      fs.mkdirSync(dir, { recursive: true });
      const filePath = path.join(dir, 'plugin.php');

      const content = '<?php\n/**\n * Plugin Name: Test\n * Version: 1.0.0\n */\n';
      fs.writeFileSync(filePath, content);

      versionManager.writeVersionToPluginFile(filePath, '2.5.0');
      const version = versionManager.readVersionFromPluginFile(filePath);

      assert.strictEqual(version, '2.5.0');
    });

    it('should read and write theme file version', () => {
      const dir = path.join(testDir, 'theme-rw');
      fs.mkdirSync(dir, { recursive: true });
      const filePath = path.join(dir, 'style.css');

      const content = '/*\n * Theme Name: Test\n * Version: 1.0.0\n */\n';
      fs.writeFileSync(filePath, content);

      versionManager.writeVersionToThemeFile(filePath, '3.0.0');
      const version = versionManager.readVersionFromThemeFile(filePath);

      assert.strictEqual(version, '3.0.0');
    });

    it('should read and write readme.txt version', () => {
      const dir = path.join(testDir, 'readme-rw');
      fs.mkdirSync(dir, { recursive: true });
      const filePath = path.join(dir, 'readme.txt');

      fs.writeFileSync(filePath, 'Stable tag: 1.0.0\n');
      versionManager.writeVersionToReadme(filePath, '1.5.0');
      const version = versionManager.readVersionFromReadme(filePath);

      assert.strictEqual(version, '1.5.0');
    });
  });

  describe('applyVersionBump()', () => {
    it('should apply version bump to all files', () => {
      const dir = path.join(testDir, 'apply-bump');
      fs.mkdirSync(dir, { recursive: true });

      const versionFile = path.join(dir, 'VERSION');
      const packageFile = path.join(dir, 'package.json');

      fs.writeFileSync(versionFile, '1.0.0');
      fs.writeFileSync(packageFile, '{"version":"1.0.0"}');

      const versionMap = {
        VERSION: {
          path: 'VERSION',
          fullPath: versionFile,
          current: '1.0.0',
        },
        packageJson: {
          path: 'package.json',
          fullPath: packageFile,
          current: '1.0.0',
        },
      };

      const result = versionManager.applyVersionBump(versionMap, '1.0.1');

      assert.strictEqual(result.success, true);
      assert.strictEqual(result.updated.length, 2);
      assert.strictEqual(versionManager.readVersionFile(versionFile), '1.0.1');
      assert.strictEqual(versionManager.readVersionFromPackageJson(packageFile), '1.0.1');
    });

    it('should reject invalid SemVer', () => {
      const versionMap = {
        VERSION: { path: 'VERSION', fullPath: '/test' },
      };

      const result = versionManager.applyVersionBump(versionMap, 'invalid');

      assert.strictEqual(result.success, false);
    });
  });

  describe('getCurrentVersion()', () => {
    it('should return VERSION file version if present', () => {
      const versionMap = {
        VERSION: { current: '1.0.0' },
        packageJson: { current: '2.0.0' },
      };

      const result = versionManager.getCurrentVersion(versionMap);
      assert.strictEqual(result, '1.0.0');
    });

    it('should return package.json version as fallback', () => {
      const versionMap = {
        packageJson: { current: '2.0.0' },
      };

      const result = versionManager.getCurrentVersion(versionMap);
      assert.strictEqual(result, '2.0.0');
    });

    it('should return null if no version found', () => {
      const result = versionManager.getCurrentVersion({});
      assert.strictEqual(result, null);
    });
  });
});
