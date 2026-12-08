/**
 * Adversarial corpus for version-constant detection.
 * Each row is a PHP construct that a review round found a bug in, so the same
 * class of mistake is covered once instead of one finding at a time.
 * Author: LightSpeed Team
 * Date: 2026-12-08
 * Related: versionManager.cjs, headerPatterns.cjs, repoDetector.cjs
 */
const { describe, it, beforeEach, afterEach } = require('node:test');
const { strict: assert } = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const parser = require('php-parser');
const versionManager = require('../versionManager.cjs');

const strictEngine = new parser.Engine({});

describe('version constant corpus', () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'const-corpus-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // [label, php source, expected constant or null when nothing may be selected]
  const rows = [
    [
      'line comment',
      `<?php
// define( 'P_VERSION', '1.0.0' );
define( 'P_VERSION', '1.0.0' );
`,
      'P_VERSION',
    ],
    [
      'block comment',
      `<?php
/* define( 'P_VERSION', '1.0.0' ); */
define( 'P_VERSION', '1.0.0' );
`,
      'P_VERSION',
    ],
    [
      'double-quoted string',
      `<?php
$s = "define( 'P_VERSION', '1.0.0' )";
define( 'P_VERSION', '1.0.0' );
`,
      'P_VERSION',
    ],
    [
      'heredoc',
      `<?php
$d = <<<TXT
define( 'P_VERSION', '1.0.0' );
TXT;
define( 'P_VERSION', '1.0.0' );
`,
      'P_VERSION',
    ],
    [
      'nowdoc',
      `<?php
$d = <<<'TXT'
define( 'P_VERSION', '1.0.0' );
TXT;
define( 'P_VERSION', '1.0.0' );
`,
      'P_VERSION',
    ],
    [
      'backtick command',
      `<?php
$o = \`echo define( 'P_VERSION', '1.0.0' )\`;
define( 'P_VERSION', '1.0.0' );
`,
      'P_VERSION',
    ],
    [
      'inline HTML',
      `<?php ?>
<pre>define( 'P_VERSION', '1.0.0' );</pre>
<?php define( 'P_VERSION', '1.0.0' );
`,
      'P_VERSION',
    ],
    [
      'interpolated array key',
      `<?php
$label = "{$labels["define('P_VERSION', '1.0.0');"]}";
define( 'P_VERSION', '1.0.0' );
`,
      'P_VERSION',
    ],
    [
      'uppercase DEFINE',
      `<?php
DEFINE( 'P_VERSION', '1.0.0' );
`,
      'P_VERSION',
    ],
    [
      'named arguments',
      `<?php
define( value: '1.0.0', constant_name: 'P_VERSION' );
`,
      'P_VERSION',
    ],
    [
      'fully qualified define',
      `<?php
\\define( 'P_VERSION', '1.0.0' );
`,
      'P_VERSION',
    ],
    [
      'binary-prefixed value',
      `<?php
define( 'P_VERSION', b'1.0.0' );
`,
      'P_VERSION',
    ],
    [
      'imported define alias',
      `<?php
use function define as release_version;
release_version( 'P_VERSION', '1.0.0' );
`,
      'P_VERSION',
    ],
    [
      'namespaced duplicate const',
      `<?php
namespace Vendor { const P_VERSION = '1.0.0'; }
namespace { const P_VERSION = '1.0.0'; }
`,
      'THROWS',
    ],
    [
      'rebound define import',
      `<?php
use function Other\\record_version as define;
define( 'P_VERSION', '1.0.0' );
`,
      null,
    ],
    [
      'local define shadow',
      `<?php
namespace Vendor;
function define( $n, $v ) {}
define( 'P_VERSION', '1.0.0' );
`,
      null,
    ],
    [
      'trailing comma',
      `<?php
define( 'P_VERSION', '1.0.0', );
`,
      'P_VERSION',
    ],
    [
      'third argument',
      `<?php
define( 'P_VERSION', '1.0.0', false );
`,
      'P_VERSION',
    ],
    [
      'comment before value',
      `<?php
define( 'P_VERSION', /* release */ '1.0.0' );
`,
      'P_VERSION',
    ],
    [
      'const list, first',
      `<?php
const P_VERSION = '1.0.0', OTHER = 'x';
`,
      'P_VERSION',
    ],
    [
      'const list, later',
      `<?php
const OTHER = 'x', P_VERSION = '1.0.0';
`,
      'P_VERSION',
    ],
    [
      'const terminated by close tag',
      `<?php
const P_VERSION = '1.0.0' ?>
`,
      'P_VERSION',
    ],
    [
      'carriage-return line endings',
      "<?php\r// note\rdefine( 'P_VERSION', '1.0.0' );\r",
      'P_VERSION',
    ],
    [
      'identifier suffix',
      `<?php
example_define( 'P_VERSION', '1.0.0' );
`,
      null,
    ],
    [
      'method call',
      `<?php
$obj->define( 'P_VERSION', '1.0.0' );
`,
      null,
    ],
    [
      'concatenated const',
      `<?php
const P_VERSION = '1.0.0' . '-dev';
`,
      'THROWS',
    ],
  ];

  for (const [label, php, expected] of rows) {
    it(label, () => {
      const file = path.join(dir, 'p.php');
      fs.writeFileSync(file, php);
      if (expected === null) {
        assert.equal(versionManager.findPluginVersionConstant(file, '1.0.0'), null);
        return;
      }
      if (expected === 'THROWS') {
        assert.throws(
          () => versionManager.findPluginVersionConstant(file, '1.0.0'),
          /cannot (be read as a literal version|tell which)/
        );
        return;
      }
      assert.equal(versionManager.findPluginVersionConstant(file, '1.0.0'), expected);
      assert.equal(versionManager.writeVersionConstantsInFile(file, '1.1.0', '1.0.0'), 1);
      const raw = fs.readFileSync(file, 'utf8');
      // Exactly one literal changes: a commented or string copy keeps its old value.
      assert.equal((raw.match(/1\.1\.0/g) || []).length, 1);
      // And the rewrite stays valid PHP, so quotes and prefixes are intact.
      assert.doesNotThrow(() => strictEngine.parseCode(raw, 'p.php'));
    });
  }
});
