/**
 * Accessibility basics that can be read from files: h1 count, heading order, image alt text.
 */
import type { BlockMarkup, FlatBlock } from '../block-markup';
import { lineAt } from '../text';
import type { Finding, Theme } from '../types';
import { BaseCheck } from './base-check';

/** True when the tag carries an alt attribute, in any case and with spaces around "=". */
function hasAlt(tag: string): boolean {
  // Consume whole values so "alt=" inside a quoted title is not mistaken for an attribute.
  const attrs = /(?:^|\s)([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+)/g;
  for (const [, name] of tag.matchAll(attrs)) {
    if (name.toLowerCase() === 'alt') {
      return true;
    }
  }
  return false;
}

/** Heading level of a block, or undefined when it is not a heading. */
function headingLevel(block: FlatBlock): number | undefined {
  const level = typeof block.attrs.level === 'number' ? block.attrs.level : undefined;
  switch (block.name) {
    case 'core/heading':
    case 'core/post-title':
      return level ?? 2;
    case 'core/query-title':
      return level ?? 1;
    default:
      return undefined;
  }
}

/** Opening heading tags in HTML, ignoring comments and quoted attribute values. */
function headingTags(html: string): { index: number; level: number }[] {
  const out: { index: number; level: number }[] = [];
  let i = 0;
  while (i < html.length) {
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4);
      i = end === -1 ? html.length : end + 3;
      continue;
    }
    if (html[i] !== '<') {
      i++;
      continue;
    }
    // Read the whole tag, honouring quoted values (a "<h1>" inside title= is text).
    let quote = '';
    let j = i + 1;
    for (; j < html.length; j++) {
      const ch = html[j];
      if (quote) {
        if (ch === quote) quote = '';
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
    }
    const match = /^<h([1-6])\b/i.exec(html.slice(i, j + 1));
    if (match) {
      out.push({ index: i, level: Number(match[1]) });
    }
    // Script, style, textarea and title contents are text, not nested HTML.
    const textOnly = /^<(script|style|textarea|title)(?=[\s/>])/i.exec(html.slice(i, j + 1));
    if (textOnly) {
      // Search the original string case-insensitively, so offsets never shift.
      const close = new RegExp(`</${textOnly[1]}`, 'i').exec(html.slice(j + 1));
      i = close ? j + 1 + close.index : html.length;
      continue;
    }
    i = j + 1;
  }
  return out;
}

/**
 * Heading levels in document order: recognised heading blocks plus literal
 * `<hN>` HTML, merged by source offset so a parent's HTML interleaves correctly.
 */
function headingLevels(markup: BlockMarkup): number[] {
  const found: { offset: number; level: number }[] = [];
  let last = 0;
  for (const block of markup.blocks()) {
    const declared = headingLevel(block);
    const tags = block.segments.flatMap((segment) =>
      headingTags(segment.html).map((tag) => ({
        offset: segment.offset + tag.index,
        level: tag.level,
      }))
    );
    if (declared !== undefined) {
      // One entry per heading block: its declared level, at its first tag or body.
      const offset = tags[0]?.offset ?? last;
      last = Math.max(last, offset);
      found.push({ offset, level: declared });
    } else {
      for (const tag of tags) {
        last = Math.max(last, tag.offset);
        found.push(tag);
      }
    }
  }
  return found.sort((a, b) => a.offset - b.offset).map((entry) => entry.level);
}

/** Templates and page starters (patterns for post content): each is a whole page. */
function pages(theme: Theme, markup: BlockMarkup[]): BlockMarkup[] {
  return markup.filter(
    (m) =>
      m.file.path.startsWith('templates/') ||
      theme.patterns.some(
        (p) => p.path === m.file.path && /core\/post-content/.test(p.headers['Block Types'] ?? '')
      )
  );
}

export class SingleH1Check extends BaseCheck {
  readonly id = 'a11y/single-h1';
  readonly severity = 'warning' as const;
  readonly description = 'A template or page starter has at most one h1.';

  run(theme: Theme): Finding[] {
    return pages(theme, this.markup(theme)).flatMap((m) => {
      const count = headingLevels(m).filter((level) => level === 1).length;
      return count > 1
        ? [
            this.finding(
              m.file.path,
              `${count} h1 headings.`,
              'Keep one h1 (the page title); make the rest h2.'
            ),
          ]
        : [];
    });
  }
}

export class HeadingOrderCheck extends BaseCheck {
  readonly id = 'a11y/heading-order';
  readonly severity = 'warning' as const;
  readonly description = 'Heading levels do not skip (h2 → h4) within a file.';

  run(theme: Theme): Finding[] {
    return this.markup(theme).flatMap((m) => {
      const levels = headingLevels(m);
      const out: Finding[] = [];
      for (let i = 1; i < levels.length; i++) {
        if (levels[i] > levels[i - 1] + 1) {
          out.push(
            this.finding(
              m.file.path,
              `h${levels[i - 1]} is followed by h${levels[i]}.`,
              `Use h${levels[i - 1] + 1}, and style it with a font-size preset if it must look smaller.`
            )
          );
        }
      }
      return out;
    });
  }
}

export class ImageAltCheck extends BaseCheck {
  readonly id = 'a11y/image-alt';
  readonly severity = 'error' as const;
  readonly description = 'Every <img> has an alt attribute (empty for decorative images).';

  run(theme: Theme): Finding[] {
    return this.markup(theme).flatMap((m) =>
      m
        .blocks()
        .flatMap((b) =>
          b.segments.flatMap((segment) =>
            [...segment.html.matchAll(/<img\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi)]
              .filter((match) => !hasAlt(match[0]))
              .map((match) => ({
                b,
                line: lineAt(m.source, segment.offset + (match.index ?? 0)),
              }))
          )
        )
        .map(({ b, line }) =>
          this.finding(
            m.file.path,
            `${b.name} has an image with no alt attribute.`,
            'Add alt text, or alt="" if the image is decorative.',
            { line }
          )
        )
    );
  }
}
