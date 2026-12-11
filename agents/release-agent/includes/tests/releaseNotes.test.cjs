/**
 * Tests for release note compilation and condensing (#4195).
 * Author: LightSpeed Team
 * Date: 2026-12-09
 * Related: agents/release-agent/includes/releaseNotes.cjs
 */
const { describe, it } = require('node:test');
const { strict: assert } = require('node:assert');

const notes = require('../releaseNotes.cjs');

const CHANGELOG = `# Changelog

## [Unreleased]

### Added

- Next thing.

## [1.1.0] - 2026-12-04

### Added

- New widget.
- New gadget
  with a wrapped continuation line.

### Fixed

- A bug.

## [1.0.0] - 2026-08-24

### Added

- First release.
`;

describe('extractChangelogSection', () => {
  it('returns only the requested version section', () => {
    const section = notes.extractChangelogSection(CHANGELOG, '1.1.0');
    assert.match(section, /### Added/);
    assert.match(section, /New widget/);
    assert.match(section, /A bug/);
    assert.doesNotMatch(section, /First release/);
    assert.doesNotMatch(section, /Next thing/);
  });

  it('accepts a leading v and returns null when the version is absent', () => {
    assert.match(notes.extractChangelogSection(CHANGELOG, 'v1.0.0'), /First release/);
    assert.equal(notes.extractChangelogSection(CHANGELOG, '9.9.9'), null);
    assert.equal(notes.extractChangelogSection('', '1.1.0'), null);
  });

  it('keeps headings after a fence whose info string has a comment marker', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '```html <!-- example',
      'inside',
      '```',
      '## Contributors',
      '- Boundary.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /inside/);
    assert.doesNotMatch(section, /Boundary/);
  });

  it('does not treat comment markers in indented code as comments', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Item.',
      '',
      '    <!-- literal',
      '',
      '## Contributors',
      '- Boundary.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /<!-- literal/);
    assert.doesNotMatch(section, /Boundary/);
  });

  it('ignores headings inside Markdown comment blocks', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Item.',
      '<!--',
      '## Contributors',
      '-->',
      '- Visible bullet.',
      '## Contributors',
      '- Boundary.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /Item/);
    assert.match(section, /Visible bullet/);
    assert.doesNotMatch(section, /Boundary/);
  });

  it('keeps comment markers inside fenced examples', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '```html',
      '<!-- example -->',
      '```',
      '- After.',
      '## Contributors',
      '- Boundary.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /<!-- example -->/);
    assert.doesNotMatch(section, /Boundary/);
  });

  it('keeps comment markers inside inline code spans', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      'Use `<!-- marker -->` in templates.',
      '## Contributors',
      '- Boundary.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /`<!-- marker -->`/);
    assert.doesNotMatch(section, /Boundary/);
  });

  it('keeps reference definitions that sit below the next release heading', () => {
    const changelog = [
      '# Changelog',
      '## [1.1.0] - 2026-12-04',
      '- Follow the [upgrade guide][guide].',
      '## [1.0.0] - 2026-08-24',
      '- First.',
      '',
      '[guide]: https://example.com/upgrade',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /\[guide\]: https:\/\/example\.com\/upgrade/);
    assert.doesNotMatch(section, /First/);
  });

  it('ignores reference definitions inside fenced examples', () => {
    const changelog = [
      '# Changelog',
      '## [1.1.0] - 2026-12-04',
      '- Follow the [guide][g].',
      '## [1.0.0] - 2026-08-24',
      '```md',
      '[g]: https://example.com/fenced',
      '```',
      '[g]: https://example.com/real',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /\[g\]: https:\/\/example\.com\/real/);
    assert.doesNotMatch(section, /example\.com\/fenced/);
  });

  it('keeps a shorter fence inside a longer one', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '````md',
      '```',
      '## Still content',
      '```',
      '````',
      '## Contributors',
      '- Boundary.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /Still content/);
    assert.doesNotMatch(section, /Boundary/);
  });

  it('ignores level-2 headings inside fenced code blocks', () => {
    const changelog = [
      '# Changelog',
      '## [1.1.0] - 2026-12-04',
      '### Added',
      '- Example:',
      '```md',
      '## Contributors',
      '```',
      '- After the fence.',
      '## Contributors',
      '- Real boundary.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /After the fence/);
    assert.doesNotMatch(section, /Real boundary/);
  });

  it('keeps a heading nested in a list item from ending the section', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Migration steps',
      '',
      '  ## Example',
      '  - Step one.',
      '',
      '## [1.0.0] - 2026-08-24',
      '- First release.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /## Example/);
    assert.match(section, /Step one/);
    assert.doesNotMatch(section, /First release/);
  });

  it('still ends the section at an indented top-level heading', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      'Some prose.',
      '',
      '  ## Contributors',
      '- Not release content.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /Some prose/);
    assert.doesNotMatch(section, /Not release content/);
  });

  it('ends a list before an unindented fenced example', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Item.',
      '```md',
      'example',
      '```',
      '  ## Contributors',
      '- Not release content.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /example/);
    assert.doesNotMatch(section, /Not release content/);
  });

  it('does not treat a thematic break as a list item', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Item.',
      '* * *',
      '  ## Contributors',
      '- Not release content.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /Item\./);
    assert.doesNotMatch(section, /Not release content/);
  });
});

describe('buildCompareLink', () => {
  it('links the previous tag to the new tag', () => {
    assert.equal(
      notes.buildCompareLink({ repo: 'o/r', previousTag: 'v1.0.0', tag: 'v1.1.0' }),
      'https://github.com/o/r/compare/v1.0.0...v1.1.0'
    );
  });

  it('compares the tag with the default branch when there is no previous tag', () => {
    assert.equal(
      notes.buildCompareLink({ repo: 'o/r', tag: 'v1.1.0' }),
      'https://github.com/o/r/compare/v1.1.0'
    );
  });

  it('returns nothing without a repository', () => {
    assert.equal(notes.buildCompareLink({ tag: 'v1.1.0' }), '');
  });
});

describe('compileReleaseNotes', () => {
  it('includes the changelog section and the compare link', () => {
    const out = notes.compileReleaseNotes({
      changelog: CHANGELOG,
      version: '1.1.0',
      repo: 'o/r',
      previousTag: 'v1.0.0',
    });
    assert.equal(out.condensed, false);
    assert.equal(out.sectionFound, true);
    assert.match(out.body, /^## v1\.1\.0/);
    assert.match(out.body, /New widget/);
    assert.match(
      out.body,
      /\*\*Full Changelog\*\*: https:\/\/github\.com\/o\/r\/compare\/v1\.0\.0\.\.\.v1\.1\.0/
    );
  });

  it('says when no changelog section exists instead of failing', () => {
    const out = notes.compileReleaseNotes({
      changelog: CHANGELOG,
      version: '2.0.0',
      repo: 'o/r',
      previousTag: 'v1.1.0',
    });
    assert.equal(out.sectionFound, false);
    assert.match(out.body, /No changelog section found for 2\.0\.0/);
  });

  it('condenses oversized notes to headings, item titles and a full changelog link', () => {
    // Each entry has a wrapped continuation line, so condensing keeps every
    // heading and item title well under the limit.
    const items = Array.from(
      { length: 900 },
      (_, index) => `- Item ${index}\n  ${'detail '.repeat(20)}`
    );
    const huge = `## [2.0.0]\n\n### Added\n\n${items.join('\n')}\n\n### Fixed\n\n- One fix.\n`;
    const out = notes.compileReleaseNotes({
      changelog: huge,
      version: '2.0.0',
      repo: 'o/r',
      previousTag: 'v1.0.0',
    });

    assert.equal(out.condensed, true);
    assert.ok(out.length <= notes.GITHUB_RELEASE_BODY_LIMIT, `${out.length} <= limit`);
    assert.match(out.body, /^## v2\.0\.0/);
    assert.match(out.body, /### Added/);
    assert.match(out.body, /### Fixed/);
    assert.match(out.body, /- Item 0$/m);
    assert.match(out.body, /- One fix\./);
    assert.match(
      out.body,
      /Full changelog: https:\/\/github\.com\/o\/r\/blob\/v2\.0\.0\/CHANGELOG\.md/
    );
    assert.doesNotMatch(out.body, /detail detail detail detail detail detail/);
  });

  it('drops headings and items inside fenced blocks when condensing', () => {
    const items = Array.from(
      { length: 900 },
      (_, index) => `- Item ${index}\n  ${'detail '.repeat(20)}`
    );
    const huge =
      `## [2.0.0]\n\n### Added\n\n` +
      '```md\n## Fenced heading\n- Fenced item\n```\n' +
      `${items.join('\n')}\n`;
    const out = notes.compileReleaseNotes({
      changelog: huge,
      version: '2.0.0',
      repo: 'o/r',
      previousTag: 'v1.0.0',
    });
    assert.equal(out.condensed, true);
    assert.doesNotMatch(out.body, /Fenced heading/);
    assert.doesNotMatch(out.body, /Fenced item/);
    assert.match(out.body, /- Item 0$/m);
  });

  it('keeps nested list items but not indented code when condensing', () => {
    const items = Array.from(
      { length: 900 },
      (_, index) => `- Item ${index}\n  ${'detail '.repeat(20)}`
    );
    const huge =
      `## [2.0.0]\n\n### Added\n\n` +
      `    ## Indented heading\n    - Indented code item\n\n` +
      `- Parent\n  - Nested item\n\n` +
      `${items.join('\n')}\n`;
    const out = notes.compileReleaseNotes({
      changelog: huge,
      version: '2.0.0',
      repo: 'o/r',
      previousTag: 'v1.0.0',
    });
    assert.equal(out.condensed, true);
    assert.match(out.body, /^ {2}- Nested item$/m);
    assert.doesNotMatch(out.body, /Indented heading/);
    assert.doesNotMatch(out.body, /Indented code item/);
  });

  it('keeps ordered list items when condensing', () => {
    const items = Array.from(
      { length: 900 },
      (_, index) => `- Item ${index}\n  ${'detail '.repeat(20)}`
    );
    const huge =
      `## [2.0.0]\n\n### Added\n\n` +
      `1. Enable the setting\n   ${'wrapped detail '.repeat(30)}\n\n` +
      `+ Plus marker item\n\n` +
      `${items.join('\n')}\n`;
    const out = notes.compileReleaseNotes({
      changelog: huge,
      version: '2.0.0',
      repo: 'o/r',
      previousTag: 'v1.0.0',
    });
    assert.equal(out.condensed, true);
    assert.match(out.body, /^1\. Enable the setting$/m);
    assert.match(out.body, /^\+ Plus marker item$/m);
  });

  it('does not split a surrogate pair when shortening', () => {
    const item = `- ${'a'.repeat(156)}😀${'x'.repeat(10)}`;
    const out = notes.condenseReleaseNotes(`## v2.0.0\n\n${item}`, {
      maxLength: 100000,
      fullChangelogUrl: '',
      compareLink: '',
    });
    // The emoji sits on the cut boundary and is removed whole.
    assert.equal(out.includes('😀'), false);
    assert.doesNotMatch(out, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it('keeps a complete link when shortening a condensed entry', () => {
    const item = `- ${'a'.repeat(100)} [guide](https://example.com/guide) ${'b'.repeat(100)}`;
    const out = notes.condenseReleaseNotes(`## v2.0.0\n\n${item}`, {
      maxLength: 100000,
      fullChangelogUrl: '',
      compareLink: '',
    });
    assert.match(out, /\[guide\]\(https:\/\/example\.com\/guide\)/);
  });

  it('keeps the readable label when a link cannot fit a condensed entry', () => {
    const longLink = `[Upgrade guide](https://example.com/${'x'.repeat(80)})`;
    const item = `- ${'a'.repeat(140)} ${longLink} trailing`;
    const out = notes.condenseReleaseNotes(`## v2.0.0\n\n${item}`, {
      maxLength: 100000,
      fullChangelogUrl: '',
      compareLink: '',
    });
    assert.match(out, /Upgrade guide…/);
    assert.doesNotMatch(out, /https:\/\/example\.com\/x/);
  });

  it('never truncates a link destination in the final condensed cut', () => {
    const items = Array.from(
      { length: 40 },
      (_, index) =>
        `- Item ${index} [guide ${index}](https://example.com/a/very/long/path/${index})`
    );
    const out = notes.condenseReleaseNotes(items.join('\n'), { maxLength: 900 });
    assert.match(out, /Notes truncated/);
    assert.ok(out.length <= 900);
    // No link left open just before the truncation marker.
    assert.doesNotMatch(out, /\]\([^)]*\[Notes truncated/);
  });

  it('keeps definitions used by condensed entries', () => {
    const items = Array.from(
      { length: 900 },
      (_, index) => `- Item ${index}\n  ${'detail '.repeat(20)}`
    );
    const changelog =
      `## [2.0.0]\n\n### Added\n\n- Follow the [guide][g].\n` +
      `${items.join('\n')}\n\n[g]: https://example.com/guide\n`;
    const out = notes.compileReleaseNotes({
      changelog,
      version: '2.0.0',
      repo: 'o/r',
      previousTag: 'v1.0.0',
    });
    assert.equal(out.condensed, true);
    assert.match(out.body, /- Follow the \[guide\]\[g\]\./);
    assert.match(out.body, /\[g\]: https:\/\/example\.com\/guide/);
  });

  it('keeps bullets that reference the compare URL when condensing', () => {
    const items = Array.from(
      { length: 900 },
      (_, index) => `- Item ${index}\n  ${'detail '.repeat(20)}`
    );
    const huge =
      `## [2.0.0]\n\n### Added\n\n` +
      `- See https://github.com/o/r/compare/v1.0.0...v2.0.0 for context\n` +
      `${items.join('\n')}\n`;
    const out = notes.compileReleaseNotes({
      changelog: huge,
      version: '2.0.0',
      repo: 'o/r',
      previousTag: 'v1.0.0',
    });
    assert.equal(out.condensed, true);
    assert.match(
      out.body,
      /- See https:\/\/github\.com\/o\/r\/compare\/v1\.0\.0\.\.\.v2\.0\.0 for context/
    );
  });

  it('never returns more than the limit when even the condensed notes overflow', () => {
    const items = Array.from({ length: 2000 }, (_, index) => `- ${index} ${'y'.repeat(200)}`);
    const huge = `## [3.0.0]\n\n### Added\n\n${items.join('\n')}\n`;
    const out = notes.compileReleaseNotes({ changelog: huge, version: '3.0.0', repo: 'o/r' });
    assert.equal(out.condensed, true);
    assert.ok(out.length <= notes.GITHUB_RELEASE_BODY_LIMIT);
    assert.match(out.body, /Notes truncated/);
  });
});
