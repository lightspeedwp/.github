/**
 * The plumbing: text helpers, theme reader, block markup, allow-list, runner, reporter,
 * schema source and CLI.
 */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { AllowList } from '../lib/allow-list';
import { BlockMarkup, fullName } from '../lib/block-markup';
import { Cli, USAGE } from '../lib/cli';
import type { FileSystem } from '../lib/file-system';
import { Reporter } from '../lib/reporter';
import { Runner } from '../lib/runner';
import { BundledSchemaSource } from '../lib/schema-source';
import {
  fileHeaders,
  lineAt,
  lineCounter,
  lineOfPath,
  stripPhp,
  wildcard,
  withoutHeader,
} from '../lib/text';
import { ThemeReader } from '../lib/theme-reader';
import type { Check, Finding } from '../lib/types';
import { MemoryFileSystem, ROOT, cleanFiles, fakeSchema, makeTheme, onDisk } from './fixtures';

const finding = (over: Partial<Finding> = {}): Finding => ({
  check: 'styles/important',
  severity: 'error',
  file: 'theme.json',
  path: 'styles.css',
  message: 'm',
  hint: 'h',
  ...over,
});

describe('text helpers', () => {
  it('lineAt and lineOfPath', () => {
    const text = '{\n  "a": {\n    "b": 1\n  }\n}';
    expect(lineAt(text, text.indexOf('"b"'))).toBe(3);
    expect(lineOfPath(text, ['a', 'b'])).toBe(3);
    expect(lineOfPath(text, ['a', '0', 'missing'])).toBeUndefined();
    expect(lineOfPath(text, ['missing'])).toBeUndefined();
    expect(lineOfPath(text, ['0'])).toBeUndefined();
    const theme = '{\n  "palette": [\n    { "color": "#111" },\n    { "color": "#222" }\n  ]\n}';
    expect(lineOfPath(theme, ['palette', '1', 'color'])).toBe(4);
    expect(lineOfPath(theme, ['palette', '2', 'color'])).toBeUndefined();
    const duplicate = '{\n  "a": 1,\n  "a": 2\n}';
    expect(lineOfPath(duplicate, ['a'])).toBe(3);
  });

  it('lineCounter matches lineAt for many offsets', () => {
    const text = 'a\nbb\n\nccc';
    const lineOf = lineCounter(text);
    for (let i = 0; i < text.length; i++) {
      expect(lineOf(i)).toBe(lineAt(text, i));
    }
  });

  it('stripPhp keeps lines and JSON validity; withoutHeader drops the docblock', () => {
    expect(stripPhp('a<?php\necho 1;\n?>b<?php x')).toBe('a0\n\nb0');
    expect(stripPhp('a<?= $x ?>b')).toBe('a0b');
    expect(stripPhp('a<?php echo "?>"; ?>b')).toBe('a0b');
    expect(stripPhp('a<?PHP echo 1; ?>b')).toBe('a0b');
    expect(stripPhp("a<?php // Don't remove\n?>b")).toBe('a0\nb');
    expect(stripPhp('a<?php /* ?> */ echo 1; ?>b')).toBe('a0b');
    const inString = stripPhp('{"label":"x<?php\necho 1;\n?>y"}');
    expect(inString).toBe('{"label":"x0\\n\\ny"}');
    expect(JSON.parse(inString)).toEqual({ label: 'x0\n\ny' });
    expect(withoutHeader('<?php\n/**\n * Title: X\n */\necho 1;')).toBe('<?php\n\n\n\necho 1;');
  });

  it('reads headers in a CRLF file and keeps its line numbers', () => {
    const crlf = '<?php\r\n/**\r\n * Title: Hero\r\n * Slug: demo/hero\r\n */\r\necho 1;';
    expect(fileHeaders(crlf)).toMatchObject({ Title: 'Hero', Slug: 'demo/hero' });
    expect(withoutHeader(crlf).split('\n')).toHaveLength(crlf.split('\n').length);
  });

  it('reads WordPress headers after an earlier comment and strips them from code', () => {
    const text = '<?php\n// A note.\n/**\n * Title: Hero\n * Slug: demo/hero\n */\necho 1;';
    expect(fileHeaders(text)).toMatchObject({ Title: 'Hero', Slug: 'demo/hero' });
    const code = withoutHeader(text);
    expect(code).not.toMatch(/Title|Slug/);
    expect(code).toMatch(/echo 1;/);
    expect(code.split('\n')).toHaveLength(text.split('\n').length);
  });

  it('wildcard', () => {
    expect(wildcard('styles/*.json').test('styles/blocks/a.json')).toBe(true);
    expect(wildcard('theme.json').test('themeXjson')).toBe(false);
  });
});

describe('ThemeReader', () => {
  it('reads the theme, its text domain and pattern headers, skipping dependency folders', () => {
    const theme = makeTheme();
    expect(theme.textDomain).toBe('demo');
    expect(theme.namespace).toBe('demo');
    expect(theme.patterns.map((p) => p.path)).toEqual([
      'patterns/hero.php',
      'patterns/page-landing.php',
    ]);
    expect(theme.patterns[0].headers).toMatchObject({
      Title: 'Hero',
      Slug: 'demo/hero',
      'Viewport Width': '1280',
    });
    expect(theme.php.map((f) => f.path)).toEqual(['functions.php', 'inc/patterns.php']);
    expect(theme.partials[0].json).toMatchObject({ slug: 'button-dark' });
  });

  it('falls back to the folder name, honours config, and records JSON errors', () => {
    const theme = makeTheme((files) => {
      files['style.css'] = '/* Theme Name: Demo */';
      files['styles/bad.json'] = '{';
      files['.theme-validation.json'] = JSON.stringify({ namespace: 'acme' });
      delete files['theme.json'];
    });
    expect(theme.textDomain).toBe('demo');
    expect(theme.namespace).toBe('acme');
    expect(theme.themeJson).toBeUndefined();
    expect(theme.partials.find((p) => p.path === 'styles/bad.json')?.parseError).toBeTruthy();
  });

  it('throws a clear error for a broken config file', () => {
    expect(() => makeTheme((files) => (files['.theme-validation.json'] = '{'))).toThrow(
      /\.theme-validation\.json is not valid JSON/
    );
  });

  it('rejects config shapes that would fail later', () => {
    expect(() => makeTheme((files) => (files['.theme-validation.json'] = '{"allow":{}}'))).toThrow(
      /"allow" must be an array/
    );
    expect(() => makeTheme((files) => (files['.theme-validation.json'] = '[]'))).toThrow(
      /must be a JSON object/
    );
    expect(() =>
      makeTheme((files) => (files['.theme-validation.json'] = '{"allow":[{"check":1}]}'))
    ).toThrow(/"allow\[0\]\.check" must be a string/);
    expect(() =>
      makeTheme(
        (files) =>
          (files['.theme-validation.json'] = '{"allow":[{"check":"x","file":"*","max":1e400}]}')
      )
    ).toThrow(/"allow\[0\]\.max" must be a non-negative integer/);
  });

  it('skips files it cannot read', () => {
    const fs = new MemoryFileSystem(onDisk(cleanFiles()));
    const original = fs.readText.bind(fs);
    fs.readText = (path) => (path.endsWith('hero.php') ? undefined : original(path));
    expect(new ThemeReader(fs).read(ROOT).patterns.map((p) => p.path)).toEqual([
      'patterns/page-landing.php',
    ]);
  });

  it('never follows symlinks out of the theme', () => {
    const base = new MemoryFileSystem(onDisk(cleanFiles()));
    const fs: FileSystem = {
      readText: (path) => base.readText(path),
      listDir: (path) =>
        base
          .listDir(path)
          .map((entry) =>
            path === join(ROOT, 'templates') ? { ...entry, isSymbolicLink: true } : entry
          ),
      kind: (path) => base.kind(path),
    };
    expect(new ThemeReader(fs).read(ROOT).templates).toEqual([]);
  });

  it('rejects a symlinked theme.json instead of calling it missing', () => {
    const base = new MemoryFileSystem(onDisk(cleanFiles()));
    const fs: FileSystem = {
      readText: (path) => base.readText(path),
      listDir: (path) => base.listDir(path),
      kind: (path) => (path === join(ROOT, 'theme.json') ? 'symlink' : base.kind(path)),
    };
    expect(() => new ThemeReader(fs).read(ROOT)).toThrow(/theme\.json is a symlink/);
  });

  it('reports a scan folder that is a symlink', () => {
    const base = new MemoryFileSystem(onDisk(cleanFiles()));
    const fs: FileSystem = {
      readText: (path) => base.readText(path),
      listDir: (path) => base.listDir(path),
      kind: (path) => (path === join(ROOT, 'parts') ? 'symlink' : base.kind(path)),
    };
    expect(() => new ThemeReader(fs).read(ROOT)).toThrow(/parts\/ is a symlink/);
  });

  it('reads Text Domain by WordPress header rules', () => {
    const theme = makeTheme((files) => (files['style.css'] = '/* Text Domain: acme */'));
    expect(theme.textDomain).toBe('acme');
  });
});

describe('BlockMarkup', () => {
  it('names, tokens and blocks', () => {
    expect(fullName('group')).toBe('core/group');
    const m = new BlockMarkup({
      path: 'parts/x.html',
      text: '<!-- wp:group {"a":1} -->\n<p>x</p>\n<!-- /wp:group -->\n<!-- wp:acme/thing /-->',
    });
    expect(m.tokens().map((t) => `${t.kind} ${t.name} ${t.line}`)).toEqual([
      'open core/group 1',
      'close core/group 3',
      'void acme/thing 4',
    ]);
    expect(m.blocks().map((b) => b.name)).toEqual(['core/group', 'acme/thing']);
    expect(m.lineOf('<p>')).toBe(2);
    expect(m.lineOf(/thing/)).toBe(4);
    expect(m.lineOf('nope')).toBeUndefined();
    expect(m.problems()).toEqual([]);
  });

  it('reports bad attribute JSON as a problem while the lenient parser still reads the block', () => {
    const m = new BlockMarkup({
      path: 'parts/x.html',
      text: '<!-- wp:group {"a":} --><!-- /wp:group -->',
    });
    expect(m.problems().map((p) => p.message)).toEqual([
      'wp:core/group has attributes that are not valid JSON',
    ]);
    expect(m.blocks().map((b) => b.name)).toEqual(['core/group']);
  });

  it('reports attributes whose closing brace is missing', () => {
    const m = new BlockMarkup({
      path: 'parts/x.html',
      text: '<!-- wp:group {"a":1 --><!-- /wp:group -->',
    });
    expect(m.problems().map((p) => p.message)).toEqual([
      'wp:core/group has attributes that are not valid JSON',
    ]);
  });

  it('reports a block comment with no space after the block name', () => {
    const m = new BlockMarkup({
      path: 'parts/x.html',
      text: '<!-- wp:group{"a":1} --><!-- /wp:group -->',
    });
    expect(m.problems().map((p) => p.message)).toEqual([
      'wp:core/group has no space after the block name, so WordPress reads it as plain HTML',
    ]);
  });

  it('does not treat a spaced slash as a void marker', () => {
    const m = new BlockMarkup({ path: 'parts/x.html', text: '<!-- wp:group / -->' });
    expect(m.tokens()).toEqual([]);
  });

  it('keeps freeform HTML without counting named blocks twice', () => {
    const m = new BlockMarkup({
      path: 'parts/x.html',
      text: '<img src="/a.jpg"><!-- wp:group --><img src="/b.jpg"><!-- wp:paragraph --><p>y</p><!-- /wp:paragraph --><!-- /wp:group -->',
    });
    expect(m.blocks().map((b) => b.name)).toEqual(['freeform', 'core/group', 'core/paragraph']);
    expect(m.blocks().filter((b) => b.html.includes('/b.jpg'))).toHaveLength(1);
    expect(m.blocks()[0].html).toBe('<img src="/a.jpg">');
  });
});

describe('AllowList', () => {
  it('allows matching findings up to max, and reports growth and unused entries', () => {
    const findings = [
      finding(),
      finding(),
      finding({ check: 'styles/raw-px', file: 'styles/a.json', path: 'styles.css' }),
    ];
    const result = new AllowList([
      { check: 'styles/important', file: 'theme.json', path: 'styles.css', max: 2 },
      { check: 'styles/raw-px', file: 'styles/*.json' },
      { check: 'a11y/image-alt', file: 'parts/*' },
    ]).apply(findings);
    expect(result.kept).toEqual([]);
    expect(result.allowed).toHaveLength(3);
    expect(result.unused.map((e) => e.check)).toEqual(['a11y/image-alt']);

    const grew = new AllowList([{ check: 'styles/important', file: 'theme.json', max: 1 }]).apply(
      findings
    );
    expect(grew.kept).toHaveLength(3);
    expect(grew.exceeded).toEqual([{ entry: expect.objectContaining({ max: 1 }), count: 2 }]);
  });

  it('allows nothing with no entries', () => {
    expect(new AllowList().apply([finding()]).kept).toHaveLength(1);
  });

  it('does not call entries unused when their check did not run', () => {
    const result = new AllowList([{ check: 'a11y/image-alt', file: '*' }]).apply(
      [finding()],
      new Set(['styles/important'])
    );
    expect(result.unused).toEqual([]);
  });

  it('keeps findings of an exceeded entry even when another entry allows them', () => {
    const a = finding({ check: 'styles/important', file: 'theme.json' });
    const b = finding({ check: 'styles/important', file: 'theme.json' });
    const result = new AllowList([
      { check: 'styles/important', file: 'theme.json', max: 1 },
      { check: 'styles/important', file: '*' },
    ]).apply([a, b]);
    expect(result.allowed).toEqual([]);
    expect(result.kept).toHaveLength(2);
    expect(result.exceeded).toHaveLength(1);
  });
});

const stub = (id: string, severity: Finding['severity']): Check => ({
  id,
  severity,
  description: 'stub check',
  run: () => [
    finding({ check: id, severity, line: severity === 'error' ? 4 : undefined, path: undefined }),
  ],
});

describe('Runner and Reporter', () => {
  const checks = [
    stub('styles/one', 'error'),
    stub('styles/two', 'warning'),
    stub('a11y/three', 'warning'),
  ];

  it('runs all checks, a group, or one id', () => {
    const theme = makeTheme();
    expect(new Runner(checks).run(theme).checks).toHaveLength(3);
    expect(new Runner(checks).run(theme, ['styles']).checks).toEqual(['styles/one', 'styles/two']);
    const one = new Runner(checks).run(theme, ['a11y/three']);
    expect(one).toMatchObject({ checks: ['a11y/three'], errors: 0, warnings: 1 });
    expect(() => new Runner(checks).run(theme, ['styles', 'nope'])).toThrow(/matches no check/);
  });

  it('renders text with errors first, debt lines and a summary', () => {
    const theme = makeTheme((files) => {
      files['.theme-validation.json'] = JSON.stringify({
        allow: [
          { check: 'styles/one', file: 'theme.json', max: 0 },
          { check: 'gone', file: 'x', path: 'p' },
          { check: 'gone', file: 'y' },
        ],
      });
    });
    const text = new Reporter('text').render('/t', new Runner(checks).run(theme));
    expect(text).toMatch(/^Theme: \/t\nChecks run: 3\n\nERROR {4}styles\/one {2}theme\.json:4\n/);
    expect(text.indexOf('ERROR')).toBeLessThan(text.indexOf('WARNING'));
    expect(text).toMatch(/DEBT GREW {2}styles\/one {2}theme\.json: 1 found, allow-list says 0/);
    expect(text).toMatch(/UNUSED {5}gone {2}x: nothing matches/);
    expect(text).toMatch(/1 error\(s\), 2 warning\(s\), 0 allowed/);
  });

  it('renders a clean text run and JSON', () => {
    const clean = new Runner([]).run(makeTheme());
    expect(new Reporter('text').render('/t', clean)).toBe(
      'Theme: /t\nChecks run: 0\n\n0 error(s), 0 warning(s), 0 allowed by .theme-validation.json\n'
    );
    const json = JSON.parse(new Reporter('json').render('/t', new Runner(checks).run(makeTheme())));
    expect(json.summary).toEqual({ errors: 1, warnings: 2, allowed: 0 });
  });
});

describe('BundledSchemaSource', () => {
  const fs = new MemoryFileSystem({
    '/schemas/theme-wp-7.1.json': '{"type":"object"}',
    '/pinned.json': '{"title":"pinned"}',
  });

  it('maps a schema URL to its bundled file, or uses the override', () => {
    expect(
      new BundledSchemaSource(fs, '/schemas').load('https://schemas.wp.org/wp/7.1/theme.json')
    ).toEqual({ type: 'object' });
    expect(
      new BundledSchemaSource(fs, '/schemas').load('https://schemas.wp.org/wp/6.0/theme.json')
    ).toBeUndefined();
    expect(
      new BundledSchemaSource(fs, '/schemas').load('https://example.com/other.json')
    ).toBeUndefined();
    expect(new BundledSchemaSource(fs, '/schemas', '/pinned.json').load('anything')).toEqual({
      title: 'pinned',
    });
  });

  it('throws for an unreadable or malformed explicit override', () => {
    expect(() => new BundledSchemaSource(fs, '/schemas', '/missing.json').load('anything')).toThrow(
      /Cannot read the schema file/
    );
    const broken = new MemoryFileSystem({ '/bad.json': '{' });
    expect(() => new BundledSchemaSource(broken, '/schemas', '/bad.json').load('anything')).toThrow(
      /bad\.json is not valid JSON/
    );
  });
});

describe('Cli', () => {
  const cli = (files: Record<string, string> = cleanFiles()) => {
    const out: string[] = [];
    const err: string[] = [];
    const fs = new MemoryFileSystem({
      ...onDisk(files),
      '/schemas/theme-wp-7.1.json': JSON.stringify(fakeSchema),
    });
    return {
      out,
      err,
      run: (argv: string[]) =>
        new Cli({
          fs,
          stdout: (t) => out.push(t),
          stderr: (t) => err.push(t),
          schemaDir: '/schemas',
        }).run(argv),
    };
  };

  it('exits 0 on the clean theme', () => {
    const c = cli();
    expect(c.run([ROOT])).toBe(0);
    expect(c.out.join('')).toMatch(/0 error\(s\), 0 warning\(s\)/);
  });

  it('exits 1 on errors, and supports --only and --format json', () => {
    const files = cleanFiles();
    files['templates/index.html'] += '<!-- wp:image {"id":3} /-->';
    const c = cli(files);
    expect(c.run([ROOT, '--only', 'markup/database-id', '--format', 'json'])).toBe(1);
    expect(JSON.parse(c.out.join('')).checks).toEqual(['markup/database-id']);
  });

  it('exits 1 when the recorded debt grew', () => {
    const files = cleanFiles();
    files['styles/blocks/button-dark.json'] = JSON.stringify({
      ...JSON.parse(files['styles/blocks/button-dark.json']),
      styles: { css: '& { margin: 12px; }' },
    });
    // A warning alone does not fail the run.
    expect(cli(files).run([ROOT, '--only', 'styles'])).toBe(0);
    files['.theme-validation.json'] = JSON.stringify({
      allow: [{ check: 'styles/raw-px', file: '*', max: 0 }],
    });
    expect(cli(files).run([ROOT, '--only', 'styles'])).toBe(1);
  });

  it('prints help and the check list', () => {
    const c = cli();
    expect(c.run(['--help'])).toBe(0);
    expect(c.out[0]).toBe(USAGE);
    expect(c.run(['--list'])).toBe(0);
    expect(c.out[1]).toMatch(/^theme-json\/schema\s+error\s+/);
  });

  it.each([
    [[], /Give the theme folder/],
    [[ROOT, '--format'], /--format needs a value/],
    [[ROOT, '--format', 'xml'], /Unknown format "xml"/],
    [[ROOT, '--bogus'], /Unexpected argument "--bogus"/],
    [[ROOT, '--only', 'nope'], /matches no check/],
    [[ROOT, ROOT], /Unexpected argument/],
    [['/nowhere'], /has no style\.css/],
  ])('exits 2 for %j', (argv, message) => {
    const c = cli();
    expect(c.run(argv as string[])).toBe(2);
    expect(c.err.join('')).toMatch(message);
  });

  it('uses --schema for every file, and exits 2 on a broken config', () => {
    const files = cleanFiles();
    // The partial has a slug; theme.json does not, so only the partial can fail.
    files['override.json'] = JSON.stringify({
      type: 'object',
      properties: { slug: { const: 'other' } },
    });
    const c = cli(files);
    expect(c.run([ROOT, '--only', 'theme-json/schema'])).toBe(0);
    expect(c.run([ROOT, '--schema', `${ROOT}/override.json`, '--only', 'theme-json/schema'])).toBe(
      1
    );
    expect(c.out.join('')).toMatch(/styles\/blocks\/button-dark\.json/);
    const brokenFiles = cleanFiles();
    brokenFiles['.theme-validation.json'] = '{';
    const broken = cli(brokenFiles);
    expect(broken.run([ROOT])).toBe(2);
    expect(broken.err.join('')).toMatch(/not valid JSON/);
  });

  it('exits 2 when --schema cannot be read or parsed', () => {
    const missing = cli();
    expect(missing.run([ROOT, '--schema', '/missing.json'])).toBe(2);
    expect(missing.err.join('')).toMatch(/Cannot read the schema file/);
    const files = cleanFiles();
    files['bad.json'] = '{';
    const broken = cli(files);
    expect(broken.run([ROOT, '--schema', `${ROOT}/bad.json`])).toBe(2);
    expect(broken.err.join('')).toMatch(/bad\.json is not valid JSON/);
  });
});
