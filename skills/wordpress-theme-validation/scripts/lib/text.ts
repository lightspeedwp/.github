/**
 * Small text helpers shared by the checks: line numbers, JSON walking, PHP stripping.
 */

/** 1-based line of a character offset. */
export function lineAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
    }
  }
  return line;
}

/**
 * A line lookup for many offsets in the same text: the newline positions are
 * indexed once, so each lookup is a binary search instead of a rescan.
 */
export function lineCounter(text: string): (index: number) => number {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      starts.push(i + 1);
    }
  }
  return (index) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (starts[mid] <= index) {
        low = mid;
      } else {
        high = mid - 1;
      }
    }
    return low + 1;
  };
}

/**
 * Best-effort line of a JSON path: walks the document structurally so array
 * indices select the right item. Returns undefined when the path is not found.
 */
export function lineOfPath(text: string, path: readonly string[]): number | undefined {
  const offset = offsetOfPath(text, path);
  return offset === undefined ? undefined : lineAt(text, offset);
}

/** Character offset of the value at `path`, or undefined when it cannot be resolved. */
function offsetOfPath(text: string, path: readonly string[]): number | undefined {
  let i = 0;

  const skipSpace = (): void => {
    while (i < text.length && /\s/.test(text[i])) {
      i++;
    }
  };

  const skipString = (): void => {
    i++; // the opening quote
    while (i < text.length) {
      const ch = text[i++];
      if (ch === '\\') {
        i++;
      } else if (ch === '"') {
        return;
      }
    }
  };

  const skipValue = (): void => {
    skipSpace();
    const ch = text[i];
    if (ch === '"') {
      skipString();
      return;
    }
    if (ch === '{' || ch === '[') {
      const close = ch === '{' ? '}' : ']';
      i++;
      while (i < text.length) {
        skipSpace();
        if (text[i] === close) {
          i++;
          return;
        }
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (ch === '{') {
          skipString();
          skipSpace();
          if (text[i] === ':') {
            i++;
          }
        }
        skipValue();
      }
      return;
    }
    while (i < text.length && !/[\s,\]}]/.test(text[i])) {
      i++;
    }
  };

  const seek = (depth: number): number | undefined => {
    skipSpace();
    if (depth === path.length) {
      return i;
    }
    const key = path[depth];
    if (text[i] === '{') {
      i++;
      // JSON.parse keeps the last duplicate key, so the last match is the real one.
      let lastMatch = -1;
      while (i < text.length) {
        skipSpace();
        if (text[i] === '}') {
          break;
        }
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] !== '"') {
          return undefined;
        }
        const start = i;
        skipString();
        let name: string;
        try {
          name = JSON.parse(text.slice(start, i)) as string;
        } catch {
          return undefined;
        }
        skipSpace();
        if (text[i] !== ':') {
          return undefined;
        }
        i++;
        if (name === key) {
          lastMatch = i;
        }
        skipValue();
      }
      if (lastMatch !== -1) {
        i = lastMatch;
        return seek(depth + 1);
      }
      return undefined;
    }
    if (text[i] === '[') {
      i++;
      let index = 0;
      while (i < text.length) {
        skipSpace();
        if (text[i] === ']') {
          return undefined;
        }
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (String(index) === key) {
          return seek(depth + 1);
        }
        skipValue();
        index++;
      }
      return undefined;
    }
    return undefined;
  };

  return seek(0);
}

export type JsonVisitor = (key: string, value: unknown, path: string[]) => void;

/** Calls `visit` for every property of every object in the tree (arrays use index keys). */
export function walkJson(value: unknown, visit: JsonVisitor, path: string[] = []): void {
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      visit(key, child, [...path, key]);
      walkJson(child, visit, [...path, key]);
    }
  }
}

export interface CssField {
  /** Path from the file root, for example ["styles", "blocks", "core/button", "css"]. */
  path: string[];
  css: string;
}

/** Every `css` string in a styles tree. */
export function cssFields(styles: unknown, prefix: string[] = ['styles']): CssField[] {
  const out: CssField[] = [];
  walkJson(styles, (key, value, path) => {
    if (key === 'css' && typeof value === 'string') {
      out.push({ path: [...prefix, ...path], css: value });
    }
  });
  return out;
}

/** The `styles` object of a parsed theme.json or partial, or undefined. */
export function stylesOf(json: unknown): unknown {
  return json && typeof json === 'object' ? (json as Record<string, unknown>).styles : undefined;
}

/** End of the PHP region starting at `start` ("<?"), skipping strings and comments. */
function phpEnd(text: string, start: number): number {
  let quote = '';
  for (let i = start + 2; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') {
        i++;
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      // A closing tag ends PHP even inside a one-line comment.
      while (i < text.length && text[i] !== '\n') {
        if (text[i] === '?' && text[i + 1] === '>') {
          return i + 2;
        }
        i++;
      }
      continue;
    }
    if (ch === '#' && text[i + 1] !== '[') {
      // "#[" is an attribute, not a comment.
      while (i < text.length && text[i] !== '\n') {
        if (text[i] === '?' && text[i + 1] === '>') {
          return i + 2;
        }
        i++;
      }
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      // A closing tag inside a block comment does not end PHP.
      const close = text.indexOf('*/', i + 2);
      i = close === -1 ? text.length : close + 1;
      continue;
    }
    if (ch === '<' && text[i + 1] === '<' && text[i + 2] === '<') {
      // Heredoc / nowdoc: "?>" inside it is string content, not a closing tag.
      const opener = text
        .slice(i + 3)
        .match(/^[ \t]*(?:'([A-Za-z_]\w*)'|"([A-Za-z_]\w*)"|([A-Za-z_]\w*))/);
      if (opener) {
        const id = opener[1] ?? opener[2] ?? opener[3];
        const close = new RegExp(`(?:^|\\n)[ \\t]*${id}\\b`, 'g');
        close.lastIndex = i + 3 + opener[0].length;
        const found = close.exec(text);
        if (!found) {
          return text.length;
        }
        i = found.index + found[0].length - 1;
        continue;
      }
    }
    if (ch === '?' && text[i + 1] === '>') {
      return i + 2;
    }
  }
  return text.length;
}

/** Ranges of PHP code: from "<?php"/"<?=" to its closing tag (or the end). */
export function phpRegions(text: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let last = 0;
  for (const match of text.matchAll(/<\?(?:php|=)/gi)) {
    const at = match.index ?? 0;
    if (at < last) {
      continue;
    }
    const end = phpEnd(text, at);
    out.push({ start: at, end });
    last = end;
  }
  return out;
}

/**
 * Replaces every PHP block with `0` plus the newlines it held, so block markup inside a
 * pattern parses and lines still match. `0` is valid both inside a JSON string (a translated
 * label) and as a bare JSON value (`[<?php echo (int) $id; ?>]`). Inside a JSON string the
 * newlines are escaped, because a raw newline would make the string invalid.
 */
export function stripPhp(text: string): string {
  const open = /<\?(?:php|=)/gi;
  let out = '';
  let last = 0;
  let inString = false;
  let escaped = false;
  for (const match of text.matchAll(open)) {
    const at = match.index ?? 0;
    if (at < last) {
      continue;
    }
    for (let i = last; i < at; i++) {
      const ch = text[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
      } else if (ch === '"') {
        inString = true;
      }
    }
    const end = phpEnd(text, at);
    const newlines = text.slice(at, end).split('\n').length - 1;
    out += text.slice(last, at) + '0' + (inString ? '\\n' : '\n').repeat(newlines);
    last = end;
  }
  return out + text.slice(last);
}

/** WordPress reads file headers from a file's first 8 KB (get_file_data()). */
const HEADER_BYTES = 8192;

/** The header fields WordPress reads from pattern files. */
export const PATTERN_HEADERS = [
  'Title',
  'Slug',
  'Description',
  'Author',
  'Version',
  'Requires at least',
  'Requires PHP',
  'Text Domain',
  'Inserter',
  'Categories',
  'Keywords',
  'Block Types',
  'Post Types',
  'Template Types',
  'Viewport Width',
] as const;

/** One WordPress header line (" * Title: Hero"), when it names a known field. */
function headerLine(
  line: string,
  keys: readonly string[]
): { key: string; value: string } | undefined {
  // A CRLF file leaves "\r" at the end, which "$" cannot match past.
  const match = line.replace(/\r$/, '').match(/^(?:[ \t]*<\?php)?[ \t/*#@]*(.+?):(.*)$/);
  if (!match) {
    return undefined;
  }
  const key = keys.find((k) => k.toLowerCase() === match[1].trim().toLowerCase());
  if (!key) {
    return undefined;
  }
  return { key, value: match[2].replace(/\s*(?:\*\/|\?>).*/, '').trim() };
}

/** Header fields WordPress would read from a file, by its own get_file_data() rules. */
export function fileHeaders(
  text: string,
  keys: readonly string[] = PATTERN_HEADERS
): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const line of text.slice(0, HEADER_BYTES).split('\n')) {
    const header = headerLine(line, keys);
    if (header) {
      headers[header.key] = header.value;
    }
  }
  return headers;
}

/** The file without the header-bearing comments, so header prose is not tested as code. */
export function withoutHeader(text: string): string {
  const head = text
    .slice(0, HEADER_BYTES)
    .replace(/\/\*[\s\S]*?\*\//g, (comment) =>
      comment.split('\n').some((line) => headerLine(line, PATTERN_HEADERS))
        ? comment.replace(/[^\r\n]/g, '')
        : comment
    );
  return head + text.slice(HEADER_BYTES);
}

/** Converts a `*` wildcard pattern to an anchored regular expression. */
export function wildcard(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}
