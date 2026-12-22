/**
 * Tests for WordPress component detection in the release agent.
 * Covers wordpressComponents.cjs: header evidence, ambiguity, explicit paths,
 * nested components and readme discovery.
 * Author: LightSpeed Team
 * Date: 2026-12-15
 * Related: agents/release-agent/includes/wordpressComponents.cjs,
 *          agents/release-agent/includes/repoDetector.cjs
 */
const { describe, it, afterEach } = require('node:test');
const { strict: assert } = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const components = require('../wordpressComponents.cjs');

const FIXTURES = path.join(__dirname, 'fixtures');

/** Copy a checked-in fixture repo into a throwaway directory. */
function copyFixture(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-components-'));
  fs.cpSync(path.join(FIXTURES, name), dir, { recursive: true });
  return dir;
}

describe('wordpressComponents', () => {
  let dirs = [];
  const fixture = (name) => {
    const dir = copyFixture(name);
    dirs.push(dir);
    return dir;
  };

  afterEach(() => {
    for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
    dirs = [];
  });

  describe('listRootComponents()', () => {
    it('finds a plugin at the root without a VERSION file', () => {
      const dir = fixture('wp-plugin-no-version');
      const result = components.listRootComponents(dir);

      assert.equal(result.plugins.length, 1);
      assert.equal(result.themes.length, 0);
      assert.match(result.plugins[0].mainFile, /my-plugin\.php$/);
      assert.match(result.plugins[0].readmeFile, /readme\.txt$/);
    });

    it('finds a theme at the root without a VERSION file', () => {
      const dir = fixture('wp-theme-no-version');
      const result = components.listRootComponents(dir);

      assert.equal(result.plugins.length, 0);
      assert.equal(result.themes.length, 1);
      assert.match(result.themes[0].mainFile, /style\.css$/);
    });

    it('reports every root file that declares a plugin header', () => {
      const dir = fixture('wp-plugin-two-headers');
      const result = components.listRootComponents(dir);

      assert.equal(result.plugins.length, 2);
      const names = result.plugins.map((p) => path.basename(p.mainFile)).sort();
      assert.deepEqual(names, ['a-plugin.php', 'b-plugin.php']);
    });

    it('does not treat a prose mention of Plugin Name as a header', () => {
      const dir = fixture('wp-plugin-no-version');
      fs.writeFileSync(path.join(dir, 'notes.php'), '<?php\n// this is not Plugin Name: Fake\n');
      const result = components.listRootComponents(dir);

      assert.equal(result.plugins.length, 1);
    });
  });

  describe('detectComponent()', () => {
    it('detects a plugin when .github and no VERSION exist', () => {
      const dir = fixture('wp-plugin-no-version');
      const component = components.detectComponent(dir);

      assert.equal(component.type, 'plugin');
      assert.match(component.mainFile, /my-plugin\.php$/);
    });

    it('detects a theme when .github and no VERSION exist', () => {
      const dir = fixture('wp-theme-no-version');
      const component = components.detectComponent(dir);

      assert.equal(component.type, 'theme');
      assert.match(component.mainFile, /style\.css$/);
    });

    it('returns null when nothing is declared at the root', () => {
      const dir = fixture('wp-nested');
      assert.equal(components.detectComponent(dir), null);
    });

    it('stops when a plugin and a theme are both declared', () => {
      const dir = fixture('wp-plugin-no-version');
      fs.writeFileSync(path.join(dir, 'style.css'), '/*\nTheme Name: Mixed\nVersion: 1.0.0\n*/\n');

      assert.throws(() => components.detectComponent(dir), /Multiple release components/);
    });

    it('stops when two plugin headers are declared', () => {
      const dir = fixture('wp-plugin-two-headers');
      assert.throws(() => components.detectComponent(dir), /Multiple release components/);
    });

    it('selects one component from an explicit file path', () => {
      const dir = fixture('wp-plugin-two-headers');
      const component = components.detectComponent(dir, { componentPath: 'b-plugin.php' });

      assert.equal(component.type, 'plugin');
      assert.match(component.mainFile, /b-plugin\.php$/);
    });

    it('keeps the readme when an explicit file selects the component', () => {
      const dir = fixture('wp-plugin-no-version');
      const component = components.detectComponent(dir, { componentPath: 'my-plugin.php' });

      assert.match(component.readmeFile, /readme\.txt$/);
    });

    it('refuses a path outside the repository root', () => {
      const dir = fixture('wp-plugin-no-version');

      assert.throws(
        () => components.detectComponent(dir, { componentPath: '../outside.php' }),
        /escapes the repository root/
      );
    });

    it('refuses an explicit component file that is a symlink outside the repository root', () => {
      const dir = fixture('wp-plugin-no-version');
      const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-components-outside-'));
      dirs.push(outside);
      fs.writeFileSync(
        path.join(outside, 'outside.php'),
        '<?php\n/**\n * Plugin Name: Outside\n * Version: 1.0.0\n */\n'
      );
      fs.symlinkSync(path.join(outside, 'outside.php'), path.join(dir, 'linked.php'));

      assert.throws(
        () => components.detectComponent(dir, { componentPath: 'linked.php' }),
        /resolves outside the repository root/
      );
    });

    it('refuses a readme that is a symlink outside the repository root', () => {
      const dir = fixture('wp-plugin-no-version');
      const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-components-outside-'));
      dirs.push(outside);
      fs.writeFileSync(path.join(outside, 'readme.txt'), 'Stable tag: 1.0.0\n');
      fs.rmSync(path.join(dir, 'readme.txt'));
      fs.symlinkSync(path.join(outside, 'readme.txt'), path.join(dir, 'readme.txt'));

      assert.throws(
        () => components.detectComponent(dir, { componentPath: 'my-plugin.php' }),
        /resolves outside the repository root/
      );
    });

    it('selects a component under a directory whose name starts with two dots', () => {
      const dir = fixture('wp-plugin-no-version');
      fs.mkdirSync(path.join(dir, '..hidden'));
      fs.copyFileSync(
        path.join(dir, 'my-plugin.php'),
        path.join(dir, '..hidden', 'hidden-plugin.php')
      );

      const component = components.detectComponent(dir, {
        componentPath: path.join('..hidden', 'hidden-plugin.php'),
      });

      assert.match(component.mainFile, /hidden-plugin\.php$/);
    });

    it('keeps a symlinked component selectable when it resolves inside the repository root', () => {
      const dir = fixture('wp-plugin-no-version');
      fs.mkdirSync(path.join(dir, 'real'));
      fs.renameSync(path.join(dir, 'my-plugin.php'), path.join(dir, 'real', 'my-plugin.php'));
      fs.symlinkSync(path.join(dir, 'real', 'my-plugin.php'), path.join(dir, 'linked.php'));

      const component = components.detectComponent(dir, { componentPath: 'linked.php' });

      assert.match(component.mainFile, /linked\.php$/);
    });

    it('accepts a readme symlink that stays inside the repository when selecting a directory', () => {
      const dir = fixture('wp-plugin-no-version');
      const componentDir = path.join(dir, 'plugin-dir');
      fs.mkdirSync(componentDir);
      fs.copyFileSync(path.join(dir, 'my-plugin.php'), path.join(componentDir, 'my-plugin.php'));
      fs.symlinkSync(path.join('..', 'readme.txt'), path.join(componentDir, 'readme.txt'));

      const component = components.detectComponent(dir, { componentPath: 'plugin-dir' });

      assert.match(component.readmeFile, /readme\.txt$/);
    });

    it('stops on an unreadable header file', { skip: process.getuid?.() === 0 }, () => {
      const dir = fixture('wp-plugin-no-version');
      const file = path.join(dir, 'my-plugin.php');
      fs.chmodSync(file, 0o000);
      try {
        assert.throws(
          () => components.listRootComponents(dir),
          /Cannot read WordPress header file/
        );
      } finally {
        fs.chmodSync(file, 0o644);
      }
    });

    it('selects one component from an explicit directory path', () => {
      const dir = fixture('wp-nested');
      const component = components.detectComponent(dir, {
        componentPath: path.join('plugins', 'inner-plugin'),
      });

      assert.equal(component.type, 'plugin');
      assert.match(component.mainFile, /inner-plugin\.php$/);
    });

    it('fails when the explicit path does not exist', () => {
      const dir = fixture('wp-plugin-no-version');
      assert.throws(() => components.detectComponent(dir, { componentPath: 'missing' }), /missing/);
    });

    it('fails when the explicit path holds several components', () => {
      const dir = fixture('wp-plugin-two-headers');
      assert.throws(
        () => components.detectComponent(dir, { componentPath: '.' }),
        /Multiple release components/
      );
    });
  });

  describe('findNestedComponents()', () => {
    it('reports a component below the root', () => {
      const dir = fixture('wp-nested');
      const found = components.findNestedComponents(dir);

      assert.equal(found.length, 1);
      assert.match(found[0], /inner-plugin\.php$/);
    });

    it('does not report anything when the component is at the root', () => {
      const dir = fixture('wp-plugin-no-version');
      assert.deepEqual(components.findNestedComponents(dir), []);
    });
  });

  describe('toRepoConfig()', () => {
    it('keeps the git root and lists the declared files', () => {
      const dir = fixture('wp-plugin-no-version');
      const component = components.detectComponent(dir);
      const config = components.toRepoConfig(component, dir);

      assert.equal(config.type, 'plugin');
      assert.equal(config.root, dir);
      assert.equal(config.workspace, null);
      assert.deepEqual(config.versionFiles.sort(), ['my-plugin.php', 'readme.txt'].sort());
      assert.equal(config.readmeFile, path.join(dir, 'readme.txt'));
    });

    it('configures a nested component relative to the git root', () => {
      const repoDetector = require('../repoDetector.cjs');
      const dir = fixture('wp-nested');
      const component = components.detectComponent(dir, {
        componentPath: 'plugins/inner-plugin',
      });
      const config = components.toRepoConfig(component, dir);

      assert.equal(config.root, dir);
      assert.deepEqual(config.versionFiles, ['plugins/inner-plugin/inner-plugin.php']);
      assert.equal(repoDetector.isValidRepoStructure(config), true);
    });

    it('lists VERSION only when it sits beside the nested component', () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nested-version-'));
      try {
        const componentDir = path.join(dir, 'plugins', 'foo');
        fs.mkdirSync(componentDir, { recursive: true });
        fs.writeFileSync(
          path.join(componentDir, 'foo.php'),
          '<?php\n/**\n * Plugin Name: Foo\n * Version: 1.0.0\n */\n'
        );
        fs.writeFileSync(path.join(dir, 'VERSION'), '1.0.0\n');
        const component = components.detectComponent(dir, { componentPath: 'plugins/foo' });

        // A VERSION at the git root is not the component's: versionManager reads
        // coupled files from the component root.
        assert.deepEqual(components.toRepoConfig(component, dir).versionFiles, [
          'plugins/foo/foo.php',
        ]);

        fs.writeFileSync(path.join(componentDir, 'VERSION'), '1.0.0\n');
        assert.deepEqual(components.toRepoConfig(component, dir).versionFiles, [
          'plugins/foo/foo.php',
          'plugins/foo/VERSION',
        ]);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  });
});
