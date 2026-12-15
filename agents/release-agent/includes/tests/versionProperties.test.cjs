/**
 * Property-based tests for version reading, bumping and constant selection.
 * Author: LightSpeed Team
 * Date: 2026-12-08
 * Related: versionManager.cjs
 */
const { describe, it, beforeEach, afterEach } = require('node:test');
const { strict: assert } = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const fc = require('fast-check');
const versionManager = require('../versionManager.cjs');

/** Compare two SemVer cores numerically. */
function compare(a, b) {
  const left = a.split('.').map(BigInt);
  const right = b.split('.').map(BigInt);
  for (let i = 0; i < 3; i++) {
    if (left[i] !== right[i]) return left[i] > right[i] ? 1 : -1;
  }
  return 0;
}

describe('version properties', () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ver-prop-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('a bump is a valid, strictly greater version', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1e9 }),
        fc.integer({ min: 0, max: 1e9 }),
        fc.integer({ min: 0, max: 1e9 }),
        fc.constantFrom('major', 'minor', 'patch'),
        (major, minor, patch, scope) => {
          const version = `${major}.${minor}.${patch}`;
          const next = versionManager.bumpVersion(version, scope);
          assert.ok(versionManager.isValidSemVer(next), next);
          assert.equal(compare(next, version), 1);
        }
      )
    );
  });

  it('package.json keeps every byte except the version value', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 9 }),
        fc.integer({ min: 0, max: 9 }),
        fc.integer({ min: 0, max: 9 }),
        fc.constantFrom(2, 4, '\t'),
        fc.string({ maxLength: 20 }),
        (a, b, c, indent, note) => {
          const unit = indent === '\t' ? '\t' : ' '.repeat(indent);
          const version = `${a}.${b}.${c}`;
          const original = `{\n${unit}"name": "x",\n${unit}"note": ${JSON.stringify(note)},\n${unit}"version": "${version}"\n}\n`;
          const file = path.join(dir, 'package.json');
          fs.writeFileSync(file, original);
          versionManager.writeVersionToPackageJson(file, '9.8.7');
          assert.equal(versionManager.readVersionFromPackageJson(file), '9.8.7');
          assert.equal(
            fs.readFileSync(file, 'utf8'),
            original.replace(/"version": "([^"]*)"/, '"version": "9.8.7"')
          );
        }
      )
    );
  });

  it('finds the real constant through random comment and string noise', () => {
    const noise = fc.constantFrom(
      "// define( 'P_VERSION', '1.0.0' );",
      "/* define( 'P_VERSION', '1.0.0' ); */",
      `$s = "define( 'P_VERSION', '1.0.0' )";`,
      `$d = <<<'TXT'
define( 'P_VERSION', '1.0.0' );
TXT;`
    );
    fc.assert(
      fc.property(fc.array(noise, { maxLength: 6 }), (snippets) => {
        const file = path.join(dir, 'p.php');
        fs.writeFileSync(file, `<?php\n${snippets.join('\n')}\ndefine( 'P_VERSION', '1.0.0' );\n`);
        assert.equal(versionManager.findPluginVersionConstant(file, '1.0.0'), 'P_VERSION');
        assert.equal(versionManager.writeVersionConstantsInFile(file, '1.1.0', '1.0.0'), 1);
        const raw = fs.readFileSync(file, 'utf8');
        // Every noise snippet keeps its old value; only the real declaration changed.
        assert.equal((raw.match(/1\.0\.0/g) || []).length, snippets.length);
      })
    );
  });
});
