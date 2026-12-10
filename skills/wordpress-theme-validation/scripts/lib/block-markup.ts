/**
 * Reads serialised block markup: delimiter tokens (for balance and attribute checks, with
 * line numbers) and the block tree from WordPress's own parser (for content checks).
 */
import { parse } from '@wordpress/block-serialization-default-parser';
import { lineAt, lineCounter, stripPhp } from './text';
import type { ThemeFile } from './types';

export interface BlockToken {
  name: string;
  kind: 'open' | 'close' | 'void';
  /** Raw attribute JSON, if any. */
  attrs?: string;
  /** True when the comment has no space between the block name and what follows. */
  missingSeparator?: boolean;
  line: number;
}

export interface MarkupProblem {
  line: number;
  message: string;
}

export interface FlatBlock {
  name: string;
  attrs: Record<string, unknown>;
  /** The block's own HTML, without its inner blocks. */
  html: string;
  /** That HTML in document order, each piece with its offset in the source. */
  segments: { html: string; offset: number }[];
}

// Never cross another opener: a malformed comment must not swallow the next block.
const DELIMITER =
  /<!--\s+(\/)?wp:([a-z][a-z0-9_-]*(?:\/[a-z][a-z0-9_-]*)?)((?:(?!<!--)[\s\S])*?)-->/g;

/** Block names without a namespace belong to core. */
export function fullName(name: string): string {
  return name.includes('/') ? name : `core/${name}`;
}

export class BlockMarkup {
  /** The markup with PHP replaced, so patterns read like templates. */
  readonly source: string;

  constructor(readonly file: ThemeFile) {
    this.source = file.path.endsWith('.php') ? stripPhp(file.text) : file.text;
  }

  tokens(): BlockToken[] {
    const lineOf = lineCounter(this.source);
    const out: BlockToken[] = [];
    for (const match of this.source.matchAll(DELIMITER)) {
      const raw = match[3] ?? '';
      // WordPress requires "/-->": a space after the slash makes it plain HTML.
      const isVoid = raw.endsWith('/');
      const attrs = (isVoid ? raw.slice(0, -1) : raw).trim();
      // Anything but attribute JSON after the name is prose, not a block comment.
      if (attrs !== '' && !attrs.startsWith('{')) {
        continue;
      }
      out.push({
        name: fullName(match[2]),
        kind: match[1] ? 'close' : isVoid ? 'void' : 'open',
        // Keep malformed attribute text: problems() reports it instead of staying silent.
        attrs: attrs === '' ? undefined : attrs,
        // The pinned WordPress parser needs whitespace after the block name.
        missingSeparator: raw === '' || !/^\s/.test(raw),
        line: lineOf(match.index ?? 0),
      });
    }
    return out;
  }

  /** Unbalanced delimiters and attribute JSON that does not parse. */
  problems(): MarkupProblem[] {
    const problems: MarkupProblem[] = [];
    const stack: BlockToken[] = [];
    for (const token of this.tokens()) {
      if (token.missingSeparator) {
        problems.push({
          line: token.line,
          message: `wp:${token.name} has no space after the block name, so WordPress reads it as plain HTML`,
        });
      }
      if (token.attrs !== undefined) {
        try {
          JSON.parse(token.attrs);
        } catch {
          problems.push({
            line: token.line,
            message: `wp:${token.name} has attributes that are not valid JSON`,
          });
        }
      }
      if (token.kind === 'open') {
        stack.push(token);
      } else if (token.kind === 'close') {
        const open = stack.pop();
        if (!open) {
          problems.push({
            line: token.line,
            message: `closing wp:${token.name} has no opening comment`,
          });
        } else if (open.name !== token.name) {
          problems.push({
            line: token.line,
            message: `closing wp:${token.name} does not match wp:${open.name} opened on line ${open.line}`,
          });
        }
      }
    }
    for (const open of stack) {
      problems.push({ line: open.line, message: `wp:${open.name} is never closed` });
    }
    return problems;
  }

  /** Every block in document order, flattened; freeform HTML is kept as its own entry. */
  blocks(): FlatBlock[] {
    const tree = parse(this.source);
    const out: FlatBlock[] = [];
    const delimiters = [...this.source.matchAll(DELIMITER)].map((match) => ({
      at: match.index ?? 0,
      end: (match.index ?? 0) + match[0].length,
      name: fullName(match[2]),
      isClose: Boolean(match[1]),
    }));
    let next = 0;
    let cursor = 0;
    // Step past the opening delimiter, so a body fragment is not matched inside its
    // attributes (which sit before the body in the source).
    const openBlock = (name: string): void => {
      while (
        next < delimiters.length &&
        (delimiters[next].at < cursor || delimiters[next].isClose || delimiters[next].name !== name)
      ) {
        next++;
      }
      if (next < delimiters.length) {
        cursor = delimiters[next].end;
        next++;
      }
    };
    const seek = (part: string): number => {
      const at = this.source.indexOf(part, cursor);
      if (at !== -1) {
        cursor = at + part.length;
      }
      return at;
    };
    const visit = (blocks: ReturnType<typeof parse>): void => {
      for (const block of blocks) {
        const name = block.blockName ? fullName(block.blockName) : undefined;
        if (name) {
          openBlock(name);
        }
        const entry: FlatBlock | undefined = name
          ? {
              name,
              attrs: (block.attrs ?? {}) as Record<string, unknown>,
              html: '',
              segments: [],
            }
          : undefined;
        if (entry) {
          out.push(entry);
        }
        const segments: { html: string; offset: number }[] = [];
        for (const part of block.innerContent) {
          if (typeof part === 'string') {
            if (part === '') {
              continue;
            }
            const offset = seek(part);
            if (offset !== -1) {
              segments.push({ html: part, offset });
            }
          } else {
            const child = block.innerBlocks.shift();
            if (child) {
              visit([child]);
            }
          }
        }
        const html = segments.map((segment) => segment.html).join('');
        if (entry) {
          entry.segments = segments;
          entry.html = html;
        } else if (html.trim() !== '') {
          // Freeform HTML between blocks still holds images and headings worth checking.
          out.push({ name: 'freeform', attrs: {}, html, segments });
        }
      }
    };
    visit(tree);
    return out;
  }

  /** Line of the first match of `needle` at or after `from`, or undefined. */
  lineOf(needle: string | RegExp, from = 0): number | undefined {
    const index =
      typeof needle === 'string'
        ? this.source.indexOf(needle, from)
        : this.source.slice(from).search(needle);
    if (index === -1) {
      return undefined;
    }
    return lineAt(this.source, typeof needle === 'string' ? index : index + from);
  }
}
