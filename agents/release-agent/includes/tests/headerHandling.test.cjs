/**
 * Tests for WordPress header handling in the release agent.
 * Covers headerPatterns.cjs, repoDetector.cjs and versionManager.cjs.
 * Author: LightSpeed Team
 * Date: 2026-12-07
 * Related: agents/release-agent/includes/headerPatterns.cjs,
 *          agents/release-agent/includes/repoDetector.cjs,
 *          agents/release-agent/includes/versionManager.cjs
 */
const { describe, it, beforeEach, afterEach } = require('node:test');
const { strict: assert } = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const versionManager = require('../versionManager.cjs');
const repoDetector = require('../repoDetector.cjs');

describe('WordPress header handling', () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hdr-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const write = (name, body) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, body);
    return file;
  };

  it('finds a plugin whose header field has WordPress\'s "@" prefix', () => {
    const file = write('p.php', '<?php\n/**\n * @Plugin Name: P\n * @Version: 1.2.3\n */\n');
    assert.equal(repoDetector.findPluginFile(dir), file);
    assert.equal(versionManager.readVersionFromPluginFile(file), '1.2.3');
    versionManager.writeVersionToPluginFile(file, '1.3.0');
    assert.match(fs.readFileSync(file, 'utf8'), /\* @Version: 1\.3\.0\n/);
  });

  it('does not treat a prose mention of the field as the header', () => {
    write('p.php', '<?php\n// this is not Plugin Name: Fake\n');
    assert.equal(repoDetector.findPluginFile(dir), null);
  });

  it('reads a theme version that follows a long licence comment (8 KB window)', () => {
    const licence = ' * ' + 'x'.repeat(76) + '\n';
    const body = `/*\n${licence.repeat(40)}Theme Name: T\nVersion: 1.4.0\n*/\n`;
    assert.ok(body.indexOf('Version:') > 2048 && body.indexOf('Version:') < 8192);
    const file = write('style.css', body);
    assert.equal(versionManager.readVersionFromThemeFile(file), '1.4.0');
    assert.equal(repoDetector.detectWordPressTheme(dir) !== null, true);
    const detected = versionManager.detectAllVersionFiles({
      root: dir,
      type: 'theme',
      mainFile: file,
    });
    assert.equal(detected.theme.current, '1.4.0');
  });

  it('keeps a plugin-owned constant whose name contains a reserved word', () => {
    const file = write(
      'wp-example.php',
      "<?php\n/**\n * Plugin Name: E\n * Version: 1.0.0\n */\ndefine( 'WP_EXAMPLE_VERSION', '1.0.0' );\n"
    );
    assert.equal(versionManager.findPluginVersionConstant(file, '1.0.0'), 'WP_EXAMPLE_VERSION');
    assert.equal(versionManager.writeVersionConstantsInFile(file, '1.1.0', '1.0.0'), 1);
    assert.match(fs.readFileSync(file, 'utf8'), /'WP_EXAMPLE_VERSION', '1\.1\.0'/);
  });

  it('still ignores unrelated WordPress requirement constants', () => {
    const file = write(
      'my-plugin.php',
      "<?php\n/**\n * Plugin Name: M\n */\ndefine( 'MYPLUGIN_VERSION', '1.0.0' );\ndefine( 'WP_MIN_VERSION', '1.0.0' );\ndefine( 'PHP_MIN_VERSION', '1.0.0' );\n"
    );
    assert.equal(versionManager.findPluginVersionConstant(file, '1.0.0'), 'MYPLUGIN_VERSION');
  });
});

describe('header scan window and ownership edge cases', () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hdr2-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('limits the scan by bytes, not characters', () => {
    const f = path.join(dir, 'style.css');
    fs.writeFileSync(f, `/*\nTheme Name: T\n${'é'.repeat(4500)}\nVersion: 1.4.0\n*/\n`);
    assert.equal(versionManager.readVersionFromThemeFile(f), null);
  });

  it('prefers the Version field over an earlier Tested Version field', () => {
    const f = path.join(dir, 'style.css');
    fs.writeFileSync(f, `/*\nTheme Name: T\nTested Version: 6.4.0\nVersion: 1.4.0\n*/\n`);
    assert.equal(versionManager.readVersionFromThemeFile(f), '1.4.0');
  });

  it('does not let an abbreviated name bypass the requirement exclusions', () => {
    const f = path.join(dir, 'minimum-php.php');
    fs.writeFileSync(f, "<?php\ndefine( 'MIN_PHP_VERSION', '1.0.0' );\n");
    assert.equal(versionManager.findPluginVersionConstant(f, '1.0.0'), null);
  });

  it('limits repository detection by bytes, not characters', () => {
    const style = path.join(dir, 'style.css');
    fs.writeFileSync(style, `/*\n${'é'.repeat(4500)}\nTheme Name: T\nVersion: 1.4.0\n*/\n`);
    assert.equal(repoDetector.detectWordPressTheme(dir), null);
    const plugin = path.join(dir, 'plugin.php');
    fs.writeFileSync(plugin, `<?php\n${'é'.repeat(4500)}\n/**\n * Plugin Name: P\n */\n`);
    assert.equal(repoDetector.findPluginFile(dir), null);
  });

  it('counts one owner when a constant is defined twice', () => {
    const f = path.join(dir, 'p.php');
    fs.writeFileSync(
      f,
      "<?php\nif ( $x ) {\n  define( 'P_VERSION', '1.0.0' );\n} else {\n  define( 'P_VERSION', '1.0.0' );\n}\n"
    );
    assert.equal(versionManager.findPluginVersionConstant(f, '1.0.0'), 'P_VERSION');
    assert.equal(versionManager.writeVersionConstantsInFile(f, '1.1.0', '1.0.0'), 1);
    const written = fs.readFileSync(f, 'utf8');
    assert.equal((written.match(/'P_VERSION', '1\.1\.0'/g) || []).length, 2);
  });

  it('ignores defines in comments and strings', () => {
    const f = path.join(dir, 'wp-example.php');
    fs.writeFileSync(
      f,
      "<?php\n// define( 'WP_EXAMPLE_VERSION', '1.0.0' );\n$s = \"define( 'WP_EXAMPLE_VERSION', '1.0.0' )\";\ndefine( 'WP_EXAMPLE_VERSION', '1.0.0' );\n"
    );
    assert.equal(versionManager.findPluginVersionConstant(f, '1.0.0'), 'WP_EXAMPLE_VERSION');
    assert.equal(versionManager.writeVersionConstantsInFile(f, '1.1.0', '1.0.0'), 1);
    const raw = fs.readFileSync(f, 'utf8');
    assert.match(raw, /\/\/ define\( 'WP_EXAMPLE_VERSION', '1\.0\.0' \);/);
    assert.match(raw, /"define\( 'WP_EXAMPLE_VERSION', '1\.0\.0' \)"/);
    assert.match(raw, /^define\( 'WP_EXAMPLE_VERSION', '1\.1\.0' \);$/m);
  });

  it('ignores defines in heredoc and nowdoc bodies', () => {
    const f = path.join(dir, 'wp-example.php');
    fs.writeFileSync(
      f,
      "<?php\n$doc = <<<'TXT'\ndefine( 'WP_EXAMPLE_VERSION', '1.0.0' );\nTXT;\n$tpl = <<<HTML\ndefine( 'WP_EXAMPLE_VERSION', '1.0.0' );\nHTML;\ndefine( 'WP_EXAMPLE_VERSION', '1.0.0' );\n"
    );
    assert.equal(versionManager.findPluginVersionConstant(f, '1.0.0'), 'WP_EXAMPLE_VERSION');
    assert.equal(versionManager.writeVersionConstantsInFile(f, '1.1.0', '1.0.0'), 1);
    const raw = fs.readFileSync(f, 'utf8');
    assert.equal((raw.match(/'WP_EXAMPLE_VERSION', '1\.0\.0'/g) || []).length, 2);
    assert.match(raw, /^define\( 'WP_EXAMPLE_VERSION', '1\.1\.0' \);$/m);
  });

  it('ignores a define-like identifier suffix', () => {
    const f = path.join(dir, 'p.php');
    fs.writeFileSync(f, "<?php\nexample_define( 'P_VERSION', '1.0.0' );\n");
    assert.equal(versionManager.findPluginVersionConstant(f, '1.0.0'), null);
  });

  it('ignores defines inside backtick command strings', () => {
    const f = path.join(dir, 'wp-example.php');
    fs.writeFileSync(
      f,
      "<?php\n$out = `cat <<'EOF'\ndefine( 'WP_EXAMPLE_VERSION', '1.0.0' );\nEOF`;\ndefine( 'WP_EXAMPLE_VERSION', '1.0.0' );\n"
    );
    assert.equal(versionManager.findPluginVersionConstant(f, '1.0.0'), 'WP_EXAMPLE_VERSION');
    assert.equal(versionManager.writeVersionConstantsInFile(f, '1.1.0', '1.0.0'), 1);
    const raw = fs.readFileSync(f, 'utf8');
    assert.equal((raw.match(/'WP_EXAMPLE_VERSION', '1\.0\.0'/g) || []).length, 1);
    assert.match(raw, /^define\( 'WP_EXAMPLE_VERSION', '1\.1\.0' \);$/m);
  });

  it('does not let a block comment cross into another declaration', () => {
    const f = path.join(dir, 'p.php');
    fs.writeFileSync(
      f,
      "<?php\ndefine( 'P_VERSION', /* source */ compute_version() );\ndefine( 'P_DB_VERSION', /* schema */ '1.0.0' );\n"
    );
    assert.throws(
      () => versionManager.findPluginVersionConstant(f, '1.0.0'),
      /P_VERSION is declared with a value that cannot be read as a literal version/
    );
  });

  it('finds a version constant in a const declaration list', () => {
    const first = path.join(dir, 'p.php');
    fs.writeFileSync(first, "<?php\nconst P_VERSION = '1.0.0', OTHER = 'x';\n");
    assert.equal(versionManager.findPluginVersionConstant(first, '1.0.0'), 'P_VERSION');
    assert.equal(versionManager.writeVersionConstantsInFile(first, '1.1.0', '1.0.0'), 1);
    assert.match(fs.readFileSync(first, 'utf8'), /const P_VERSION = '1\.1\.0', OTHER = 'x';/);

    const second = path.join(dir, 'p2.php');
    fs.writeFileSync(second, "<?php\nconst OTHER = 'x', P_VERSION = '1.0.0';\n");
    assert.equal(versionManager.findPluginVersionConstant(second, '1.0.0'), 'P_VERSION');
    assert.equal(versionManager.writeVersionConstantsInFile(second, '1.1.0', '1.0.0'), 1);
    assert.match(fs.readFileSync(second, 'utf8'), /const OTHER = 'x', P_VERSION = '1\.1\.0';/);
  });

  it('accepts define() with extra arguments and any case', () => {
    const f = path.join(dir, 'p.php');
    fs.writeFileSync(f, "<?php\nDEFINE( 'P_VERSION', '1.0.0', false );\n");
    assert.equal(versionManager.findPluginVersionConstant(f, '1.0.0'), 'P_VERSION');
    assert.equal(versionManager.writeVersionConstantsInFile(f, '1.1.0', '1.0.0'), 1);
    assert.match(fs.readFileSync(f, 'utf8'), /DEFINE\( 'P_VERSION', '1\.1\.0', false \);/);
  });

  it('does not match a const name with an identifier prefix', () => {
    const f = path.join(dir, 'p.php');
    fs.writeFileSync(f, "<?php\nconst unrelatedP_VERSION = '1.0.0';\n");
    assert.throws(
      () => versionManager.findPluginVersionConstant(f, '1.0.0'),
      /unrelatedP_VERSION holds the previous version but is not named after the plugin file/
    );
  });

  it('does not let a commented const consume the real declaration', () => {
    const f = path.join(dir, 'p.php');
    fs.writeFileSync(f, "<?php\n// Use const for the version\nconst P_VERSION = '1.0.0';\n");
    assert.equal(versionManager.findPluginVersionConstant(f, '1.0.0'), 'P_VERSION');
    assert.equal(versionManager.writeVersionConstantsInFile(f, '1.1.0', '1.0.0'), 1);
    assert.match(fs.readFileSync(f, 'utf8'), /const P_VERSION = '1\.1\.0';/);
  });

  it('ignores defines inside interpolated array keys', () => {
    const f = path.join(dir, 'wp-example.php');
    fs.writeFileSync(
      f,
      `<?php
$label = "{$labels["define('WP_EXAMPLE_VERSION', '1.0.0');"]}";
define( 'WP_EXAMPLE_VERSION', '1.0.0' );
`
    );
    assert.equal(versionManager.findPluginVersionConstant(f, '1.0.0'), 'WP_EXAMPLE_VERSION');
    assert.equal(versionManager.writeVersionConstantsInFile(f, '1.1.0', '1.0.0'), 1);
    const raw = fs.readFileSync(f, 'utf8');
    assert.match(raw, /define\('WP_EXAMPLE_VERSION', '1\.0\.0'\)/);
    assert.match(raw, /^define\( 'WP_EXAMPLE_VERSION', '1\.1\.0' \);$/m);
  });

  it('accepts a PHP closing tag as a const terminator', () => {
    const f = path.join(dir, 'p.php');
    fs.writeFileSync(f, "<?php\nconst P_VERSION = '1.0.0' ?>\n");
    assert.equal(versionManager.findPluginVersionConstant(f, '1.0.0'), 'P_VERSION');
    assert.equal(versionManager.writeVersionConstantsInFile(f, '1.1.0', '1.0.0'), 1);
    assert.match(fs.readFileSync(f, 'utf8'), /const P_VERSION = '1\.1\.0' \?>/);
  });

  it('resumes after a rejected comment match', () => {
    const f = path.join(dir, 'p.php');
    fs.writeFileSync(f, "<?php\n// define('P_VERSION', '1.0.0',\ndefine('P_VERSION', '1.0.0');\n");
    assert.equal(versionManager.findPluginVersionConstant(f, '1.0.0'), 'P_VERSION');
    assert.equal(versionManager.writeVersionConstantsInFile(f, '1.1.0', '1.0.0'), 1);
    const raw = fs.readFileSync(f, 'utf8');
    assert.match(raw, /\/\/ define\('P_VERSION', '1\.0\.0',/);
    assert.match(raw, /^define\('P_VERSION', '1\.1\.0'\);$/m);
  });

  it('accepts a trailing comma in a version constant', () => {
    const f = path.join(dir, 'p.php');
    fs.writeFileSync(f, "<?php\ndefine( 'P_VERSION', '1.0.0', );\n");
    assert.equal(versionManager.findPluginVersionConstant(f, '1.0.0'), 'P_VERSION');
    assert.equal(versionManager.writeVersionConstantsInFile(f, '1.1.0', '1.0.0'), 1);
    assert.match(fs.readFileSync(f, 'utf8'), /'P_VERSION', '1\.1\.0', \);/);
  });

  it('ignores defines inside inline HTML', () => {
    const f = path.join(dir, 'wp-example.php');
    fs.writeFileSync(
      f,
      "<?php\n?>\n<pre>define( 'WP_EXAMPLE_VERSION', '1.0.0' );</pre>\n<?php\ndefine( 'WP_EXAMPLE_VERSION', '1.0.0' );\n"
    );
    assert.equal(versionManager.findPluginVersionConstant(f, '1.0.0'), 'WP_EXAMPLE_VERSION');
    assert.equal(versionManager.writeVersionConstantsInFile(f, '1.1.0', '1.0.0'), 1);
    const raw = fs.readFileSync(f, 'utf8');
    assert.match(raw, /<pre>define\( 'WP_EXAMPLE_VERSION', '1\.0\.0' \);<\/pre>/);
    assert.match(raw, /^define\( 'WP_EXAMPLE_VERSION', '1\.1\.0' \);$/m);
  });

  it('updates a version constant declared with const', () => {
    const f = path.join(dir, 'p.php');
    fs.writeFileSync(f, "<?php\nconst P_VERSION = '1.0.0';\n");
    assert.equal(versionManager.findPluginVersionConstant(f, '1.0.0'), 'P_VERSION');
    assert.equal(versionManager.writeVersionConstantsInFile(f, '1.1.0', '1.0.0'), 1);
    assert.match(fs.readFileSync(f, 'utf8'), /const P_VERSION = '1\.1\.0';/);
  });

  it('does not treat a concatenated const initialiser as the version', () => {
    const f = path.join(dir, 'p.php');
    fs.writeFileSync(f, "<?php\nconst P_VERSION = '1.0.0' . '-dev';\n");
    assert.throws(
      () => versionManager.findPluginVersionConstant(f, '1.0.0'),
      /P_VERSION is declared with a value that cannot be read as a literal version/
    );
  });

  it('ends a line comment at a carriage return', () => {
    const f = path.join(dir, 'p.php');
    fs.writeFileSync(f, "<?php\r// note\rdefine( 'P_VERSION', '1.0.0' );\r");
    assert.equal(versionManager.findPluginVersionConstant(f, '1.0.0'), 'P_VERSION');
  });

  it('accepts a comment between the constant name and its value', () => {
    const f = path.join(dir, 'p.php');
    fs.writeFileSync(f, "<?php\ndefine( 'P_VERSION', /* release */ '1.0.0' );\n");
    assert.equal(versionManager.findPluginVersionConstant(f, '1.0.0'), 'P_VERSION');
    assert.equal(versionManager.writeVersionConstantsInFile(f, '1.1.0', '1.0.0'), 1);
    assert.match(fs.readFileSync(f, 'utf8'), /'P_VERSION', \/\* release \*\/ '1\.1\.0'/);
  });

  it('does not treat an empty header name as a theme or plugin', () => {
    fs.writeFileSync(path.join(dir, 'style.css'), '/*\nTheme Name:\nVersion: 1.0.0\n*/\n');
    assert.equal(repoDetector.detectWordPressTheme(dir), null);
    fs.writeFileSync(path.join(dir, 'plugin.php'), '<?php\n/**\n * Plugin Name:\n */\n');
    assert.equal(repoDetector.findPluginFile(dir), null);
  });

  it('reads a header version closed by a PHP tag', () => {
    const f = path.join(dir, 'p.php');
    fs.writeFileSync(f, '<?php\n// Version: 1.0.0 ?>\n');
    assert.equal(versionManager.readVersionFromPluginFile(f), '1.0.0');
    versionManager.writeVersionToPluginFile(f, '1.0.1');
    assert.match(fs.readFileSync(f, 'utf8'), /\/\/ Version: 1\.0\.1 \?>/);
  });

  it('accepts a header value at end of file without a newline', () => {
    const f = path.join(dir, 'p.php');
    fs.writeFileSync(f, '<?php\n// Version: 1.0.0');
    assert.equal(versionManager.readVersionFromPluginFile(f), '1.0.0');
    versionManager.writeVersionToPluginFile(f, '1.0.1');
    assert.match(fs.readFileSync(f, 'utf8'), /\/\/ Version: 1\.0\.1$/);
  });

  it('rejects a header value cut by the scan window', () => {
    // The value ends exactly at byte 8192 and the file continues with another digit.
    const padding = 'x'.repeat(8168);
    const f = path.join(dir, 'p.php');
    fs.writeFileSync(f, `<?php\n${padding}\n// Version: 1.0.8` + '9\n');
    assert.equal(versionManager.readVersionFromPluginFile(f), null);
  });
});
