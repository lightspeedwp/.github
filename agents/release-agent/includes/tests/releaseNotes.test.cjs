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

  it('accepts an uppercase V in a bare version heading', () => {
    const changelog = [
      '## V1.2.3',
      '',
      '- Entry.',
      '',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.2.3');
    // plainVersion accepts either case, so the heading match must too.
    assert.match(section, /Entry/);
    assert.doesNotMatch(section, /Old/);
  });

  it('keeps headings after a fence whose info string has a comment marker', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '```html <!-- example',
      'inside',
      '```',
      '- Visible entry.',
      '## Contributors',
      '- Boundary.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /inside/);
    // Extraction continues past the closing fence.
    assert.match(section, /Visible entry/);
    assert.doesNotMatch(section, /Boundary/);
  });

  it('does not turn the end of a comment into a heading', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '<!--',
      '--> ## Contributors',
      '- Fix login.',
      '## [1.0.0] - 2026-08-24',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /Fix login/);
    assert.doesNotMatch(section, /Contributors/);
  });

  it('keeps text after a multi-line inline comment', () => {
    const changelog = ['## [1.0.0]', '', 'before <!-- hidden', 'hidden --> after'].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.0.0');
    // The comment began mid-paragraph: its closing line is not an HTML block,
    // so the trailing text is still Markdown.
    assert.match(section, /after/);
  });

  it('keeps a heading after a code span that contains a comment marker', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '',
      'Use `<!--` in templates.',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old entry.',
    ].join('\n');
    // The marker is inside the span: the next heading is still a heading.
    assert.match(notes.extractChangelogSection(changelog, '1.1.0'), /in templates/);
    assert.match(notes.extractChangelogSection(changelog, '1.0.0'), /Old entry/);
  });

  it('keeps scanning after an unmatched backtick run before a comment', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- A literal ` then ``<!--`` end',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old entry.',
    ].join('\n');
    // The double-backtick span makes `<!--` literal: the next release heading
    // is not swallowed as comment text, so 1.0.0 still extracts.
    assert.match(notes.extractChangelogSection(changelog, '1.1.0'), /``<!--`` end/);
    assert.match(notes.extractChangelogSection(changelog, '1.0.0'), /Old entry/);
  });

  it('keeps a comment open across the closing line of an inline one', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '',
      'text <!-- first',
      'end --> keep <!-- second',
      'leaked -->',
      '',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old entry.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    // The first comment was inline, so its closing line is still Markdown: the
    // second comment opened there stays open, and its text is not leaked.
    assert.match(section, /keep/);
    assert.doesNotMatch(section, /leaked/);
  });

  it('drops text after a one-line block comment', () => {
    const changelog = ['## [1.0.0]', '', '<!-- marker --> ## [0.9.0]', '', '- Old entry.'].join(
      '\n'
    );
    // The whole line is an HTML block: the `##` after --> is not a heading.
    assert.equal(notes.extractChangelogSection(changelog, '0.9.0'), null);
  });

  it('does not read a top-level break after a blockquote as a Setext title', () => {
    const section = notes.extractChangelogSection(
      '## [1.0.0]\n\n> q\nlazy\n---\n\nafter\n',
      '1.0.0'
    );
    // The `---` is a thematic break at the top level, not an underline for the
    // paragraph that lives inside the quote.
    assert.match(section, /after/);
  });

  it('keeps a blank line between a bullet list and a following ordered list', () => {
    const out = notes.condenseReleaseNotes('- First step\n\n2. Restart the service', {
      maxLength: 1000,
    });
    // Without the separator `2.` continues the bullet item's text.
    assert.match(out, /- First step\n\n2\. Restart the service/);
  });

  it('keeps a blank line between lists that use different markers', () => {
    const run = (body) => notes.condenseReleaseNotes(body, { maxLength: 1000 });
    // A new delimiter or bullet character starts a new list: dropping the blank
    // would leave `2)` unable to interrupt the paragraph, and `*` as lazy text.
    assert.match(run('1. Install\n\n2) Restart'), /1\. Install\n\n2\) Restart/);
    assert.match(run('- One\n\n* Two'), /- One\n\n\* Two/);
    // Ordinary siblings of one list still condense together.
    assert.match(run('1. Install\n\n2. Restart'), /1\. Install\n2\. Restart/);
    assert.match(run('- One\n\n- Two'), /- One\n- Two/);
  });

  it('keeps ordered siblings nested four spaces deep', () => {
    const out = notes.condenseReleaseNotes('- Parent\n    1. First\n    2. Second', {
      maxLength: 1000,
    });
    // Both markers stay four spaces deep under the parent, not lazy text.
    assert.match(out, /^ {4}1\. First$/m);
    assert.match(out, /^ {4}2\. Second$/m);
  });

  it('keeps adjacent siblings of one list together', () => {
    const out = notes.condenseReleaseNotes('- One\n- Two', { maxLength: 1000 });
    assert.match(out, /- One\n- Two/);
    assert.doesNotMatch(out, /- One\n\n- Two/);
  });

  it('keeps a tab-indented list item when condensing', () => {
    const out = notes.condenseReleaseNotes('- Parent\n\t- Child', { maxLength: 1000 });
    // The scanner sees the child item; the condenser must not drop it for its tab.
    assert.match(out, /Child/);
  });

  it('ends a quoted HTML comment when its quote ends', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '',
      '> <!-- example',
      '',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old entry.',
    ].join('\n');
    // The blank line ends the quote, and the comment inside it ends with it.
    const section = notes.extractChangelogSection(changelog, '1.0.0');
    assert.ok(section);
    assert.match(section, /Old entry\./);
  });

  it('collects a definition directly after a raw HTML block', () => {
    const markdown = ['<pre>', 'example', '</pre>', '[g]: docs/GUIDE.md', '', '[Guide][g]'].join(
      '\n'
    );
    const out = notes.absolutiseLinks(markdown, {
      repo: 'o/r',
      ref: 'v1.2.3',
      webBaseUrl: 'https://github.com',
    });
    // </pre> ends the block: the definition starts a new one without a blank line.
    assert.match(out, /\[g\]: https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/GUIDE\.md/);
  });

  it('does not let an escaped backtick open a code span', () => {
    // Old behaviour: the escaped tick opened a span to the final tick, so the
    // link between them was treated as code and left unrewritten.
    const out = notes.absolutiseLinks('Use \\` and [Guide](docs/GUIDE.md) \\`', {
      repo: 'o/r',
      ref: 'v1.2.3',
      webBaseUrl: 'https://github.com',
    });
    assert.match(out, /\[Guide\]\(https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/GUIDE\.md\)/);
  });

  it('keeps a type-6 HTML block opened by a list item literal', () => {
    const markdown = [
      '- <div>',
      '  [Guide](docs/GUIDE.md)',
      '',
      '- Real [Guide](docs/GUIDE.md)',
    ].join('\n');
    const out = notes.absolutiseLinks(markdown, {
      repo: 'o/r',
      ref: 'v1.2.3',
      webBaseUrl: 'https://github.com',
    });
    assert.match(out, /- <div>\n {2}\[Guide\]\(docs\/GUIDE\.md\)/);
    assert.match(
      out,
      /- Real \[Guide\]\(https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/GUIDE\.md\)/
    );
  });

  it('opens a type-1 HTML block on a sibling list item', () => {
    const markdown = ['- First', '- <pre>', '  [Guide](docs/GUIDE.md)', '  </pre>'].join('\n');
    const out = notes.absolutiseLinks(markdown, {
      repo: 'o/r',
      ref: 'v1.2.3',
      webBaseUrl: 'https://github.com',
    });
    // The second bullet is a sibling at column 2, not a child of the first at 4:
    // the two-space continuation stays inside its block.
    assert.match(out, /\[Guide\]\(docs\/GUIDE\.md\)/);
  });

  it('recognises a type-1 HTML block on an item continuation line', () => {
    const markdown = [
      '- outer',
      '  - nested',
      '      <pre>',
      '      [Guide](docs/GUIDE.md)',
      '      </pre>',
    ].join('\n');
    const out = notes.absolutiseLinks(markdown, {
      repo: 'o/r',
      ref: 'v1.2.3',
      webBaseUrl: 'https://github.com',
    });
    // Six spaces is paragraph content two columns past the nested item (4):
    // the example link stays literal.
    assert.match(out, /\[Guide\]\(docs\/GUIDE\.md\)/);
  });

  it('keeps a link query out of path normalisation', () => {
    const out = notes.absolutiseLinks('[Guide](docs/GUIDE.md?path=foo/../bar)', {
      repo: 'o/r',
      ref: 'v1.2.3',
      webBaseUrl: 'https://github.com',
    });
    // Only the path is normalised: the query is kept as written.
    assert.match(
      out,
      /\[Guide\]\(https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/GUIDE\.md\?path=foo\/\.\.\/bar\)/
    );
  });

  it('keeps a type-1 HTML block opened by a list item literal', () => {
    const markdown = [
      '- <pre>',
      '  [Guide](docs/GUIDE.md)',
      '  </pre>',
      '',
      '- Real [Guide](docs/GUIDE.md)',
    ].join('\n');
    const out = notes.absolutiseLinks(markdown, {
      repo: 'o/r',
      ref: 'v1.2.3',
      webBaseUrl: 'https://github.com',
    });
    // The example inside <pre> is literal HTML content...
    assert.match(out, /- <pre>\n {2}\[Guide\]\(docs\/GUIDE\.md\)\n {2}<\/pre>/);
    // ...while the same link in list prose is still rewritten.
    assert.match(
      out,
      /- Real \[Guide\]\(https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/GUIDE\.md\)/
    );
  });

  it('does not end a paragraph at a closing type-1 tag', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '',
      'See the closing tag:',
      '</pre>',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old entry.',
    ].join('\n');
    // A closing tag cannot interrupt a paragraph: the heading is visible.
    const section = notes.extractChangelogSection(changelog, '1.0.0');
    assert.ok(section);
    assert.match(section, /Old entry\./);
  });

  it('ends a type-1 HTML block at any type-1 end tag', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '',
      'Intro.',
      '',
      '<pre>',
      'example',
      '</style>',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old entry.',
    ].join('\n');
    // CommonMark ends the block at </style>: the next heading is visible.
    const section = notes.extractChangelogSection(changelog, '1.0.0');
    assert.ok(section);
    assert.match(section, /Old entry\./);
  });

  it('ends a raw HTML block with its list item', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '',
      '- item',
      '  <pre>',
      '',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old entry.',
    ].join('\n');
    // The unclosed <pre> is a leaf of the item: the next top-level heading is
    // visible, so the older section can still be extracted.
    const section = notes.extractChangelogSection(changelog, '1.0.0');
    assert.ok(section);
    assert.match(section, /Old entry\./);
  });

  it('ends a list before a top-level HTML block', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '',
      '- Fix login',
      '',
      '<pre>',
      'example',
      '</pre>',
      '  ## Contributors',
      '',
      '- Thanks.',
      '',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old entry.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    // Two spaces may still be top-level: the heading after the example ends the
    // section instead of being read as a child of the ended list item.
    assert.match(section || '', /Fix login/);
    assert.doesNotMatch(section || '', /Thanks/);
  });

  it('ends a quoted comment when its quote ends', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '',
      '> <!-- example',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old entry.',
    ].join('\n');
    // The heading after the quote is not inside the quoted comment: 1.0.0
    // still extracts instead of being stripped as commented.
    assert.match(notes.extractChangelogSection(changelog, '1.0.0') || '', /Old entry/);
  });

  it('ends a block comment at its closing line', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '<!-- example',
      '--> <span title="<!--">note</span>',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old entry.',
    ].join('\n');
    // The rest of the closing line is discarded: no comment reopens from it.
    assert.match(notes.extractChangelogSection(changelog, '1.0.0') || '', /Old entry/);
  });

  it('keeps a heading inside CDATA as content', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '',
      '<![CDATA[',
      '## Example',
      ']]>',
      '',
      'After cdata.',
      '',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old entry.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    // The CDATA section ends at `]]>`, so the heading is content.
    assert.match(section, /## Example/);
    assert.match(section, /After cdata/);
    assert.doesNotMatch(section, /Old entry/);
  });

  it('reads a self-closing block tag as HTML', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '',
      '<hr/>',
      '## Example',
      '',
      'More notes.',
      '',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old entry.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    // `<hr/>` opens a block: the heading is its content, not the next section.
    assert.match(section, /## Example/);
    assert.doesNotMatch(section, /Old entry/);
  });

  it('reads a lone closing tag as an HTML block, not as text', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '',
      '- First entry.',
      '',
      '</pre>',
      '<pre>',
      '',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old entry.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    // `</pre>` opens a type-7 block: the `<pre>` on the next line is its
    // content, so it cannot open a type-1 block that swallows 1.0.0.
    assert.doesNotMatch(section, /Old entry/);
    // And the older heading is still a heading: it must not be swallowed.
    assert.match(notes.extractChangelogSection(changelog, '1.0.0'), /Old entry/);
  });

  it('keeps a top-level blank-line HTML block open after a list item', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '',
      '- item',
      '  <pre>',
      '  </pre>',
      '',
      '<div>',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old entry.',
    ].join('\n');
    // The <div> is top-level: the example heading inside it is not a release
    // heading, so no section is found for 1.0.0.
    assert.equal(notes.extractChangelogSection(changelog, '1.0.0'), null);
  });

  it('keeps a heading nested under a content-less list item', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Notes.',
      '',
      '-',
      '  ## Not a release heading',
      '- Real fix.',
      '## [1.0.0] - 2026-08-24',
    ].join('\n');
    assert.match(notes.extractChangelogSection(changelog, '1.1.0'), /Real fix/);
  });

  it('replaces the whole duplicate definition, title included', () => {
    const text = [
      '# Changelog',
      '',
      '[d]: https://example.com/global "Global"',
      '',
      '## [1.1.0] - 2026-12-04',
      '',
      '- Thing ([docs][d]).',
      '',
      '[d]: https://example.com/section "Local"',
      '',
    ].join('\n');
    const section = notes.extractChangelogSection(text, '1.1.0');
    assert.match(section, /\[d\]: https:\/\/example\.com\/global "Global"/);
    // The local title must not survive beside the published destination.
    assert.doesNotMatch(section, /Local/);
  });

  it('accepts an unindented wrapped destination from the full changelog', () => {
    const text = [
      '## [1.1.0] - 2026-12-04',
      '',
      '- Thing ([docs][g]).',
      '',
      '## [1.0.0] - 2026-08-24',
      '',
      '[g]:',
      '/docs/GUIDE.md',
      '',
    ].join('\n');
    const section = notes.extractChangelogSection(text, '1.1.0');
    assert.match(section, /\[g\]:\s*\/docs\/GUIDE\.md/);
  });

  it('does not take a heading for a wrapped destination', () => {
    const text = [
      '## [1.1.0] - 2026-12-04',
      '',
      '- Thing ([docs][g]).',
      '',
      '[g]:',
      '## Contributors',
      '',
    ].join('\n');
    const section = notes.extractChangelogSection(text, '1.1.0');
    assert.doesNotMatch(section, /\[g\]:\s*##/);
  });

  it('ends a list item comment with the item', () => {
    // An unclosed comment inside a list item ends with that item, so the next
    // release heading is not swallowed as comment text.
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '',
      '- Item.',
      '    <!-- unclosed',
      '',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old.',
      '',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.0.0');
    assert.match(section, /- Old\./);
    // The comment belongs to the list item, so 1.1.0 keeps the item and not the comment.
    const own = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(own, /- Item\./);
    assert.doesNotMatch(own, /unclosed/);
  });

  it('does not treat comment markers in indented code as comments', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Item.',
      '',
      '      <!-- literal',
      '',
      '## Contributors',
      '- Boundary.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /<!-- literal/);
    assert.doesNotMatch(section, /Boundary/);
  });

  it('does not open a comment from indented code after a comment block', () => {
    // The comment block ends at -->; the indented marker below is code, not a
    // new comment, so it must not swallow the list item after it.
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '<!-- metadata -->',
      '    <!-- literal',
      '- Important fix.',
      '## Contributors',
      '- Boundary.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.doesNotMatch(section, /metadata/);
    assert.match(section, /<!-- literal/);
    assert.match(section, /Important fix/);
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

  it('does not keep a definition only a code span mentions', () => {
    const body = [
      '## v2.0.0',
      '',
      '- Use `[guide]` literally.',
      '',
      '[guide]: https://example.com/guide',
    ].join('\n');
    const out = notes.condenseReleaseNotes(body, {
      maxLength: notes.GITHUB_RELEASE_BODY_LIMIT,
    });
    // The code span is not a reference, so the definition is not needed.
    assert.doesNotMatch(out, /\[guide\]:/);
  });

  it('matches reference labels with collapsed whitespace', () => {
    const changelog = [
      '# Changelog',
      '',
      '[Upgrade Guide]: docs/UPGRADE.md',
      '',
      '## [1.1.0] - 2026-12-04',
      '',
      '- Read [it][Upgrade  Guide].',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    // CommonMark matches the use with the definition despite the double space.
    assert.match(section, /\[Upgrade Guide\]: docs\/UPGRADE\.md/);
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

  it('keeps a reference after an even backslash run', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- A literal backslash before the reference: \\\\[guide].',
      '## [1.0.0] - 2026-08-24',
      '',
      '[guide]: docs/GUIDE.md',
    ].join('\n');
    // Two backslashes render one literal backslash: the reference is live.
    assert.match(notes.extractChangelogSection(changelog, '1.1.0'), /\[guide\]: docs\/GUIDE\.md/);
    // One backslash escapes the bracket: the reference is literal text.
    const escaped = notes.extractChangelogSection(
      [
        '## [1.1.0] - 2026-12-04',
        '- A literal bracket: \\[guide].',
        '## [1.0.0] - 2026-08-24',
        '',
        '[guide]: docs/GUIDE.md',
      ].join('\n'),
      '1.1.0'
    );
    assert.doesNotMatch(escaped || '', /\[guide\]:/);
  });

  it('folds reference labels as CommonMark does', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Follow the [upgrade guide][ẞ].',
      '## [1.0.0] - 2026-08-24',
      '',
      '[SS]: docs/UPGRADE.md',
    ].join('\n');
    // Case folding makes ẞ and SS the same label: the definition is carried.
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /\[SS\]: docs\/UPGRADE\.md/);
  });

  it('keeps dotless i distinct from i in reference labels', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- [Install][i]',
      '## [1.0.0] - 2026-08-24',
      '',
      '[ı]: docs/TURKISH.md',
      '[i]: docs/INSTALL.md',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    // Case folding does not merge ı into i: the valid definition is kept.
    assert.match(section, /\[i\]: docs\/INSTALL\.md/);
    assert.doesNotMatch(section, /TURKISH/);
  });

  it('does not let an invalid destination reserve a label', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Follow the [guide][g].',
      '## [1.0.0] - 2026-08-24',
      '',
      '[g]: docs/OLD(.md',
      '',
      '[g]: docs/NEW.md',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    // The first line is prose (an unmatched parenthesis), not a definition.
    assert.match(section, /\[g\]: docs\/NEW\.md/);
    assert.doesNotMatch(section, /OLD/);
  });

  it('folds final sigma into sigma', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- [Guide][ς]',
      '## [1.0.0] - 2026-08-24',
      '',
      '[σ]: docs/GUIDE.md',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /\[σ\]: docs\/GUIDE\.md/);
  });

  it('ignores a definition-shaped paragraph line', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Follow the [guide][g].',
      '## [1.0.0] - 2026-08-24',
      'Example:',
      '[g]: docs/OLD.md',
      '',
      '[g]: docs/NEW.md',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    // The first [g] is prose under "Example:", so the real definition wins.
    assert.match(section, /\[g\]: docs\/NEW\.md/);
    assert.doesNotMatch(section, /OLD\.md/);
  });

  it('keeps definitions after a multiline title continuation', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Follow the [guide][g].',
      '## [1.0.0] - 2026-08-24',
      '',
      '[a]: docs/A.md',
      '  "A title"',
      '[g]: docs/GUIDE.md',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /\[g\]: docs\/GUIDE\.md/);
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

  it('treats a comment after a list-item fence as a real comment', () => {
    const changelog = [
      '## [Unreleased]',
      '- Example:',
      '  ~~~md',
      '  code',
      '<!--',
      '## [1.1.0]',
      'fake notes',
      '-->',
      '## [1.1.0] - 2026-12-04',
      '- Real notes.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /Real notes/);
    assert.doesNotMatch(section, /fake notes/);
  });

  it('closes a final list-item fence at its content indentation', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Follow the [guide][g].',
      '- Example:',
      '  ~~~md',
      '  code',
      '## [1.0.0] - 2026-08-24',
      '- First.',
      '',
      '[g]: https://example.com/upgrade',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    // The fence closes inside the item, before the appended definition.
    assert.match(section, / {2}~~~\n\n\[g\]: https:\/\/example\.com\/upgrade/);
    assert.doesNotMatch(section, /^~~~$/m);
  });

  it('closes a final quoted fence inside its quote', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Follow the [guide][g].',
      '',
      '> ~~~md',
      '> code',
      '## [1.0.0] - 2026-08-24',
      '- First.',
      '',
      '[g]: https://example.com/upgrade',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    // The fence closes inside the quote, before the appended definition: a
    // bare marker would open a new top-level fence and swallow it.
    assert.match(section, /\n> ~~~\n\n\[g\]: https:\/\/example\.com\/upgrade/);
    assert.doesNotMatch(section, /^~~~/m);
  });

  it('closes a doubly quoted fence inside both quotes', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Follow the [guide][g].',
      '',
      '>> ~~~md',
      '>> code',
      '## [1.0.0] - 2026-08-24',
      '- First.',
      '',
      '[g]: https://example.com/upgrade',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    // The marker repeats the fence's own quote prefix: one level would leave
    // an empty code block inside the outer quote and swallow the definition.
    assert.match(section, /\n>> ~~~\n\n\[g\]: https:\/\/example\.com\/upgrade/);
    assert.doesNotMatch(section, /^> ~~~/m);
  });

  it('ignores image references inside raw HTML', () => {
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    const notesText = [
      '<pre>',
      '![Guide]',
      '</pre>',
      '',
      'Read the [guide][Guide].',
      '',
      '[Guide]: docs/GUIDE.md',
    ].join('\n');
    // The <pre> example is not a live image: the real link keeps the file view.
    assert.match(
      notes.absolutiseLinks(notesText, linkOptions),
      /\[Guide\]: https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/GUIDE\.md/
    );
  });

  it('treats an escaped image marker as a reference link', () => {
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    // `\!` is literal: the bracket is an ordinary reference, served as a file page.
    assert.match(
      notes.absolutiseLinks('\\![Guide]\n\n[Guide]: docs/GUIDE.md', linkOptions),
      /\[Guide\]: https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/GUIDE\.md/
    );
    // An unescaped marker stays an image.
    assert.match(
      notes.absolutiseLinks('![Diagram]\n\n[Diagram]: docs/diagram.png', linkOptions),
      /\[Diagram\]: https:\/\/github\.com\/o\/r\/raw\/v1\.2\.3\/docs\/diagram\.png/
    );
  });

  it('uses raw URLs for shortcut image references', () => {
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    assert.match(
      notes.absolutiseLinks('![Diagram]\n\n[Diagram]: docs/diagram.png', linkOptions),
      /\[Diagram\]: https:\/\/github\.com\/o\/r\/raw\/v1\.2\.3\/docs\/diagram\.png/
    );
    // An ordinary link definition keeps the file view.
    assert.match(
      notes.absolutiseLinks('[guide][g]\n\n[g]: docs/GUIDE.md', linkOptions),
      /\[g\]: https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/GUIDE\.md/
    );
    // Image-like text in a code span is not an image reference.
    assert.match(
      notes.absolutiseLinks(
        '`![Guide]`\n\n[Read the guide][Guide]\n\n[Guide]: docs/GUIDE.md',
        linkOptions
      ),
      /\[Guide\]: https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/GUIDE\.md/
    );
  });

  it('rewrites a linked image inside out', () => {
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    assert.equal(
      notes.absolutiseLinks('[![Diagram](docs/diagram.png)](docs/GUIDE.md)', linkOptions),
      '[![Diagram](https://github.com/o/r/raw/v1.2.3/docs/diagram.png)](https://github.com/o/r/blob/v1.2.3/docs/GUIDE.md)'
    );
  });

  it('keeps a span literal after an unmatched backtick run', () => {
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    // The single backtick is literal; the double-backtick span is code.
    const out = notes.absolutiseLinks(
      'One literal `, then ``[Guide](docs/GUIDE.md)``.',
      linkOptions
    );
    assert.doesNotMatch(out, /https:\/\/github\.com/);
  });

  it('keeps code spans literal in a nested label', () => {
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    assert.equal(
      notes.absolutiseLinks('[`[manual](docs/guide.md)`](README.md)', linkOptions),
      '[`[manual](docs/guide.md)`](https://github.com/o/r/blob/v1.2.3/README.md)'
    );
  });

  it('keeps the image marker when the scan advances past a non-link bracket', () => {
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    // The image resumes at `!`, so it is still an image (raw URL), not a link.
    assert.equal(
      notes.absolutiseLinks('See [draft] and ![Diagram](docs/diagram.png)', linkOptions),
      'See [draft] and ![Diagram](https://github.com/o/r/raw/v1.2.3/docs/diagram.png)'
    );
  });

  it('rewrites a link whose label contains a code span', () => {
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    assert.equal(
      notes.absolutiseLinks('[`guide`](docs/GUIDE.md)', linkOptions),
      '[`guide`](https://github.com/o/r/blob/v1.2.3/docs/GUIDE.md)'
    );
    // A standalone code span stays literal.
    assert.equal(notes.absolutiseLinks('`[x](docs/X.md)`', linkOptions), '`[x](docs/X.md)`');
  });

  it('rewrites a link after a non-link bracket before its code span', () => {
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    // `[draft]` is not a link: the scan must continue to the next bracket
    // instead of splitting the real link at the backtick in its label.
    assert.equal(
      notes.absolutiseLinks('See [draft] then [Run `setup`](docs/GUIDE.md).', linkOptions),
      'See [draft] then [Run `setup`](https://github.com/o/r/blob/v1.2.3/docs/GUIDE.md).'
    );
  });

  it('does not close a code span on a longer backtick run', () => {
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    // The single opening run has no matching closing run: ``` is not a close.
    assert.equal(
      notes.absolutiseLinks('`[x](docs/X.md)```', linkOptions),
      '`[x](https://github.com/o/r/blob/v1.2.3/docs/X.md)```'
    );
  });

  it('leaves links inside a fence opened on the list marker line', () => {
    const markdown = '- ~~~md\n  [guide](docs/GUIDE.md)\n  ~~~';
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    assert.equal(notes.absolutiseLinks(markdown, linkOptions), markdown);
  });

  it('does not rewrite a prose line that looks like a definition', () => {
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    const markdown = ['Example:', '[g]: docs/LITERAL.md', '', '[g]: docs/REAL.md'].join('\n');
    const out = notes.absolutiseLinks(markdown, linkOptions);
    // The first line continues the paragraph: it is text, and the real
    // definition is the one pinned to the release tag.
    assert.match(out, /\[g\]: docs\/LITERAL\.md/);
    assert.match(out, /\[g\]: https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/REAL\.md/);
  });

  it('finds a section after a comment containing a raw HTML example', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '',
      '- New.',
      '',
      '<!-- example:',
      '<pre>',
      '-->',
      '',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old entry.',
    ].join('\n');
    // <pre> inside a comment is comment text: the comment still ends at -->,
    // and the next heading is a real section boundary.
    const section = notes.extractChangelogSection(changelog, '1.0.0');
    assert.ok(section);
    assert.match(section, /Old entry\./);
  });

  it('does not rewrite a definition inside a raw HTML example', () => {
    const markdown = ['<pre>', '[g]: docs/EXAMPLE.md', '</pre>', '', '[g]: docs/GUIDE.md'].join(
      '\n'
    );
    const out = notes.absolutiseLinks(markdown, {
      repo: 'o/r',
      ref: 'v1.2.3',
      webBaseUrl: 'https://github.com',
    });
    // The example is literal HTML, not a definition: only the real one is
    // pinned to the release tag.
    assert.match(out, /<pre>\n\[g\]: docs\/EXAMPLE\.md\n<\/pre>/);
    assert.match(out, /\[g\]: https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/GUIDE\.md/);
  });

  it('keeps the footer when the changelog URL only appears as code', () => {
    const url = 'https://example.com/changelog';
    const out = notes.condenseReleaseNotes(`- See \`${url}\` for the rest.`, {
      maxLength: 100000,
      fullChangelogUrl: url,
      compareLink: '',
    });
    // A code span renders as text, not a link: the footer is still the only
    // clickable path to the changelog.
    assert.match(out, new RegExp(`Full changelog: ${url}`));
  });

  it('keeps the footer when the URL sits in a multi-backtick code span', () => {
    const url = 'https://example.com/changelog';
    const out = notes.condenseReleaseNotes(`- See \`\`<${url}>\`\` for the rest.`, {
      maxLength: 100000,
      fullChangelogUrl: url,
      compareLink: '',
    });
    // The whole double-backtick span is code: the URL is text, not a link.
    assert.match(out, new RegExp(`Full changelog: ${url}`));
  });

  it('keeps the footer when the URL is only an HTML attribute', () => {
    const url = 'https://example.com/changelog';
    const out = notes.condenseReleaseNotes(`- See <span title="<${url}>">details</span>.`, {
      maxLength: 100000,
      fullChangelogUrl: url,
      compareLink: '',
    });
    // An attribute value is not a link readers can follow.
    assert.match(out, new RegExp(`Full changelog: ${url}`));
  });

  it('keeps a shortcut reference whole when the item is shortened', () => {
    const filler = 'x'.repeat(153);
    const body = `- ${filler} [guide]\n\n[guide]: https://example.com/guide`;
    const out = notes.condenseReleaseNotes(body, { maxLength: 100000 });
    // The preferred cut lands inside the shortcut reference: since its
    // definition exists it is a real link, kept whole instead of `[gu…`.
    assert.match(out, /\[guide\]/);
    assert.doesNotMatch(out, /\[gu?…/);
  });

  it('keeps a shortcut reference image whole when the item is shortened', () => {
    const filler = 'x'.repeat(150);
    const body = `- ${filler} ![diagram]\n\n[diagram]: https://example.com/d.png`;
    const out = notes.condenseReleaseNotes(body, { maxLength: 100000 });
    // The `!` is part of the image token: the cut must not leave `![diag…`.
    assert.match(out, /!\[diagram\]/);
    assert.doesNotMatch(out, /!\[diag?…/);
  });

  it('keeps the footer when a quoted attribute contains a > before a link', () => {
    const url = 'https://example.com/changelog';
    const out = notes.condenseReleaseNotes(`- See <span title="> [full](${url})">details</span>.`, {
      maxLength: 100000,
      fullChangelogUrl: url,
      compareLink: '',
    });
    // The first `>` is inside the quoted attribute: the link-shaped text after
    // it is still attribute text, not a link readers can follow.
    assert.match(out, new RegExp(`Full changelog: ${url}`));
  });

  it('keeps the footer when the changelog URL is only an attribute of a link', () => {
    const url = 'https://example.com/changelog';
    const out = notes.condenseReleaseNotes(`- See <span title="[full](${url})">details</span>.`, {
      maxLength: 100000,
      fullChangelogUrl: url,
      compareLink: '',
    });
    // Link-shaped attribute text is not a link readers can follow.
    assert.match(out, new RegExp(`Full changelog: ${url}`));
  });

  it('keeps the footer when a retained link is escaped', () => {
    const url = 'https://example.com/changelog';
    const out = notes.condenseReleaseNotes(`- Literal \\[full](${url}) example.`, {
      maxLength: 100000,
      fullChangelogUrl: url,
      compareLink: '',
    });
    // The escaped bracket renders as text: the footer is the only real link.
    assert.match(out, new RegExp(`Full changelog: ${url}`));
  });

  it('keeps the footer when the changelog URL only appears in an image', () => {
    const url = 'https://example.com/changelog';
    const out = notes.condenseReleaseNotes(`- ![full](${url})`, {
      maxLength: 100000,
      fullChangelogUrl: url,
      compareLink: '',
    });
    // An image is not a navigable link: the footer stays the only way to reach
    // the changelog.
    assert.match(out, new RegExp(`Full changelog: ${url}`));
  });

  it('keeps the footer when the URL is an angle-delimited image destination', () => {
    const url = 'https://example.com/changelog';
    const out = notes.condenseReleaseNotes(`- ![Diagram](<${url}>)`, {
      maxLength: 100000,
      fullChangelogUrl: url,
      compareLink: '',
    });
    // The angle destination belongs to the image: it is not an autolink.
    assert.match(out, new RegExp(`Full changelog: ${url}`));
  });

  it('omits the footer when an angle-delimited link points at the changelog', () => {
    const url = 'https://example.com/changelog';
    const out = notes.condenseReleaseNotes(`- See [full](<${url}>).`, {
      maxLength: 100000,
      fullChangelogUrl: url,
      compareLink: '',
    });
    assert.doesNotMatch(out, /Full changelog:/);
  });

  it('keeps the footer when the URL is a spaced angle image destination', () => {
    const url = 'https://example.com/changelog';
    const out = notes.condenseReleaseNotes(`- ![Diagram]( <${url}>)`, {
      maxLength: 100000,
      fullChangelogUrl: url,
      compareLink: '',
    });
    // Whitespace after `(` does not turn the image destination into an autolink.
    assert.match(out, new RegExp(`Full changelog: ${url}`));
  });

  it('omits the footer when a retained entry links the changelog', () => {
    const url = 'https://example.com/changelog';
    const out = notes.condenseReleaseNotes(`- See [full](${url}).`, {
      maxLength: 100000,
      fullChangelogUrl: url,
      compareLink: '',
    });
    assert.doesNotMatch(out, /Full changelog:/);
  });

  it('ends a double-quoted fence when the quote becomes shallower', () => {
    const markdown = '>> ~~~md\n>> sample\n> Read the [guide](docs/GUIDE.md)';
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    const out = notes.absolutiseLinks(markdown, linkOptions);
    // The `>` line has left the inner quote, so it is prose, not fence content.
    assert.match(out, /\[guide\]\(https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/GUIDE\.md\)/);
  });

  it('treats an opener after an even backslash run as a link', () => {
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    // Two backslashes are one literal backslash: the link is live.
    const live = notes.absolutiseLinks('- See \\\\[guide](docs/GUIDE.md).', linkOptions);
    assert.match(live, /blob\/v1\.2\.3\/docs\/GUIDE\.md/);
    // One backslash escapes the bracket: the link is literal text.
    const literal = notes.absolutiseLinks('- See \\[guide](docs/GUIDE.md).', linkOptions);
    assert.doesNotMatch(literal, /blob\/v1\.2\.3/);
  });

  it('keeps links inside a quoted fence literal', () => {
    const markdown = '> ~~~md\n> [guide](docs/GUIDE.md)\n> ~~~\n\n[after](docs/AFTER.md)';
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    const out = notes.absolutiseLinks(markdown, linkOptions);
    assert.match(out, /\[guide\]\(docs\/GUIDE\.md\)/);
    assert.match(out, /https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/AFTER\.md/);
  });

  it('ends a quoted fence at an unquoted blank line', () => {
    const markdown = ['> ~~~md', '> example', '', '> [Guide](docs/GUIDE.md)'].join('\n');
    const out = notes.absolutiseLinks(markdown, {
      repo: 'o/r',
      ref: 'v1.2.3',
      webBaseUrl: 'https://github.com',
    });
    // The unquoted blank line ends the block quote, and the fence with it:
    // the next quoted line is prose, not literal fence content.
    assert.match(out, /https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/GUIDE\.md/);
  });

  it('keeps a quoted blank line inside a quoted fence', () => {
    const markdown = ['> ~~~md', '>', '> [Guide](docs/GUIDE.md)', '> ~~~'].join('\n');
    const out = notes.absolutiseLinks(markdown, {
      repo: 'o/r',
      ref: 'v1.2.3',
      webBaseUrl: 'https://github.com',
    });
    // `>` is a quoted blank line: the fence stays open, the link stays literal.
    assert.match(out, /\[Guide\]\(docs\/GUIDE\.md\)/);
  });

  it('reuses the space of a definition whose entry was cut', () => {
    const big = 'x'.repeat(320);
    const body = [
      '- First entry with a huge definition [big][b]',
      '- Second entry that should survive [ok][o]',
      '',
      `[b]: https://example.com/${big}`,
      '[o]: https://example.com/o',
    ].join('\n');
    const out = notes.condenseReleaseNotes(body, { maxLength: 420 });
    // The huge definition cannot share the budget and its entry is cut: the
    // freed space goes back to the surviving entries instead of being lost.
    assert.match(out, /First entry with a huge definition/);
    assert.match(out, /Second entry that should survive/);
    // The short definition fits again once the huge one is gone: the surviving
    // entry keeps a working link instead of an unresolved label.
    assert.match(out, /\[o\]: https:\/\/example\.com\/o/);
    assert.match(out, /Notes truncated/);
  });

  it('keeps a quoted fence in a list item open across its quote lines', () => {
    const markdown = [
      '- outer',
      '  - inner',
      '    > ~~~md',
      '    > [guide](docs/GUIDE.md)',
      '    > ~~~',
      '',
      '[after](docs/AFTER.md)',
    ].join('\n');
    const out = notes.absolutiseLinks(markdown, {
      repo: 'o/r',
      ref: 'v1.2.3',
      webBaseUrl: 'https://github.com',
    });
    // The quote boundary is judged relative to the item's indent: the example
    // link inside the quoted fence stays literal.
    assert.match(out, /\[guide\]\(docs\/GUIDE\.md\)/);
    assert.match(out, /https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/AFTER\.md/);
  });

  it('still rewrites links in quoted prose', () => {
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    assert.match(
      notes.absolutiseLinks('> see [guide](docs/GUIDE.md)', linkOptions),
      /https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/GUIDE\.md/
    );
  });

  it('leaves links in indented code literal', () => {
    const markdown = '    [guide](docs/GUIDE.md)';
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    assert.equal(notes.absolutiseLinks(markdown, linkOptions), markdown);
  });

  it('leaves links in indented code inside a list item literal', () => {
    const markdown = '- item\n\n        [guide](docs/GUIDE.md)';
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    assert.equal(notes.absolutiseLinks(markdown, linkOptions), markdown);
  });

  it('rewrites links in a lazy paragraph continuation', () => {
    const markdown = 'Some text\n    [guide](docs/GUIDE.md)';
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    assert.match(
      notes.absolutiseLinks(markdown, linkOptions),
      /https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/GUIDE\.md/
    );
  });

  it('rewrites links in a paragraph indented under a list item', () => {
    const markdown = '- item\n    [guide](docs/GUIDE.md)';
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    assert.match(
      notes.absolutiseLinks(markdown, linkOptions),
      /https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/GUIDE\.md/
    );
  });

  it('measures a tab-indented list-item fence in columns', () => {
    const changelog = ['## [1.1.0] - 2026-12-04', '- Example:', '\t~~~md', '\tcode'].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    // The tab is 4 columns against a 2-column item: the fence opens and is
    // closed at the item's content indentation.
    assert.match(section, / {2}~~~$/);
  });

  it('reads a fence opened after a tab-indented list marker', () => {
    const markdown = '-\t~~~md\n    [guide](docs/GUIDE.md)\n    ~~~\n\n[after](docs/AFTER.md)';
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    const out = notes.absolutiseLinks(markdown, linkOptions);
    // The marker's tab puts the item content at column 4: the fence covers the
    // example, and the link after it is still rewritten.
    assert.match(out, /\[guide\]\(docs\/GUIDE\.md\)/);
    assert.match(out, /https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/AFTER\.md/);
  });

  it('reads a fence after a tab-indented nested marker', () => {
    const markdown =
      '- Parent\n\t- ~~~md\n\t  [guide](docs/GUIDE.md)\n\t  ~~~\n\n[after](docs/AFTER.md)';
    const linkOptions = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };
    const out = notes.absolutiseLinks(markdown, linkOptions);
    // The tab straddles the parent's content column: the marker's content is
    // located by character index, so the fence opens and the example stays literal.
    assert.match(out, /\[guide\]\(docs\/GUIDE\.md\)/);
    assert.match(out, /https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/AFTER\.md/);
  });

  it('ends the section at a level-two Setext heading', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Notes.',
      '',
      'Contributors',
      '---',
      '- Not release content.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /Notes/);
    assert.doesNotMatch(section, /Not release content/);
  });

  it('reads a leading hash as text, not as an ATX heading', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Notes.',
      '',
      '#4195 contributors',
      '---',
      '- Not release content.',
    ].join('\n');
    // `#4195` has no space after the hash: it is a paragraph, and `---` makes it
    // a Setext heading, so the section ends there.
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /Notes/);
    assert.doesNotMatch(section, /Not release content/);
  });

  it('accepts trailing whitespace after a Setext underline', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Notes.',
      '',
      'Contributors',
      '--- \t',
      '- Not release content.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.doesNotMatch(section, /Not release content/);
  });

  it('does not treat a standalone thematic break as a Setext heading', () => {
    const changelog = ['## [1.1.0] - 2026-12-04', '- Notes.', '', '---', '- More notes.'].join(
      '\n'
    );
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /More notes/);
  });

  it('does not end a section at a lazy continuation followed by a thematic break', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Notes.',
      'More detail',
      '---',
      '- Important fix.',
      '## [1.0.0] - 2026-08-24',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /Important fix/);
  });

  it('does not end at a multi-line lazy continuation followed by a break', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Notes.',
      'Lazy',
      'Some more',
      '---',
      '- Important fix.',
      '## [1.0.0] - 2026-08-24',
    ].join('\n');
    assert.match(notes.extractChangelogSection(changelog, '1.1.0'), /Important fix/);
  });

  it('still ends at a Setext heading after a blank line', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Notes.',
      '',
      'More detail',
      '---',
      '- Not in this release.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.doesNotMatch(section, /Not in this release/);
  });

  it('finds a version heading written as a Setext heading', () => {
    const changelog = ['[1.1.0] - 2026-12-04', '---', '- Notes.'].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /Notes/);
  });

  it('does not open a fence from a fence-like line inside a comment', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Real notes.',
      '<!--',
      '```',
      '-->',
      '- After the comment.',
      '## [1.0.0] - 2026-08-24',
      '- Old notes.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /Real notes/);
    // The commented fence does not swallow what follows the comment.
    assert.match(section, /After the comment/);
    assert.doesNotMatch(section, /Old notes/);
  });

  it('keeps comment markers literal inside a fence', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '```md',
      '<!-- example -->',
      '```',
      '## [1.0.0] - 2026-08-24',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    assert.match(section, /<!-- example -->/);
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

describe('extractChangelogSection block context', () => {
  const cases = [
    {
      name: 'keeps a heading nested in a list item as content',
      changelog: [
        '## [1.1.0] - 2026-12-04',
        '- Migration steps',
        '',
        '  ## Example',
        '  - Step one.',
        '',
        '## [1.0.0] - 2026-08-24',
        '- First release.',
      ],
      includes: [/## Example/, /Step one/],
      excludes: [/First release/],
    },
    {
      name: 'ends the section at an indented top-level heading',
      changelog: [
        '## [1.1.0] - 2026-12-04',
        'Some prose.',
        '',
        '  ## Contributors',
        '- Not release content.',
      ],
      includes: [/Some prose/],
      excludes: [/Not release content/],
    },
    {
      name: 'does not select a release heading nested in a list item',
      changelog: [
        '## [Unreleased]',
        '- Example:',
        '  ## [1.1.0]',
        '  - Not the release notes.',
        '',
        '## [1.1.0] - 2026-12-04',
        '- The real notes.',
      ],
      includes: [/The real notes/],
      excludes: [/Not the release notes/],
    },
    {
      name: 'ends a list item fence when the item ends, even unclosed',
      changelog: [
        '## [1.1.0] - 2026-12-04',
        '- Example:',
        '  ```md',
        '  ## [1.0.0]',
        '  code stays code',
        '## [1.0.0] - 2026-08-24',
        '- First release.',
      ],
      includes: [/code stays code/, /## \[1\.0\.0\]/],
      // The fenced heading is code, so the real heading still ends the section.
      excludes: [/First release/],
    },
    {
      name: 'keeps a closed list item fence as code',
      changelog: [
        '## [1.1.0] - 2026-12-04',
        '- Example:',
        '  ```md',
        '  ## [1.0.0]',
        '  ```',
        '## [1.0.0] - 2026-08-24',
        '- First release.',
      ],
      includes: [/## \[1\.0\.0\]/],
      excludes: [/First release/],
    },
    {
      name: 'does not treat a thematic break as a list item',
      changelog: [
        '## [1.1.0] - 2026-12-04',
        '- Item.',
        '* * *',
        '  ## Contributors',
        '- Not release content.',
      ],
      includes: [/Item\./],
      excludes: [/Not release content/],
    },
    {
      name: 'ends the list before an unindented fence',
      changelog: [
        '## [1.1.0] - 2026-12-04',
        '- Item.',
        '```md',
        'example',
        '```',
        '  ## Contributors',
        '- Not release content.',
      ],
      includes: [/example/],
      excludes: [/Not release content/],
    },
    {
      name: 'tracks nested list items',
      changelog: [
        '## [1.1.0] - 2026-12-04',
        '- Parent',
        '  - Child',
        '',
        '    ## Example',
        '    - Step.',
        '',
        '## [1.0.0] - 2026-08-24',
        '- First release.',
      ],
      includes: [/## Example/, /Step\./],
      excludes: [/First release/],
    },
    {
      name: 'counts tab indentation inside a list fence',
      changelog: [
        '## [1.1.0] - 2026-12-04',
        '- Example:',
        '  ~~~md',
        '\t[guide](docs/GUIDE.md)',
        '  ~~~',
        '- Fixed login',
        '## [1.0.0] - 2026-08-24',
        '- First release.',
      ],
      includes: [/\[guide\]\(docs\/GUIDE\.md\)/, /- Fixed login/],
      excludes: [/First release/],
    },
  ];

  for (const testCase of cases) {
    it(testCase.name, () => {
      const section = notes.extractChangelogSection(
        testCase.changelog.join('\n'),
        testCase.version || '1.1.0'
      );
      assert.ok(section, 'section found');
      for (const pattern of testCase.includes || []) assert.match(section, pattern);
      for (const pattern of testCase.excludes || []) assert.doesNotMatch(section, pattern);
    });
  }
});

describe('buildCompareLink', () => {
  it('links the previous tag to the new tag', () => {
    assert.equal(
      notes.buildCompareLink({ repo: 'o/r', previousTag: 'v1.0.0', tag: 'v1.1.0' }),
      'https://github.com/o/r/compare/refs/tags/v1.0.0...refs/tags/v1.1.0'
    );
  });

  it('compares the tag with the default branch when there is no previous tag', () => {
    assert.equal(
      notes.buildCompareLink({ repo: 'o/r', tag: 'v1.1.0' }),
      'https://github.com/o/r/compare/refs/tags/v1.1.0'
    );
  });

  it('returns nothing without a repository', () => {
    assert.equal(notes.buildCompareLink({ tag: 'v1.1.0' }), '');
  });
});

describe('absolutiseLinks', () => {
  const options = { repo: 'o/r', ref: 'v1.2.3', webBaseUrl: 'https://github.com' };

  it('rewrites relative file links and keeps anchors', () => {
    assert.equal(
      notes.absolutiseLinks('[guide](docs/UPGRADE.md#install)', options),
      '[guide](https://github.com/o/r/blob/v1.2.3/docs/UPGRADE.md#install)'
    );
  });

  it('resolves ./ and .. and root-relative paths from the repository', () => {
    assert.match(
      notes.absolutiseLinks('[a](./docs/A.md)', options),
      /\]\(https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/A\.md\)/
    );
    assert.match(
      notes.absolutiseLinks('[a](docs/../CONTRIBUTING.md)', options),
      /\]\(https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/CONTRIBUTING\.md\)/
    );
    assert.match(
      notes.absolutiseLinks('[a](/docs/A.md)', options),
      /\]\(https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/A\.md\)/
    );
    // A path that escapes the repository cannot be pinned to the tag.
    assert.equal(notes.absolutiseLinks('[a](../OTHER.md)', options), '[a](../OTHER.md)');
  });

  it('leaves anchors, absolute links and other schemes unchanged', () => {
    for (const destination of [
      '#top',
      'https://example.com/x',
      'http://example.com/x',
      'mailto:team@example.com',
    ]) {
      assert.equal(notes.absolutiseLinks(`[x](${destination})`, options), `[x](${destination})`);
    }
  });

  it('rewrites reference definitions and images', () => {
    assert.match(
      notes.absolutiseLinks('[g]: docs/GUIDE.md', options),
      /\[g\]: https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/GUIDE\.md/
    );
    assert.match(
      notes.absolutiseLinks('![d](docs/diagram.png)', options),
      /!\[d\]\(https:\/\/github\.com\/o\/r\/raw\/v1\.2\.3\/docs\/diagram\.png\)/
    );
  });

  it('treats an escaped image marker as an ordinary link', () => {
    // `\!` is a literal `!`: the bracket after it is a plain link.
    assert.match(
      notes.absolutiseLinks('\\![d](docs/diagram.png)', options),
      /\\!\[d\]\(https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/diagram\.png\)/
    );
    // Two backslashes are one literal backslash: the image stays an image.
    assert.match(
      notes.absolutiseLinks('\\\\![d](docs/diagram.png)', options),
      /\\\\!\[d\]\(https:\/\/github\.com\/o\/r\/raw\/v1\.2\.3\/docs\/diagram\.png\)/
    );
  });

  it('handles angle-delimited reference definitions', () => {
    assert.match(
      notes.absolutiseLinks('[g]: <docs/GUIDE.md>', options),
      /\[g\]: <https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/GUIDE\.md>/
    );
    assert.equal(
      notes.absolutiseLinks('[g]: <https://example.com/x>', options),
      '[g]: <https://example.com/x>'
    );
    // CommonMark allows spaces inside angle-delimited destinations.
    assert.match(
      notes.absolutiseLinks('[g]: <docs/my guide.md>', options),
      /\[g\]: <https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/my%20guide\.md>/
    );
  });

  it('leaves fenced examples unchanged', () => {
    const markdown = '```md\n[g](docs/GUIDE.md)\n```\n[g](docs/GUIDE.md)';
    const out = notes.absolutiseLinks(markdown, options);
    assert.match(out, /```md\n\[g\]\(docs\/GUIDE\.md\)\n```/);
    assert.match(out, /\(https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/GUIDE\.md\)$/);
  });

  it('keeps a link inside a code span that crosses a line break literal', () => {
    // A code span can cross a line break in the same paragraph: the link-shaped
    // text inside it is literal and must not be rewritten.
    const markdown = 'A span `starts here\n[Guide](docs/GUIDE.md) and ends` after.';
    const out = notes.absolutiseLinks(markdown, { repo: 'o/r', ref: 'v1.0.0' });
    assert.equal(out, markdown);
  });

  it('rewrites a link after a code span that closes on the same line', () => {
    const markdown = 'A span `starts here\nends` and [Guide](docs/GUIDE.md) after.';
    const out = notes.absolutiseLinks(markdown, { repo: 'o/r', ref: 'v1.0.0' });
    assert.match(out, /\[Guide\]\(https:\/\/github\.com\/o\/r\/blob\/v1\.0\.0\/docs\/GUIDE\.md\)/);
  });

  it('does not carry a code span across a paragraph-interrupting block', () => {
    // A heading, a list item and a quote start a new block: the unmatched
    // backtick cannot reach the closing run on their line.
    for (const block of ['# Heading', '- item', '> quote']) {
      const markdown = `A \`lonely tick\n${block} [Guide](docs/GUIDE.md) \`closes`;
      const out = notes.absolutiseLinks(markdown, { repo: 'o/r', ref: 'v1.0.0' });
      assert.match(
        out,
        /\[Guide\]\(https:\/\/github\.com\/o\/r\/blob\/v1\.0\.0\/docs\/GUIDE\.md\)/,
        `${block}: ${out}`
      );
    }
  });

  it('does not carry a code span out of a heading', () => {
    // A heading is its own leaf block: its unmatched backtick cannot pair with
    // one in the paragraph below, or that paragraph's live link stays relative.
    for (const markdown of [
      '### Details `open\n[Guide](docs/GUIDE.md) closes`',
      'Details `open\n===\n[Guide](docs/GUIDE.md) closes`',
    ]) {
      const out = notes.absolutiseLinks(markdown, { repo: 'o/r', ref: 'v1.0.0' });
      assert.match(
        out,
        /\[Guide\]\(https:\/\/github\.com\/o\/r\/blob\/v1\.0\.0\/docs\/GUIDE\.md\)/,
        out
      );
    }
  });

  it('rewrites a link with a title and preserves the title', () => {
    assert.equal(
      notes.absolutiseLinks('[guide](docs/GUIDE.md "Upgrade guide")', options),
      '[guide](https://github.com/o/r/blob/v1.2.3/docs/GUIDE.md "Upgrade guide")'
    );
  });

  it('leaves links inside inline code unchanged', () => {
    assert.equal(
      notes.absolutiseLinks('Use `[g](docs/GUIDE.md)` here and [g](docs/GUIDE.md).', options),
      'Use `[g](docs/GUIDE.md)` here and [g](https://github.com/o/r/blob/v1.2.3/docs/GUIDE.md).'
    );
  });

  it('preserves existing percent-encoded path components', () => {
    assert.match(
      notes.absolutiseLinks('[g](docs/My%20Guide.md)', options),
      /\/blob\/v1\.2\.3\/docs\/My%20Guide\.md/
    );
    assert.match(
      notes.absolutiseLinks('[g](docs/MyGuide.md)', options),
      /\/blob\/v1\.2\.3\/docs\/MyGuide\.md/
    );
  });

  it('serves a definition used by an image as raw', () => {
    assert.match(
      notes.absolutiseLinks('![diagram][image]\n\n[image]: docs/diagram.png', options),
      /\[image\]: https:\/\/github\.com\/o\/r\/raw\/v1\.2\.3\/docs\/diagram\.png/
    );
    // A link-only definition keeps the file view.
    assert.match(
      notes.absolutiseLinks('[guide][g]\n\n[g]: docs/GUIDE.md', options),
      /\[g\]: https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/GUIDE\.md/
    );
  });

  it('treats image text in indented code as literal', () => {
    // Indented code is as literal as a fence: its image-like text is not a reference.
    assert.match(
      notes.absolutiseLinks('    ![diagram][image]\n\n[image]: docs/diagram.png', options),
      /\[image\]: https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/diagram\.png/
    );
  });

  it('recognises a nested list item four spaces in', () => {
    // After a blank line the code classification applies: columns past the item's
    // content indent are still item content, not indented code.
    assert.match(
      notes.absolutiseLinks(
        '- a\n    - b\n\n        ![diagram][image]\n\n[image]: docs/diagram.png',
        options
      ),
      /\[image\]: https:\/\/github\.com\/o\/r\/raw\/v1\.2\.3\/docs\/diagram\.png/
    );
  });

  it('rewrites a definition whose destination wraps to the next line', () => {
    assert.match(
      notes.absolutiseLinks('[guide][g]\n\n[g]:\n  docs/GUIDE.md', options),
      /\[g\]:\n {2}https:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/GUIDE\.md/
    );
  });

  it('rewrites an unindented wrapped definition destination', () => {
    assert.match(
      notes.absolutiseLinks('[guide][g]\n\n[g]:\ndocs/GUIDE.md', options),
      /\[g\]:\nhttps:\/\/github\.com\/o\/r\/blob\/v1\.2\.3\/docs\/GUIDE\.md/
    );
  });

  it('does not take a thematic break for a wrapped destination', () => {
    // `[g]:` followed by --- is a Setext heading, not a definition.
    const out = notes.absolutiseLinks('[g]\n\n[g]:\n---', options);
    assert.doesNotMatch(out, /blob\/v1\.2\.3/);
    assert.match(out, /---/);
  });

  it('does not take a reference definition for a Setext title', () => {
    const base = [
      '# Changelog',
      '',
      '## [1.1.0] - 2026-12-04',
      '',
      '- Thing.',
      '',
      '[g]: docs/GUIDE.md',
      '---',
      '',
      '- After the break.',
      '',
    ].join('\n');
    // A definition line followed by --- is not a heading: the section continues.
    const section = notes.extractChangelogSection(base, '1.1.0');
    assert.match(section, /After the break/);
    // A real level-2 Setext heading still ends it.
    const heading = base.replace('[g]: docs/GUIDE.md', 'Contributors');
    assert.doesNotMatch(notes.extractChangelogSection(heading, '1.1.0'), /After the break/);
  });

  it('matches a duplicate definition by its normalised label', () => {
    const text = [
      '# Changelog',
      '',
      '[upgrade guide]: https://example.com/global',
      '',
      '## [1.1.0] - 2026-12-04',
      '',
      '- Read the [guide][upgrade guide].',
      '',
      '[upgrade   guide]: https://example.com/section',
      '',
    ].join('\n');
    const section = notes.extractChangelogSection(text, '1.1.0');
    // The first definition wins in Markdown, so the local one is replaced.
    assert.match(section, /upgrade guide\]:\s*https:\/\/example\.com\/global/);
    assert.doesNotMatch(section, /example\.com\/section/);
  });

  it('replaces only the duplicate definition, not the block after it', () => {
    const text = [
      '# Changelog',
      '',
      '[g]: https://example.com/global',
      '',
      '## [1.1.0] - 2026-12-04',
      '',
      '- See [g].',
      '',
      '[g]: https://example.com/local',
      '  ### Fixed',
      '',
      '- A fix.',
      '',
    ].join('\n');
    const section = notes.extractChangelogSection(text, '1.1.0');
    assert.match(section, /\[g\]: https:\/\/example\.com\/global/);
    // The heading and its item survive the replacement.
    assert.match(section, /### Fixed/);
    assert.match(section, /- A fix\./);
  });

  it('does not replace a prose line that parses as a definition', () => {
    const text = [
      '# Changelog',
      '',
      '[g]: https://example.com/global',
      '',
      '## [1.1.0] - 2026-12-04',
      '',
      '- See [g].',
      '',
      'Example:',
      '[g]: docs/LITERAL.md',
      '',
      '[g]: https://example.com/local',
      '',
    ].join('\n');
    const section = notes.extractChangelogSection(text, '1.1.0');
    // `[g]: docs/LITERAL.md` continues the `Example:` paragraph: it is text,
    // so the real duplicate is the definition that gets replaced.
    assert.match(section, /\[g\]: https:\/\/example\.com\/global/);
    assert.match(section, /\[g\]: docs\/LITERAL\.md/);
    assert.doesNotMatch(section, /example\.com\/local/);
  });

  it('keeps a wrapped definition whose destination line carries a title', () => {
    const text = [
      '# Changelog',
      '',
      '[g]: https://example.com/global',
      '',
      '## [1.1.0] - 2026-12-04',
      '',
      '- See [g].',
      '',
      '[g]:',
      'https://example.com/local "Local title"',
      '',
    ].join('\n');
    const section = notes.extractChangelogSection(text, '1.1.0');
    // The wrapped line is a destination plus title: the local definition is
    // recognised and replaced by the global one.
    assert.match(section, /\[g\]: https:\/\/example\.com\/global/);
    assert.doesNotMatch(section, /example\.com\/local/);
  });

  it('does not treat prose starting with a quote as a definition title', () => {
    const text = [
      '# Changelog',
      '',
      '[g]: https://example.com/global',
      '',
      '## [1.1.0] - 2026-12-04',
      '',
      '- See [g].',
      '',
      '[g]: https://example.com/local',
      '  "Use the old path" only for v1.',
      '',
    ].join('\n');
    const section = notes.extractChangelogSection(text, '1.1.0');
    assert.match(section, /\[g\]: https:\/\/example\.com\/global/);
    // The prose line is not a complete title: it survives the replacement.
    assert.match(section, /only for v1\./);
  });

  it('replaces a duplicate definition with a wrapped destination and title', () => {
    const text = [
      '# Changelog',
      '',
      '[g]: https://example.com/global',
      '',
      '## [1.1.0] - 2026-12-04',
      '',
      '- See [g].',
      '',
      '[g]:',
      '  https://example.com/local',
      '  "Local title"',
      '',
      'After.',
      '',
    ].join('\n');
    const section = notes.extractChangelogSection(text, '1.1.0');
    // The whole local definition is replaced, not just its label line.
    assert.match(section, /\[g\]: https:\/\/example\.com\/global/);
    assert.doesNotMatch(section, /example\.com\/local/);
    assert.doesNotMatch(section, /Local title/);
    assert.match(section, /After\./);
  });

  it('replaces a duplicate definition literally', () => {
    // A colon inside the label and a $ in the destination are data, not patterns.
    const text = [
      '# Changelog',
      '',
      '[a:b]: https://example.com/global?price=$1',
      '',
      '## [1.1.0] - 2026-12-04',
      '',
      '- Thing ([docs][a:b]).',
      '',
      '[a:b]: https://example.com/section',
      '',
    ].join('\n');
    const section = notes.extractChangelogSection(text, '1.1.0');
    assert.match(section, /\[a:b\]:\s*https:\/\/example\.com\/global\?price=\$1/);
    assert.doesNotMatch(section, /example\.com\/section/);
  });

  it('replaces a duplicate definition whole, including its title', () => {
    for (const local of [
      '[guide]: https://example.com/section "Local title"',
      '[guide]: https://example.com/section\n  "Local title"',
    ]) {
      const text = [
        '# Changelog',
        '',
        '[guide]: https://example.com/global "Global title"',
        '',
        '## [1.1.0] - 2026-12-04',
        '',
        '- Read the [Guide][guide].',
        '',
        local,
        '',
      ].join('\n');
      const section = notes.extractChangelogSection(text, '1.1.0');
      assert.match(section, /\[guide\]: https:\/\/example\.com\/global "Global title"/, local);
      // No local title is left appended, and no definition line is orphaned.
      assert.doesNotMatch(section, /Local title/, local);
      assert.equal(section.match(/\[guide\]:/g).length, 1, local);
    }
  });

  it('does not copy a definition the section already carries', () => {
    const text = [
      '# Changelog',
      '',
      '## [1.1.0] - 2026-12-04',
      '',
      '- Thing ([docs][d]).',
      '',
      '[d]: https://example.com/section',
      '',
      '## [1.0.0] - 2026-08-24',
      '',
      '[d]: https://example.com/global',
    ].join('\n');
    const section = notes.extractChangelogSection(text, '1.1.0');
    assert.equal(section.match(/\[d\]:/g).length, 1);
    // The full changelog's FIRST definition is what Markdown resolves there, so a
    // later duplicate in the section is replaced by it.
    const reversed = [
      '# Changelog',
      '',
      '[d]: https://example.com/global',
      '',
      '## [1.1.0] - 2026-12-04',
      '',
      '- Thing ([docs][d]).',
      '',
      '[d]: https://example.com/section',
      '',
    ].join('\n');
    const second = notes.extractChangelogSection(reversed, '1.1.0');
    assert.match(second, /\[d\]: https:\/\/example\.com\/global/);
    assert.doesNotMatch(second, /example\.com\/section/);
  });

  it('recognises a list marker followed by a tab', () => {
    // `-\t` starts a list item (content at column 4), so the fence opens inside
    // it and its example is literal.
    const markdown = `-\t~~~md\n    [guide](docs/GUIDE.md)\n    ~~~`;
    assert.equal(notes.absolutiseLinks(markdown, options), markdown);
  });

  it('decodes Markdown escapes in a destination before encoding', () => {
    assert.equal(
      notes.absolutiseLinks('[Guide](docs/Guide\\(v2\\).md)', options),
      '[Guide](https://github.com/o/r/blob/v1.2.3/docs/Guide%28v2%29.md)'
    );
    // An existing percent escape is unchanged.
    assert.equal(
      notes.absolutiseLinks('[a](docs/a%20b.md)', options),
      '[a](https://github.com/o/r/blob/v1.2.3/docs/a%20b.md)'
    );
    // Balanced parentheses are part of the destination.
    assert.equal(
      notes.absolutiseLinks('[Guide](docs/Guide(v2).md)', options),
      '[Guide](https://github.com/o/r/blob/v1.2.3/docs/Guide%28v2%29.md)'
    );
    // An escaped opening bracket is literal text, not a link.
    assert.equal(
      notes.absolutiseLinks('\\[guide](docs/GUIDE.md)', options),
      '\\[guide](docs/GUIDE.md)'
    );
  });

  it('keeps angle-delimited absolute links and pins relative ones', () => {
    assert.equal(
      notes.absolutiseLinks('[guide](<https://example.com/guide>)', options),
      '[guide](<https://example.com/guide>)'
    );
    assert.equal(
      notes.absolutiseLinks('[guide](<docs/GUIDE.md>)', options),
      '[guide](<https://github.com/o/r/blob/v1.2.3/docs/GUIDE.md>)'
    );
    // A space inside the angle delimiters is part of the destination.
    assert.equal(
      notes.absolutiseLinks('[guide](<docs/my guide.md>)', options),
      '[guide](<https://github.com/o/r/blob/v1.2.3/docs/my%20guide.md>)'
    );
    assert.equal(
      notes.absolutiseLinks('[guide](<https://example.com/my guide>)', options),
      '[guide](<https://example.com/my guide>)'
    );
  });

  it('does nothing without a repository or ref', () => {
    assert.equal(notes.absolutiseLinks('[a](docs/A.md)', { repo: '' }), '[a](docs/A.md)');
    assert.equal(notes.absolutiseLinks('[a](docs/A.md)', { repo: 'o/r' }), '[a](docs/A.md)');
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
      /\*\*Full Changelog\*\*: https:\/\/github\.com\/o\/r\/compare\/refs\/tags\/v1\.0\.0\.\.\.refs\/tags\/v1\.1\.0/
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

  it('pins relative links to the release tag in full and condensed notes', () => {
    const small = '## [2.0.0]\n\n- Follow the [guide](docs/GUIDE.md#setup).\n';
    const full = notes.compileReleaseNotes({ changelog: small, version: '2.0.0', repo: 'o/r' });
    assert.equal(full.condensed, false);
    assert.match(
      full.body,
      /\(https:\/\/github\.com\/o\/r\/blob\/v2\.0\.0\/docs\/GUIDE\.md#setup\)/
    );

    const items = Array.from(
      { length: 900 },
      (_, index) => `- Item ${index}\n  ${'detail '.repeat(20)}`
    );
    const huge =
      '## [2.0.0]\n\n### Added\n\n- Follow the [guide](docs/GUIDE.md#setup).\n' +
      `${items.join('\n')}\n`;
    const condensed = notes.compileReleaseNotes({ changelog: huge, version: '2.0.0', repo: 'o/r' });
    assert.equal(condensed.condensed, true);
    assert.match(
      condensed.body,
      /\(https:\/\/github\.com\/o\/r\/blob\/v2\.0\.0\/docs\/GUIDE\.md#setup\)/
    );
  });

  it('does not append a definition used only by an inline link', () => {
    const changelog = [
      '[guide]: https://example.com/elsewhere',
      '',
      '## [1.1.0] - 2026-12-04',
      '',
      '- See [guide](docs/GUIDE.md).',
      '',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old.',
    ].join('\n');
    const out = notes.compileReleaseNotes({ changelog, version: '1.1.0', repo: 'o/r' });
    // The inline link does not resolve through the definition: it is not appended.
    assert.doesNotMatch(out.body, /\[guide\]:/);
  });

  it('closes an unclosed raw HTML block before the compare link', () => {
    const out = notes.compileReleaseNotes({
      changelog: '## [1.1.0] - 2026-12-04\n\n- Entry.\n\n<pre>\nliteral',
      version: '1.1.0',
      repo: 'o/r',
    });
    // A <pre> block runs past blank lines: it must be closed or the compare
    // line is rendered as its literal content.
    assert.match(
      out.body,
      /<\/pre>\n\n\*\*Full Changelog\*\*: https:\/\/github\.com\/o\/r\/compare\/refs\/tags\/v1\.1\.0/
    );
  });

  it('does not close a quoted fence at a deeper quote marker', () => {
    const text = ['> ~~~markdown', '> > ~~~', '> > [Guide](docs/GUIDE.md)', '> ~~~'].join('\n');
    const out = notes.absolutiseLinks(text, { repo: 'o/r', ref: 'v1.1.0' });
    // The inner `> ~~~` is literal text inside the fence: the link stays an
    // example instead of being rewritten.
    assert.match(out, /\[Guide\]\(docs\/GUIDE\.md\)/);
    assert.doesNotMatch(out, /blob\/v1\.1\.0/);
  });

  it('does not take a non-breaking space after ## for a heading', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '##\u00a0Example',
      '- Entry after.',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old entry.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    // CommonMark needs a space or tab after the ATX marker: NBSP is content.
    assert.match(section, /##\u00a0Example/);
    assert.match(section, /Entry after/);
    assert.doesNotMatch(section, /Old entry/);
  });

  it('keeps a heading inside an HTML declaration as content', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '<!DOCTYPE example',
      '## Example',
      '>',
      '- Entry after.',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old entry.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    // The declaration ends at `>`, so the heading-looking line is content.
    assert.match(section, /## Example/);
    assert.match(section, /Entry after/);
    assert.doesNotMatch(section, /Old entry/);
  });

  it('keeps a heading inside a processing instruction as content', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '<?example',
      '## Example',
      '?>',
      '- Entry after.',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old entry.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    // The instruction ends at `?>`, so the heading-looking line is content.
    assert.match(section, /## Example/);
    assert.match(section, /Entry after/);
    assert.doesNotMatch(section, /Old entry/);
  });

  it('closes an unclosed CDATA section before the compare link', () => {
    const out = notes.compileReleaseNotes({
      changelog: '## [1.1.0] - 2026-12-04\n\n- Entry.\n\n<![CDATA[\nliteral',
      version: '1.1.0',
      repo: 'o/r',
    });
    // CDATA ends at `]]>`, not at a closing tag: the compare line must not
    // stay inside the block.
    assert.match(
      out.body,
      /\]\]>\n\n\*\*Full Changelog\*\*: https:\/\/github\.com\/o\/r\/compare\/refs\/tags\/v1\.1\.0/
    );
  });

  it('limits ordered list markers to nine digits', () => {
    const out = notes.condenseReleaseNotes(
      ['## v2.0.0', '', '1234567890. Deployment notes', '', '2. Restart the service'].join('\n'),
      { maxLength: 100000 }
    );
    // Ten digits are prose, not a list item; a real list item stays.
    assert.doesNotMatch(out, /Deployment notes/);
    assert.match(out, /2\. Restart the service/);
  });

  it('keeps nested headings out of the top level when condensing', () => {
    const items = Array.from({ length: 900 }, (_, i) => `- Item ${i}\n  ${'detail '.repeat(20)}`);
    const body =
      `## [2.0.0]\n\n### Added\n\n- Migration\n  ### Optional steps\n  ${'detail '.repeat(40)}\n` +
      items.join('\n');
    const out = notes.condenseReleaseNotes(body, { maxLength: 2000 });
    // The nested heading is the item's detail, not a new top-level section.
    assert.doesNotMatch(out, /### Optional steps/);
    assert.match(out, /- Migration/);
    assert.match(out, /### Added/);
  });

  it('drops definitions that do not fit instead of failing the release', () => {
    const definitions = Array.from(
      { length: 10 },
      (_, i) => `[d${i}]: https://example.com/${'x'.repeat(40)}/${i}`
    );
    const entries = Array.from({ length: 10 }, (_, i) => `- Item ${i} [d${i}]`);
    const body = [...entries, '', ...definitions].join('\n');
    // The definitions alone exceed the limit: the release keeps what fits.
    const out = notes.condenseReleaseNotes(body, {
      maxLength: 300,
      fullChangelogUrl: '',
      compareLink: '',
    });
    assert.ok(out.length <= 300, `length ${out.length}`);
    assert.match(out, /Notes truncated/);
    // What fits is kept: dropping every entry would also satisfy the two
    // assertions above.
    assert.match(out, /- Item 0 \[d0\]/);
  });

  it('does not end the section at a heading inside a blank-line HTML block', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '',
      '- First entry.',
      '',
      '<details>',
      '## Example',
      '</details>',
      '',
      '- After the example.',
      '',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    // The <details> block ends at the blank line: its heading is literal.
    assert.match(section, /First entry/);
    assert.match(section, /After the example/);
    assert.doesNotMatch(section, /Old\./);
  });

  it('does not reserve a label for an invalid definition', () => {
    const text = [
      '# Changelog',
      '',
      '[g]: not a destination',
      '',
      '## [1.1.0] - 2026-12-04',
      '',
      '- See [guide][g].',
      '',
      '## [1.0.0] - 2026-08-24',
      '',
      '[g]: https://example.com/valid',
    ].join('\n');
    const section = notes.extractChangelogSection(text, '1.1.0');
    // The first line is not a definition (a destination is one token), so the
    // valid one is published and the reference renders as a link.
    assert.match(section, /\[g\]: https:\/\/example\.com\/valid/);
    assert.doesNotMatch(section, /not a destination/);
  });

  it('does not end the section at a heading inside a raw HTML block', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '',
      '- First entry.',
      '',
      '<pre>',
      '## Example',
      '</pre>',
      '',
      '- After the example.',
      '',
      '## [1.0.0] - 2026-08-24',
      '',
      '- Old.',
    ].join('\n');
    const section = notes.extractChangelogSection(changelog, '1.1.0');
    // The example's heading is literal HTML, not a section boundary.
    assert.match(section, /First entry/);
    assert.match(section, /After the example/);
    // A real heading after the block still ends the section.
    assert.doesNotMatch(section, /Old\./);
  });

  it('keeps the changelog footer when the cut removes the entry that linked it', () => {
    const fullChangelogUrl = 'https://example.com/changelog';
    const items = Array.from({ length: 8 }, (_, i) => `- Entry ${i} ${'x'.repeat(40)}`);
    // The only entry linking the changelog is late enough to be cut.
    items[6] = `- Late entry [full](${fullChangelogUrl}) ${'x'.repeat(40)}`;
    const out = notes.condenseReleaseNotes(items.join('\n'), {
      maxLength: 260,
      fullChangelogUrl,
      compareLink: '',
    });
    assert.doesNotMatch(out, /Late entry/);
    // The footer was deduplicated against text that did not survive.
    assert.match(out, new RegExp(`Full changelog: ${fullChangelogUrl}`));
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
    // The compare line survives condensation even when the footer is appended.
    assert.match(
      out.body,
      /\*\*Full Changelog\*\*: https:\/\/github\.com\/o\/r\/compare\/refs\/tags\/v1\.0\.0\.\.\.refs\/tags\/v2\.0\.0/
    );
    assert.match(
      out.body,
      /Full changelog: https:\/\/github\.com\/o\/r\/blob\/v2\.0\.0\/CHANGELOG\.md/
    );
    assert.doesNotMatch(out.body, /detail detail detail detail detail detail/);
  });

  it('keeps a definition title with its destination when condensing', () => {
    const body = '- Fixed a thing ([docs][d]).\n\n[d]: https://example.com/x\n  "Docs title"';
    const out = notes.condenseReleaseNotes(body, { maxLength: 100000 });
    assert.match(out, /\[d\]: https:\/\/example\.com\/x "Docs title"/);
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

  it('does not append a closing fence after a list item fence ended', () => {
    const changelog = [
      '## [1.1.0] - 2026-12-04',
      '- Example:',
      '  ~~~md',
      '  code',
      '- Fixed login',
      '',
      '## [1.0.0] - 2026-08-24',
      '- First release.',
    ].join('\n');
    const out = notes.compileReleaseNotes({ changelog, version: '1.1.0', repo: 'o/r' });
    assert.match(out.body, /- Fixed login/);
    // No bare closing fence was appended before the compare link.
    assert.doesNotMatch(out.body, /^~~~$/m);
  });

  it('keeps list items after a list-item fence when condensing', () => {
    const items = Array.from(
      { length: 900 },
      (_, index) => `- Item ${index}\n  ${'detail '.repeat(20)}`
    );
    const body = ['## v2.0.0', '- Example:', '  ~~~md', '  code', '- Fixed login', ...items].join(
      '\n'
    );
    const out = notes.condenseReleaseNotes(body, { maxLength: 100000 });
    assert.match(out, /- Fixed login/);
    assert.match(out, /- Item 0/);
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

  it('keeps ordered list siblings when condensing', () => {
    const out = notes.condenseReleaseNotes(
      ['## v2.0.0', '', '1. First step', '2. Second step', '3. Third step'].join('\n'),
      { maxLength: notes.GITHUB_RELEASE_BODY_LIMIT, fullChangelogUrl: '', compareLink: '' }
    );
    // A sibling marker is a new item, not a continuation of the first one.
    assert.match(out, /1\. First step/);
    assert.match(out, /2\. Second step/);
    assert.match(out, /3\. Third step/);
  });

  it('keeps a nested ordered sibling when condensing', () => {
    const out = notes.condenseReleaseNotes(
      ['## v2.0.0', '', '1. a', '   1. x', '   2. y'].join('\n'),
      { maxLength: notes.GITHUB_RELEASE_BODY_LIMIT, fullChangelogUrl: '', compareLink: '' }
    );
    assert.match(out, /1\. x/);
    assert.match(out, /2\. y/);
  });

  it('keeps an ordered list that follows a block quote after a blank line', () => {
    const out = notes.condenseReleaseNotes(
      ['## v2.0.0', '', '> quote', '', '3) three'].join('\n'),
      {
        maxLength: notes.GITHUB_RELEASE_BODY_LIMIT,
        fullChangelogUrl: '',
        compareLink: '',
      }
    );
    // The blank line ends the quote's paragraph: `3)` starts a list.
    assert.match(out, /3\) three/);
  });

  it('does not turn a lazy block-quote continuation into an item', () => {
    const out = notes.condenseReleaseNotes(['## v2.0.0', '', '> quote', '3) three'].join('\n'), {
      maxLength: notes.GITHUB_RELEASE_BODY_LIMIT,
      fullChangelogUrl: '',
      compareLink: '',
    });
    // Without a blank line `3) three` continues the quoted paragraph, and an
    // ordered marker other than 1. cannot interrupt a paragraph.
    assert.doesNotMatch(out, /3\) three/);
  });

  it('does not keep a paragraph continuation as an item when condensing', () => {
    const out = notes.condenseReleaseNotes(
      [
        '## v2.0.0',
        '',
        'Compatibility notes',
        '2. Example protocol revision',
        '',
        '- Real item',
      ].join('\n'),
      { maxLength: notes.GITHUB_RELEASE_BODY_LIMIT, fullChangelogUrl: '', compareLink: '' }
    );
    // `2.` cannot interrupt a paragraph: it continues it, so it is not an item.
    assert.doesNotMatch(out, /Example protocol revision/);
    assert.match(out, /- Real item/);
  });

  it('keeps an ordered list that starts with 2 after a blank line', () => {
    const out = notes.condenseReleaseNotes(
      ['## v2.0.0', '', '2. Second step', '- Real item'].join('\n'),
      { maxLength: notes.GITHUB_RELEASE_BODY_LIMIT, fullChangelogUrl: '', compareLink: '' }
    );
    assert.match(out, /2\. Second step/);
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
    // The link crosses the 160-character preferred cut but fits the body budget.
    const item = `- ${'a'.repeat(150)} [guide](https://example.com/guide) ${'b'.repeat(50)}`;
    const out = notes.condenseReleaseNotes(`## v2.0.0\n\n${item}`, {
      maxLength: 100000,
      fullChangelogUrl: '',
      compareLink: '',
    });
    assert.match(out, /\[guide\]\(https:\/\/example\.com\/guide\)/);
  });

  it('keeps an angle-delimited destination with a parenthesis whole', () => {
    // A literal ( is allowed inside <...>: the balanced-parenthesis rule must
    // not miss the link and slice through its destination.
    const item = `- ${'a'.repeat(150)} [guide](<https://example.com/guide(v2>) ${'b'.repeat(50)}`;
    const out = notes.condenseReleaseNotes(`## v2.0.0\n\n${item}`, {
      maxLength: 100000,
      fullChangelogUrl: '',
      compareLink: '',
    });
    assert.match(out, /\[guide\]\(<https:\/\/example\.com\/guide\(v2>\)/);
  });

  it('keeps a titled angle-delimited destination with a parenthesis whole', () => {
    // A title after the angle-delimited destination: the angle branch must
    // accept it before the balanced-parenthesis branch gives up on the `(`.
    const link = `[guide](<https://example.com/guide(v2> "Upgrade")`;
    const item = `- ${'a'.repeat(150)} ${link} ${'b'.repeat(50)}`;
    const out = notes.condenseReleaseNotes(`## v2.0.0\n\n${item}`, {
      maxLength: 100000,
      fullChangelogUrl: '',
      compareLink: '',
    });
    assert.ok(out.includes(link), out);
  });

  it('keeps an escaped image marker in the shortened label', () => {
    // `\!` is a literal bang before an ordinary link: the fallback must keep it.
    const item = `- ${'a'.repeat(150)} \\![Alt](https://example.com/${'x'.repeat(300)}) trailing`;
    const out = notes.condenseReleaseNotes(`## v2.0.0\n\n${item}`, {
      maxLength: 400,
      fullChangelogUrl: '',
      compareLink: '',
    });
    assert.match(out, /\\!Alt…/);
  });

  it('drops the image marker when a standalone image falls back to alt text', () => {
    const image = `![Diagram](https://example.com/${'i'.repeat(300)})`;
    const item = `- ${'a'.repeat(150)} ${image} trailing`;
    const out = notes.condenseReleaseNotes(`## v2.0.0\n\n${item}`, {
      maxLength: 400,
      fullChangelogUrl: '',
      compareLink: '',
    });
    // The fallback keeps the readable alt text, not a dangling `!`.
    assert.match(out, / Diagram…/);
    assert.doesNotMatch(out, /!Diagram/);
    assert.ok(out.length <= 400, `${out.length} <= 400`);
  });

  it('keeps the readable label when a link cannot fit the remaining budget', () => {
    const longLink = `[Upgrade guide](https://example.com/${'x'.repeat(80)})`;
    const item = `- ${'a'.repeat(140)} ${longLink} trailing`;
    // A tight body budget: the whole link cannot fit, so only its label stays.
    const out = notes.condenseReleaseNotes(`## v2.0.0\n\n${item}`, { maxLength: 200 });
    assert.match(out, /Upgrade guide…/);
    assert.doesNotMatch(out, /https:\/\/example\.com\/x/);
    assert.ok(out.length <= 200, `${out.length} <= 200`);
  });

  it('keeps the readable label when the body-wide cut falls inside a link', () => {
    const marker = '\n\n[Notes truncated: see the full changelog for every entry.]';
    const item = `- ${'a'.repeat(60)} [guide](https://example.com/guide)`;
    const maxLength = 240;
    const out = notes.condenseReleaseNotes(['## v2.0.0', '', item, item, item, item].join('\n'), {
      maxLength,
      fullChangelogUrl: '',
      compareLink: '',
    });
    assert.ok(out.length <= maxLength, `${out.length} <= ${maxLength}`);
    // The cut lands inside the second link: the label survives as text, never
    // a partial destination and never an empty `]()`.
    assert.equal(out, `## v2.0.0\n${item}\n- ${'a'.repeat(60)} guide${marker}`);
  });

  it('keeps a linked image whole when it fits the body budget', () => {
    const image = '[![Diagram](https://example.com/diagram.png)](https://example.com/guide)';
    const item = `- ${'a'.repeat(150)} ${image} trailing`;
    const out = notes.condenseReleaseNotes(`## v2.0.0\n\n${item}`, {
      maxLength: 100000,
      fullChangelogUrl: '',
      compareLink: '',
    });
    // The 160-character cut falls inside the image: both destinations survive.
    assert.ok(out.includes(image), out);
  });

  it('reads a linked image as its alt text when it cannot fit', () => {
    const image = `[![Diagram](https://example.com/${'i'.repeat(200)})](https://example.com/${'g'.repeat(200)})`;
    const out = notes.condenseReleaseNotes(`## v2.0.0\n\n- ${image} trailing`, {
      maxLength: 400,
      fullChangelogUrl: '',
      compareLink: '',
    });
    assert.match(out, /Diagram…/);
    assert.doesNotMatch(out, /example\.com/);
    assert.ok(out.length <= 400, `${out.length} <= 400`);
  });

  it('keeps a parenthesised image destination out of the shortened label', () => {
    const image = `[![alt](https://example.com/img(1).png)](https://example.com/${'g'.repeat(400)})`;
    const out = notes.condenseReleaseNotes(`## v2.0.0\n\n- ${image} trailing`, {
      maxLength: 400,
      fullChangelogUrl: '',
      compareLink: '',
    });
    assert.match(out, /alt…/);
    assert.doesNotMatch(out, /\.png|example\.com/);
  });

  it('keeps every link whole when the body budget forces a cut', () => {
    const items = Array.from(
      { length: 40 },
      (_, index) =>
        `- Item ${index} [guide ${index}](https://example.com/a/very/long/path/${index})`
    );
    const out = notes.condenseReleaseNotes(items.join('\n'), { maxLength: 900 });
    assert.ok(out.length <= 900, `${out.length} <= 900`);
    assert.match(out, /Notes truncated/);
    // A cut never lands inside a link: every opener has its closing parenthesis.
    for (const line of out.split('\n')) {
      const open = line.indexOf('](');
      if (open !== -1) {
        assert.ok(line.indexOf(')', open) > open, line);
      }
    }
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
      `- See https://github.com/o/r/compare/refs/tags/v1.0.0...refs/tags/v2.0.0 for context\n` +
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
      /- See https:\/\/github\.com\/o\/r\/compare\/refs\/tags\/v1\.0\.0\.\.\.refs\/tags\/v2\.0\.0 for context/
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
