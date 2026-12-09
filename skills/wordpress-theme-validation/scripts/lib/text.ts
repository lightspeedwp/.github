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
      while (i < text.length) {
        skipSpace();
        if (text[i] === '}') {
          return undefined;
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
          return seek(depth + 1);
        }
        skipValue();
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

/**
 * Replaces every PHP block with `0` plus the newlines it held, so block markup inside a
 * pattern parses and lines still match. `0` is valid both inside a JSON string (a translated
 * label) and as a bare JSON value (`[<?php echo (int) $id; ?>]`). Inside a JSON string the
 * newlines are escaped, because a raw newline would make the string invalid.
 */
export function stripPhp(text: string): string {
  const php = /<\?(?:php|=)[\s\S]*?(?:\?>|$)/g;
  let out = '';
  let last = 0;
  let inString = false;
  let escaped = false;
  for (const match of text.matchAll(php)) {
    const at = match.index ?? 0;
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
    const newlines = match[0].split('\n').length - 1;
    out += text.slice(last, at) + '0' + (inString ? '\\n' : '\n').repeat(newlines);
    last = at + match[0].length;
  }
  return out + text.slice(last);
}

/** The file without its opening PHP docblock, so header prose is not tested as code. */
export function withoutHeader(text: string): string {
  return text.replace(
    /^(<\?php\s*)\/\*\*[\s\S]*?\*\//,
    (match, open: string) => open + '\n'.repeat(match.split('\n').length - open.split('\n').length)
  );
}

/** Converts a `*` wildcard pattern to an anchored regular expression. */
export function wildcard(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}
