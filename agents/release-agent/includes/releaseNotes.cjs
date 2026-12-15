/**
 * Release Notes
 * Compiles GitHub release notes from a Keep a Changelog section and condenses
 * them to fit GitHub's 125,000-character release body limit.
 */

/** GitHub rejects a release body longer than this with HTTP 422. */
const GITHUB_RELEASE_BODY_LIMIT = 125000;

/** Longest list-item title kept when condensing. */
const CONDENSED_ITEM_LENGTH = 160;

/**
 * Plain version form: trimmed, without a leading `v` or `V`.
 * @param {string} version
 * @returns {string}
 */
function plainVersion(version) {
  return String(version || '')
    .trim()
    .replace(/^v/i, '');
}

/**
 * Advance fenced-block state for one line.
 * A fence closes only on a matching character, at least as long, with no trailing content.
 * @param {{char: string, length: number}|null} fence - Open fence, if any
 * @param {string} line
 * @returns {{char: string, length: number}|null} The open fence after this line
 */
function nextFence(fence, line) {
  // Up to three leading spaces; four-space-indented code is not a fence.
  const match = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
  // A backtick fence's info string cannot contain backticks (CommonMark).
  const opener = match && !(match[1][0] === '`' && match[2].includes('`')) ? match : null;
  if (fence) {
    if (
      match &&
      match[1][0] === fence.char &&
      match[1].length >= fence.length &&
      // Only spaces and tabs may follow a closing fence (CommonMark).
      /^[ \t]*$/.test(match[2])
    ) {
      return null;
    }
    return fence;
  }
  return opener ? { char: opener[1][0], length: opener[1].length } : null;
}

/**
 * Close a Markdown code fence left open at the end of text.
 * @param {string} text
 * @returns {string} The text, with a matching closing fence when one is needed
 */
function closeOpenFence(text) {
  if (!text) return text;
  // Block context decides whether a fence is really still open at the end:
  // one opened in a list item ends with that item.
  const { openFence, openHtmlBlock } = scanBlocks(text);
  // An unclosed raw HTML block would swallow the compare line and definitions
  // appended after it: close it too. A blank-line block ends at the blank line
  // the append adds.
  let closed = text;
  if (openHtmlBlock) {
    // A CDATA section ends at `]]>`, not at a closing tag.
    closed =
      openHtmlBlock === ''
        ? `${closed}\n`
        : openHtmlBlock === 'CDATA'
          ? `${closed}\n]]>`
          : openHtmlBlock === '?'
            ? `${closed}\n?>`
            : openHtmlBlock === '!'
              ? `${closed}\n>`
              : `${closed}\n</${openHtmlBlock}>`;
  }
  if (!openFence) return closed;
  // Close at the fence's own container: a list-item fence closes inside the
  // item instead of opening a new top-level fence. A quoted fence closes
  // inside its quote, or the appended marker would open a new one.
  const indent = ' '.repeat(openFence.container || 0);
  const quote = openFence.quotePrefix || (openFence.quoted ? '> ' : '');
  return `${closed}\n${indent}${quote}${openFence.char.repeat(openFence.length)}`;
}

/**
 * Whether the character at index is escaped by an odd run of backslashes.
 * @param {string} text
 * @param {number} index
 * @returns {boolean}
 */
function isEscaped(text, index) {
  let count = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i--) {
    count++;
  }
  return count % 2 === 1;
}

/**
 * Index of the next backtick that can open a code span, or -1.
 * An escaped backtick is literal punctuation, not an opener; a closing run is
 * searched separately, because backslashes are literal inside a span.
 * @param {string} text
 * @param {number} from
 * @returns {number}
 */
function nextSpanOpener(text, from) {
  let tick = text.indexOf('`', from);
  while (tick !== -1 && isEscaped(text, tick)) tick = text.indexOf('`', tick + 1);
  return tick;
}

/**
 * Index of the next backtick run of exactly `length`, or -1.
 * CommonMark closes a code span only with a run of the opening length; the
 * prefix of a longer run does not close it.
 * @param {string} text
 * @param {number} from - Index to search from
 * @param {number} length - Opening run length
 * @returns {number}
 */
function findClosingRun(text, from, length) {
  let index = from;
  while (index < text.length) {
    const tick = text.indexOf('`', index);
    if (tick === -1) return -1;
    let run = 0;
    while (text[tick + run] === '`') run++;
    if (run === length) return tick;
    index = tick + run;
  }
  return -1;
}

/**
 * Advance HTML-comment state across one line. Inline code spans are literal,
 * and an escaped opener is prose.
 * The state carries whether the open comment began as an HTML block (at a line
 * start): only such a comment ends WITH its closing line (CommonMark), so the
 * two passes that use this cannot disagree about the rest of that line.
 * @param {string} line
 * @param {{open: boolean, block: boolean}} [state] - Comment state before this line
 * @returns {{open: boolean, block: boolean}} The comment state after it
 */
function nextCommentState(line, state = { open: false, block: false }) {
  let { open, block } = state;
  let cursor = 0;
  // A comment carried in from a previous line closes at the first delimiter.
  if (open) {
    const end = line.indexOf('-->');
    if (end === -1) return { open: true, block };
    open = false;
    // A block comment ends with its closing line: the rest is not Markdown.
    if (block) return { open: false, block: false };
    block = false;
    cursor = end + 3;
  }
  // Cache the next opener; only re-search once the cursor passes it, or a line
  // with many code spans would rescan the suffix for each one.
  let nextComment = line.indexOf('<!--', cursor);
  while (cursor < line.length) {
    if (open) {
      const end = line.indexOf('-->', cursor);
      if (end === -1) return { open: true, block };
      open = false;
      block = false;
      cursor = end + 3;
      if (nextComment !== -1 && nextComment < cursor) {
        nextComment = line.indexOf('<!--', cursor);
      }
      continue;
    }
    if (nextComment === -1) return { open: false, block: false };
    const tick = nextSpanOpener(line, cursor);
    if (tick !== -1 && tick < nextComment) {
      let runLength = 0;
      while (line[tick + runLength] === '`') runLength++;
      const close = findClosingRun(line, tick + runLength, runLength);
      // An unmatched run is literal text: scanning continues after it, or a
      // later valid span containing the opener would be missed.
      cursor = close !== -1 ? close + runLength : tick + runLength;
      // A span can enclose the opener (its closing run lies beyond it): drop a
      // cached position the cursor has passed, as stripHtmlComments() does.
      if (nextComment !== -1 && nextComment < cursor) {
        nextComment = line.indexOf('<!--', cursor);
      }
      continue;
    }
    if (isEscaped(line, nextComment)) {
      cursor = nextComment + 4;
      nextComment = line.indexOf('<!--', cursor);
      continue;
    }
    open = true;
    // Only an opener at the line start (up to three spaces) is a block.
    block = /^ {0,3}$/.test(line.slice(0, nextComment));
    cursor = nextComment + 4;
    nextComment = line.indexOf('<!--', cursor);
  }
  return { open, block };
}

/**
 * Remove HTML comments while leaving fenced code untouched.
 * Comment text in a fence is literal content, not a comment.
 * @param {string} text
 * @returns {string} Text with comments removed (their newlines kept)
 */
function stripHtmlComments(text) {
  const out = [];
  // The same block context as extraction: a list-item fence ends with its item.
  // The comment state comes from scanBlocks, so fence and comment state cannot
  // disagree.
  // Whether the comment currently open was opened at a line start.
  let openCommentIsBlock = false;
  for (const { line, fenced, code, comment, html } of scanBlocks(text).lines) {
    let inComment = comment;
    // Whether the open comment began as an HTML block (at a line start): only
    // such a comment ends WITH its closing line (CommonMark). An inline comment
    // leaves the rest of the closing line as Markdown.
    let blockComment = inComment && openCommentIsBlock;
    // Indented code and fenced blocks are literal: a comment marker in them is
    // not a comment. The scanner already knows whether this line is code - use
    // its answer rather than a second, absolute-indentation heuristic. An open
    // comment still wins over both.
    if (!inComment && (fenced || code || html)) {
      out.push(line);
      continue;
    }
    let visible = '';
    let cursor = 0;
    // Cache both openers; only re-search once the cursor passes them.
    let nextComment = line.indexOf('<!--');
    let nextTick = nextSpanOpener(line, 0);
    while (cursor < line.length) {
      if (inComment) {
        const end = line.indexOf('-->', cursor);
        if (end === -1) {
          break;
        }
        inComment = false;
        openCommentIsBlock = false;
        cursor = end + 3;
        // A block comment ends WITH the line carrying `-->`: that whole line is
        // part of the block (CommonMark), so its trailing text is not Markdown.
        if (blockComment) break;
        if (nextComment !== -1 && nextComment < cursor) {
          nextComment = line.indexOf('<!--', cursor);
        }
        if (nextTick !== -1 && nextTick < cursor) {
          nextTick = nextSpanOpener(line, cursor);
        }
      } else if (fenced) {
        // Inside a fence everything is literal, including comment markers.
        visible += line.slice(cursor);
        cursor = line.length;
      } else {
        if (nextTick !== -1 && nextTick < cursor) {
          nextTick = nextSpanOpener(line, cursor);
        }
        if (nextTick !== -1 && (nextComment === -1 || nextTick < nextComment)) {
          let runLength = 0;
          while (line[nextTick + runLength] === '`') runLength++;
          const close = findClosingRun(line, nextTick + runLength, runLength);
          if (close !== -1) {
            // Inline code span: markers inside it are literal.
            const end = close + runLength;
            visible += line.slice(cursor, end);
            cursor = end;
            if (nextComment !== -1 && nextComment < cursor) {
              nextComment = line.indexOf('<!--', cursor);
            }
            nextTick = nextSpanOpener(line, cursor);
            continue;
          }
          // An unmatched run is literal text: keep it, then keep scanning so
          // a later valid span containing the opener is still recognised.
          const end = nextTick + runLength;
          visible += line.slice(cursor, end);
          cursor = end;
          nextTick = nextSpanOpener(line, cursor);
          continue;
        }
        if (nextComment === -1) {
          visible += line.slice(cursor);
          cursor = line.length;
        } else if (nextComment > 0 && isEscaped(line, nextComment)) {
          // Escaped opener: changelog prose, not a comment.
          visible += line.slice(cursor, nextComment + 4);
          cursor = nextComment + 4;
          nextComment = line.indexOf('<!--', cursor);
          if (nextTick !== -1 && nextTick < cursor) {
            nextTick = nextSpanOpener(line, cursor);
          }
        } else {
          visible += line.slice(cursor, nextComment);
          inComment = true;
          // Only an opener at the line start (up to three spaces) is a block:
          // text before it makes the comment inline, whichever opener it is.
          openCommentIsBlock = /^ {0,3}$/.test(line.slice(0, nextComment));
          // The rest of this line belongs to the block even if it closes here.
          blockComment = openCommentIsBlock;
          cursor = nextComment + 4;
          nextComment = line.indexOf('<!--', cursor);
          if (nextTick !== -1 && nextTick < cursor) {
            nextTick = nextSpanOpener(line, cursor);
          }
        }
      }
    }
    out.push(visible);
  }
  return out.join('\n');
}

/**
 * Leading indentation of a line in columns, expanding tabs to 4-column stops.
 * @param {string} line
 * @returns {number}
 */
function indentOf(line) {
  let column = 0;
  for (const char of line) {
    if (char === ' ') {
      column++;
    } else if (char === '\t') {
      column += 4 - (column % 4);
    } else {
      break;
    }
  }
  return column;
}

/**
 * Remove leading whitespace up to a column count, measuring tabs in columns.
 * A tab crossing the boundary leaves the remaining columns as spaces.
 * @param {string} line
 * @param {number} columns
 * @returns {string}
 */
function dedentColumns(line, columns) {
  if (!columns) return line;
  let removed = 0;
  let index = 0;
  while (index < line.length && removed < columns) {
    const char = line[index];
    if (char === ' ') {
      removed++;
      index++;
    } else if (char === '\t') {
      removed += 4 - (removed % 4);
      index++;
    } else {
      break;
    }
  }
  return ' '.repeat(Math.max(0, removed - columns)) + line.slice(index);
}

/**
 * Remove leading block quote markers from a line.
 * @param {string} line
 * @returns {string}
 */
function unquote(line) {
  return line.replace(/^(?: {0,3}>[ \t]?)+/, '');
}

/**
 * Remove exactly `depth` leading block quote markers from a line.
 * A line quoted more deeply than the fence is literal content inside it, so
 * stripping every marker would close the fence early.
 * @param {string} line
 * @param {number} depth
 * @returns {string}
 */
function unquoteDepth(line, depth) {
  let rest = line;
  for (let i = 0; i < depth; i++) {
    const match = rest.match(/^ {0,3}>[ \t]?/);
    if (!match) break;
    rest = rest.slice(match[0].length);
  }
  return rest;
}

/**
 * Parse a Markdown list marker at the start of a line.
 * A list item's content starts after its marker and following whitespace (one
 * column when the marker is followed by five or more, which starts indented
 * code). A thematic break is not a list item: CommonMark gives it precedence.
 * @param {string} line
 * @param {number} [baseColumn=0] - The container's column, for absolute tab stops
 * @returns {{column: number, index: number}|null} Content column, and its character index
 */
function listMarker(line, baseColumn = 0, allowEmpty = false, inParagraph = false) {
  if (/^ {0,3}(?:(\*[ \t]*){3,}|(-[ \t]*){3,}|(_[ \t]*){3,})$/.test(line)) return null;
  // A bare marker starts an item only at a block boundary: an empty item cannot
  // interrupt a paragraph (CommonMark), hence allowEmpty.
  const match = line.match(
    allowEmpty
      ? /^( {0,3})([-*+]|\d{1,9}[.)])([ \t]+|$)/
      : /^( {0,3})([-*+]|\d{1,9}[.)])([ \t]+)(?=\S)/
  );
  if (!match) return null;
  // An ordered list can interrupt a paragraph only when it starts with 1.
  if (inParagraph && /^\d/.test(match[2]) && parseInt(match[2], 10) !== 1) return null;
  const before = match[1].length + match[2].length;
  const whitespace = match[3] || '';
  if (!whitespace) {
    // `-` alone: the content is one column in, where the next line's text goes.
    return { column: baseColumn + before + 1, index: before };
  }
  // Columns, not characters: a tab after the marker advances to the next stop
  // (indentOf's policy). Five or more whitespace columns start indented code,
  // so the content is then one whitespace character past the marker.
  // A tab stop is absolute, so the count starts at the container's column.
  let column = baseColumn + before;
  for (const char of whitespace) column += char === '\t' ? 4 - (column % 4) : 1;
  return column - (baseColumn + before) >= 5
    ? { column: baseColumn + before + 1, index: before + 1 }
    : { column, index: before + whitespace.length };
}

/**
 * Whether quoted content starts a block rather than paragraph text. A quote
 * line carrying paragraph text leaves a paragraph open inside the quote, so a
 * following lazy line (`3) three`) continues it instead of starting a list.
 * @param {string} text - The line's content after its quote markers
 * @returns {boolean}
 */
function quoteStartsBlock(text) {
  if (!text.trim()) return true;
  return (
    /^ {0,3}(?:#{1,6}(?:\s|$)|`{3,}|~{3,}|<!--|\[[^\]]+\]:)/.test(text) ||
    /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(text) ||
    // A list marker at the quote's start is a list, not a paragraph.
    /^ {0,3}(?:[-*+]|\d+[.)])(?:[ \t]+|$)/.test(text)
  );
}

/**
 * Scan Markdown lines with block context: open list items, a fence scoped to
 * the container it opened in, open HTML comments, and indented code. A fence
 * opened in a list item ends when the item ends (CommonMark), and a fence
 * marker inside an HTML comment neither opens nor closes a fence. One state
 * serves extraction, repair, rewriting and condensation.
 * @param {string} text
 * @returns {{lines: Array<{line: string, fenced: boolean, nested: boolean, comment: boolean, code: boolean, lazy: boolean, item: boolean, html?: boolean}>, openFence: Object|null, openHtmlBlock: string|null}}
 */
// Block-level HTML tags that start a raw HTML block ending at a blank line
// (CommonMark type 6). pre, script, style and textarea are type 1 and are
// tracked separately until their closing tag.
const HTML_BLOCK_TAGS = new Set(
  (
    'address article aside base basefont blockquote body caption center col colgroup dd ' +
    'details dialog dir div dl dt fieldset figcaption figure footer form frame frameset ' +
    'h1 h2 h3 h4 h5 h6 head header hr html iframe legend li link main menu menuitem nav ' +
    'noframes ol optgroup option p param search section summary table tbody td tfoot th ' +
    'thead title tr track ul'
  ).split(' ')
);

function scanBlocks(text) {
  const scanned = [];
  const listIndents = [];
  let fence = null;
  // The tag of an open raw HTML block (pre, script, style, textarea), an empty
  // string for a block that ends at a blank line, or null.
  let htmlBlock = null;
  // The list-item container that holds the open HTML block: a block is a leaf
  // of its item, so it ends when the item does (a top-level block does not).
  let htmlContainer = 0;
  let inComment = false;
  // Whether the open comment began as an HTML block (at a line start).
  let commentBlock = false;
  // The list-item container that opened the open comment, or null at top level.
  let commentContainer = null;
  // Whether the open comment sits inside a block quote.
  let commentQuoted = false;
  let paragraph = false;
  // The quote depth of the open paragraph: a lazy continuation inherits it,
  // so a top-level `---` after `> q` is a thematic break, not an underline.
  let paragraphQuote = 0;
  for (const line of String(text).split(/\r?\n/)) {
    const blank = !line.trim();
    const leading = indentOf(line);
    if (fence) {
      paragraph = false;
      // A fence opened inside a block quote ends with the quote; a blank line
      // can still belong to it.
      // Judge the line relative to the fence's own container, as the opener
      // did: a quoted fence in a list item closes only when the quote ends.
      const quoteMarker = fence.quoted
        ? dedentColumns(line, fence.container || 0).match(/^ {0,3}(?:>[ \t]?)+/)
        : null;
      // A blank line ends a block quote (a quoted blank line, `>`, stays in
      // it): without its quote markers the fence's container is gone too.
      const quoteEnded =
        fence.quoted &&
        (!quoteMarker || (quoteMarker[0].match(/>/g) || []).length < fence.quoteDepth);
      if ((!blank && leading < fence.container) || quoteEnded) {
        // The enclosing list item or block quote ended: so did its fence.
        fence = null;
      } else {
        // Inside a fence everything is literal, comment markers included.
        const content = dedentColumns(line, fence.container);
        fence = nextFence(fence, fence.quoted ? unquoteDepth(content, fence.quoteDepth) : content);
        scanned.push({
          line,
          fenced: true,
          nested: false,
          comment: false,
          code: false,
          lazy: false,
          item: false,
        });
        continue;
      }
    }
    // A raw HTML block is literal: type 1 tags (pre, script, style, textarea)
    // until their closing tag, other block tags until a blank line (CommonMark).
    if (htmlBlock !== null) {
      paragraph = false;
      // The item that held the block ended: so did the block. The line then
      // starts a new block, exactly as after a fence.
      if (!blank && leading < htmlContainer) {
        htmlBlock = null;
      } else {
        const closes =
          htmlBlock === ''
            ? !line.trim()
            : htmlBlock === 'CDATA'
              ? line.includes(']]>')
              : htmlBlock === '?'
                ? line.includes('?>')
                : htmlBlock === '!'
                  ? line.includes('>')
                  : /<\/(?:pre|script|style|textarea)>/i.test(line);
        scanned.push({
          line,
          fenced: false,
          nested: false,
          comment: false,
          code: false,
          lazy: false,
          item: false,
          html: true,
        });
        if (closes) htmlBlock = null;
        continue;
      }
    }
    // A lone closing tag is a type-7 HTML block that ends at a blank line: it
    // must not let a following opener start a type-1 block that swallows the
    // next version heading (HTML examples in a changelog).
    // Type 7 cannot interrupt a paragraph, and an incomplete tag is not one:
    // a `</pre>` right after prose stays text and must not hide a heading.
    const closingTypeOne =
      !inComment && !paragraph && line.match(/^ {0,3}<\/(pre|script|style|textarea)\s*>/i);
    if (closingTypeOne) {
      paragraph = false;
      while (listIndents.length && listIndents[listIndents.length - 1] > leading) {
        listIndents.pop();
      }

      scanned.push({
        line,
        fenced: false,
        nested: false,
        comment: false,
        code: false,
        lazy: false,
        item: false,
        html: true,
      });
      htmlBlock = '';
      htmlContainer = listIndents.filter((seen) => seen <= leading).pop() || 0;
      continue;
    }
    // A type-1 opener can start a list item's content (`- <pre>`): judge the
    // opener on the content, as the fence check does, and register the item so
    // the block ends when the item does.
    // The container that still holds this line: a sibling marker at a lower
    // indent starts a new item, so an ended item's column is not its base.
    const outer = listIndents.filter((seen) => seen <= leading).pop() || 0;
    const markerLine = !inComment && !blank ? dedentColumns(line, outer) : '';
    const itemMarker = /^(?:[-*+]|\d{1,9}[.)])[ \t]+</.test(markerLine)
      ? listMarker(markerLine, outer, true, false)
      : null;
    // A continuation line is judged at its container's column too: four
    // spaces under a two-space item is paragraph content, not indented code.
    const htmlSource = itemMarker ? markerLine.slice(itemMarker.index) : markerLine || line;
    const htmlOpen =
      !inComment && htmlSource.match(/^ {0,3}<(pre|script|style|textarea)(?=[\s>]|$)/i);
    if (htmlOpen) {
      paragraph = false;
      while (listIndents.length && listIndents[listIndents.length - 1] > leading) {
        listIndents.pop();
      }
      if (itemMarker) listIndents.push(itemMarker.column);

      const tag = htmlOpen[1].toLowerCase();
      // CommonMark ends a type-1 block at any of the four end tags, not only
      // the one that opened it.
      const closes = /<\/(?:pre|script|style|textarea)>/i.test(htmlSource);
      scanned.push({
        line,
        fenced: false,
        nested: false,
        comment: false,
        code: false,
        lazy: false,
        item: false,
        html: true,
      });
      if (!closes) {
        htmlBlock = tag;
        // The deepest open item this line belongs to. Its own marker, if any,
        // is the innermost container: the block is a leaf of that item.
        htmlContainer = itemMarker
          ? itemMarker.column
          : listIndents.filter((seen) => seen <= leading).pop() || 0;
      }
      continue;
    }
    // A CDATA section is a raw HTML block that ends at `]]>`, not at a blank
    // line: a heading-looking line inside it is content.
    const cdataOpen = !inComment && line.match(/^ {0,3}<!\[CDATA\[/);
    if (cdataOpen) {
      paragraph = false;
      while (listIndents.length && listIndents[listIndents.length - 1] > leading) {
        listIndents.pop();
      }
      scanned.push({
        line,
        fenced: false,
        nested: false,
        comment: false,
        code: false,
        lazy: false,
        item: false,
        html: true,
      });
      if (!line.includes(']]>')) {
        htmlBlock = 'CDATA';
        htmlContainer = listIndents.filter((seen) => seen <= leading).pop() || 0;
      }
      continue;
    }
    // A processing instruction (`<?...?>`) is a raw HTML block too (CommonMark
    // type 3): a heading-looking line inside it is content.
    const piOpen = !inComment && line.match(/^ {0,3}<\?/);
    if (piOpen) {
      paragraph = false;
      while (listIndents.length && listIndents[listIndents.length - 1] > leading) {
        listIndents.pop();
      }
      scanned.push({
        line,
        fenced: false,
        nested: false,
        comment: false,
        code: false,
        lazy: false,
        item: false,
        html: true,
      });
      if (!line.includes('?>')) {
        htmlBlock = '?';
        htmlContainer = listIndents.filter((seen) => seen <= leading).pop() || 0;
      }
      continue;
    }
    // A declaration (`<!DOCTYPE ...>`) is a raw HTML block too (CommonMark
    // type 4): it ends at the first `>`.
    const declarationOpen = !inComment && line.match(/^ {0,3}<![A-Za-z]/);
    if (declarationOpen) {
      paragraph = false;
      while (listIndents.length && listIndents[listIndents.length - 1] > leading) {
        listIndents.pop();
      }
      scanned.push({
        line,
        fenced: false,
        nested: false,
        comment: false,
        code: false,
        lazy: false,
        item: false,
        html: true,
      });
      if (!line.includes('>')) {
        htmlBlock = '!';
        htmlContainer = listIndents.filter((seen) => seen <= leading).pop() || 0;
      }
      continue;
    }
    // Other block-level tags (details, div, table, ...) start a raw HTML block
    // that ends at a blank line: a Markdown-looking line inside them is
    // content, not a heading or a list.
    // `/>` starts a block too (`<hr/>`), but only for the type-6 tags: `<pre/>`
    // is not a type-1 opener (it needs whitespace, `>` or the line end).
    const blockTag =
      !inComment && htmlSource.match(/^ {0,3}<\/?([a-zA-Z][a-zA-Z0-9-]*)(?=[\s>]|\/>|$)/);
    if (blockTag && HTML_BLOCK_TAGS.has(blockTag[1].toLowerCase())) {
      paragraph = false;
      while (listIndents.length && listIndents[listIndents.length - 1] > leading) {
        listIndents.pop();
      }
      if (itemMarker) listIndents.push(itemMarker.column);

      scanned.push({
        line,
        fenced: false,
        nested: false,
        comment: false,
        code: false,
        lazy: false,
        item: false,
        html: true,
      });
      htmlBlock = '';
      // Its own container, like a type-1 block: a stale item indent from an
      // earlier block must not end this one early. A marker on this line is
      // the innermost container: the block is a leaf of that item.
      htmlContainer = itemMarker
        ? itemMarker.column
        : listIndents.filter((seen) => seen <= leading).pop() || 0;
      continue;
    }
    let itemContentStart = null;
    let item = false;
    // A paragraph line less indented than its list item is a lazy continuation:
    // a following --- is a thematic break, not a Setext underline for it. Only
    // plain paragraph text can be lazy - a fence, heading, break or marker is a
    // new block that ends the item normally.
    const lazy =
      !blank &&
      paragraph &&
      listIndents.length > 0 &&
      leading < listIndents[listIndents.length - 1] &&
      !/^ {0,3}#{1,6}(\s|$)/.test(line) &&
      !/^ {0,3}(?:`{3,}|~{3,})/.test(line) &&
      !/^ {0,3}<!--/.test(line) &&
      !/^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(line) &&
      // A marker WITH content starts a block; a bare marker cannot interrupt a
      // paragraph. Judge it inside the enclosing item, not at absolute indent:
      // `    2.` under a two-space item is a sibling, not lazy text.
      !/^ {0,3}(?:[-*+]|\d+[.)])[ \t]+\S/.test(
        dedentColumns(line, listIndents[listIndents.length - 1])
      );
    if (!blank && !lazy) {
      // Track open list items; a less-indented line ends the deeper ones. A lazy
      // continuation does not end the item (CommonMark), so it must not empty the
      // stack either - otherwise a second lazy line is no longer recognised.
      let endedItem = false;
      while (listIndents.length && listIndents[listIndents.length - 1] > leading) {
        listIndents.pop();
        endedItem = true;
      }
      // A line outside the item is not its paragraph continuation: the next
      // sibling marker (`2.`) starts a list item rather than continuing text.
      if (endedItem) paragraph = false;
    }
    // An unclosed HTML comment inside a list item ends with that item (the item is
    // a CommonMark container); a top-level comment stays open to its marker or the
    // end of the document.
    if (commentContainer !== null && !listIndents.some((indent) => indent >= commentContainer)) {
      inComment = false;
      commentContainer = null;
    }
    // An HTML block has no lazy continuation: a blank or unquoted line ends the
    // block quote, and the comment opened inside it ends too. Reset before the
    // state is captured, or the line that ends the quote is marked commented.
    if (inComment && commentQuoted && (!line.trim() || !/^ {0,3}>/.test(line))) {
      inComment = false;
      commentContainer = null;
      commentQuoted = false;
    }
    const comment = inComment;
    // An indented line is code only four columns past its container, and
    // CommonMark code cannot interrupt a paragraph: a lazy continuation stays
    // paragraph text.
    const outerContainer = listIndents.length ? listIndents[listIndents.length - 1] : 0;
    const code = !blank && leading - outerContainer >= 4 && !paragraph;
    if (!blank && !code) {
      // The marker is matched after removing the parent container's indentation,
      // and the content start is recorded in absolute columns: a nested item can
      // sit four or more spaces in without being mistaken for indented code.
      const containerLine = dedentColumns(line, outerContainer);
      const containerChars = line.length - containerLine.length;
      const marker = listMarker(containerLine, outerContainer, !paragraph, paragraph);
      if (marker !== null) {
        item = true;
        listIndents.push(marker.column);
        // A character index (a tab is one character but several columns) for slicing.
        itemContentStart = containerChars + marker.index;
      }
    }
    const nested = listIndents.length > 0 && leading >= listIndents[listIndents.length - 1];
    const container = listIndents.length ? listIndents[listIndents.length - 1] : 0;
    // Fence markers are relative to the list item's content: a marker line's
    // content starts after the marker, later lines by indentation. One inside
    // an open comment is comment text.
    const fenceLine =
      itemContentStart !== null ? line.slice(itemContentStart) : dedentColumns(line, container);
    // A fence can sit inside a block quote (`> ~~~`): its markers are read
    // from the quoted content, and the fence ends when the quote does.
    const quotedFence = /^ {0,3}>/.test(fenceLine);
    // The actual quote prefix, so a fence two quotes deep closes inside both.
    const quotePrefix = quotedFence ? fenceLine.match(/^ {0,3}(?:>[ \t]?)+/)[0] : '';
    // Its depth: a line quoted less deeply has left the fence's quote.
    const quoteDepth = quotedFence ? (quotePrefix.match(/>/g) || []).length : 0;
    const opener =
      inComment || code ? null : nextFence(null, quotedFence ? unquote(fenceLine) : fenceLine);
    if (opener) {
      fence = { ...opener, container, quoted: quotedFence, quotePrefix, quoteDepth };
      paragraph = false;
      scanned.push({ line, fenced: true, nested: false, comment, lazy: false, item: false });
      continue;
    }
    // Indented code is literal, as in stripHtmlComments(): it cannot open a
    // comment, but an open comment still closes through it.
    if (inComment || !code) {
      const wasOpen = inComment;
      const nextComment = nextCommentState(line, { open: inComment, block: commentBlock });
      inComment = nextComment.open;
      commentBlock = nextComment.block;
      if (!wasOpen && inComment) {
        // The innermost open item owns it (the current line's marker is already pushed);
        // null = top level.
        commentContainer = listIndents.length ? listIndents[listIndents.length - 1] : null;
        commentQuoted = /^ {0,3}>/.test(line);
      } else if (!inComment) {
        commentContainer = null;
        commentQuoted = false;
      }
    }
    const quoted = line.match(/^ {0,3}(?:>[ \t]?)+/);
    const quoteText = quoted ? line.slice(quoted[0].length) : null;
    const blockStart =
      /^ {0,3}#{1,6}(?:\s|$)/.test(line) ||
      /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(line) ||
      (quoteText !== null && quoteStartsBlock(quoteText)) ||
      comment ||
      /^ {0,3}<!--/.test(line);
    const explicitQuote = quoted ? (quoted[0].match(/>/g) || []).length : 0;
    // A markerless line inside an open paragraph continues its quote (lazy),
    // unless it starts a block: a top-level `---` is a break, not a continuation.
    const effectiveQuote = quoted ? explicitQuote : paragraph && !blockStart ? paragraphQuote : 0;
    scanned.push({ line, fenced: false, nested, comment, code, lazy, item, quote: effectiveQuote });
    paragraph = !blank && !code && !blockStart;
    // The open paragraph's quote container: an explicit marker sets it, a
    // lazy continuation inherits it, and a closed paragraph clears it.
    paragraphQuote = paragraph ? (quoted ? explicitQuote : paragraphQuote) : 0;
  }
  return { lines: scanned, openFence: fence, openHtmlBlock: htmlBlock };
}

/**
 * Extract one version's section from a Keep a Changelog file.
 *
 * Matches `## [1.2.3] - 2026-01-01`, `## [1.2.3]` and `## v1.2.3`, and stops at
 * the next top-level level-2 heading. `[Unreleased]` never matches.
 *
 * Block context decides what is top-level: a heading nested in a list item is
 * that item's content, and a fence opened in a list item ends with the item.
 *
 * @param {string} changelog - Full CHANGELOG.md content
 * @param {string} version - Version to find (with or without a leading v)
 * @returns {string|null} Section body without the heading; null when absent
 */
function extractChangelogSection(changelog, version) {
  const wanted = plainVersion(version);
  if (!changelog || !wanted) return null;

  const sourceText = stripHtmlComments(changelog);
  const section = [];
  let found = false;

  const lines = scanBlocks(sourceText).lines;
  for (let index = 0; index < lines.length; index++) {
    const { line, fenced, nested, lazy, html, quote } = lines[index];
    const next = lines[index + 1];
    // Only a top-level heading is a boundary; a nested, fenced or raw-HTML one
    // is content (a `## Example` inside <pre> is not a heading).
    const atx = !fenced && !html && !nested && /^ {0,3}##(?:[ \t]|$)/.test(line);
    // A level-two Setext title is a heading too. The title must be a plain
    // paragraph line, so a list item or a standalone thematic break is not one.
    // A lazy continuation of a list item's paragraph is not a Setext title
    // either: the underline after it is a thematic break.
    const setext =
      !fenced &&
      !html &&
      !nested &&
      !lazy &&
      Boolean(line.trim()) &&
      indentOf(line) < 4 &&
      !/^ {0,3}(?:>|[-*+]\s|\d+[.)]\s)/.test(line) &&
      // A real ATX heading is not a paragraph title; `#4195 contributors` is
      // text, and `---` after it makes a Setext heading.
      !/^ {0,3}#{1,6}(?:[ \t]|$)/.test(line) &&
      // A reference definition is not a paragraph title (`[g]: docs/GUIDE.md` + `---`).
      !/^ {0,3}\[[^\]]+\]:/.test(line) &&
      // A thematic break is not a paragraph, so it cannot be a Setext title.
      !/^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(line) &&
      // A lazy continuation of a list paragraph cannot become a Setext title.
      !lazy &&
      next &&
      !next.fenced &&
      !next.nested &&
      // The underline must sit in the same container as its title: a
      // top-level break does not underline a blockquote paragraph.
      (next.quote || 0) === (quote || 0) &&
      /^ {0,3}-+[ \t]*$/.test(next.line);
    if (!atx && !setext) {
      if (found) section.push(line);
      continue;
    }
    // The underline belongs to the heading, not to the section.
    if (setext) index += 1;
    if (found) break;
    const headingText = atx ? line.replace(/^ {0,3}##[ \t]*/, '') : line.trim();
    const bracketed = headingText.match(/^\[([^\]]+)\]/);
    // plainVersion accepts either case, so the heading must too.
    const bare = bracketed ? null : headingText.match(/^([vV]?\d[^\s]*)/);
    if (bracketed || bare) {
      const label = plainVersion(bracketed ? bracketed[1] : bare[1]);
      if (label === wanted) {
        found = true;
      }
    }
  }

  if (!found) return null;
  const body = section.join('\n').trimEnd();
  return body.trim() ? withReferenceDefinitions(closeOpenFence(body), sourceText) : null;
}

/**
 * Append the reference-link definitions the section uses, taken from the full
 * changelog: a definition may sit below the next release heading.
 * @param {string} section
 * @param {string} changelog
 * @returns {string}
 */
function withReferenceDefinitions(section, changelog) {
  const definitions = referenceDefinitions(changelog);
  if (!definitions.size) return section;
  const used = referenceLabels(section);
  // A label the section already defines is handled below: it is either the first
  // definition (leave it) or a later duplicate (publish the first one instead).
  const own = referenceDefinitions(section);
  // Every stored definition has a destination, so its label is usable.
  const ownLabels = new Set(own.keys());
  const needed = [];
  let body = section;
  for (const label of used) {
    const first = definitions.get(label);
    if (!first) continue;
    if (!ownLabels.has(label)) {
      needed.push(first);
      continue;
    }
    const mine = own.get(label);
    if (mine === first) continue; // the section's own definition is the first one: leave it
    // The section repeats a label the full changelog already defined earlier with
    // another destination. Markdown resolves to the first, so publish that one,
    // replacing exactly the accepted local definition (its source span: wrapped
    // destination and title included), never a prose line that merely parses as
    // one and never the block that follows it. The body changes each time, so
    // the spans are read again rather than reused.
    const span = referenceDefinitionSpans(body).find((candidate) => candidate.label === label);
    if (!span) {
      needed.push(first);
      continue;
    }
    const lines = body.split('\n');
    lines.splice(span.index, span.length, first);
    body = lines.join('\n');
  }
  return needed.length ? `${body}\n\n${needed.join('\n')}` : body;
}

/**
 * Parse a reference definition starting at a scanned line.
 * A definition is `[label]: destination`, where the destination may wrap onto
 * the next line (indented or, per CommonMark, unindented unless that line
 * starts a block) and a title may follow on the same or the next line.
 * @param {Array<{line: string, fenced: boolean, code: boolean}>} lines - Scanned lines
 * @param {number} index - Index of the label line
 * @returns {{label: string, destination: string, title: string, length: number}|null}
 *   Parsed definition and how many lines it spans, or null when the line is not one
 */
// A bare destination must have balanced unescaped parentheses: `docs/a(.md`
// is prose, not a definition, and must not reserve its label.
function validDestination(destination) {
  if (destination.startsWith('<') && destination.endsWith('>')) return true;
  let depth = 0;
  for (let i = 0; i < destination.length; i++) {
    const ch = destination[i];
    if (ch === '\\') {
      i += 1;
    } else if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

function parseDefinition(lines, index) {
  const entry = lines[index];
  // Fenced code and raw HTML blocks are literal content, never definitions.
  if (!entry || entry.fenced || entry.html) return null;
  const match = entry.line.match(/^ {0,3}\[([^\]]+)\]:[ \t]*(.*)$/);
  if (!match) return null;
  const label = normaliseReferenceLabel(match[1]);
  const rest = match[2].trim();
  let destination = '';
  let title = '';
  let length = 1;
  if (rest) {
    // A destination is one token, or one angle-delimited run, optionally
    // followed by a quoted title: `not a destination` is neither, and an
    // invalid definition must not reserve its label.
    const inline = rest.match(/^(<[^>]*>|\S+)(?:\s+("[^"]*"|'[^']*'|\([^()]*\)))?$/);
    if (!inline || !validDestination(inline[1])) return null;
    destination = inline[1];
    title = inline[2] || '';
  } else {
    // A wrapped definition puts the destination on the next line; it may even be
    // unindented (CommonMark), but a block start is never a destination. A title
    // may share that line: `docs/GUIDE.md "Upgrade guide"`.
    const next = lines[index + 1];
    if (next && !next.fenced && !next.code && !next.html) {
      const text = next.line;
      // A thematic break or Setext underline, an HTML block, or any other block
      // start ends the paragraph rather than continuing it as a destination.
      const notDestination =
        /^ {0,3}(?:[-_*]+|=+)\s*$/.test(text) ||
        /^ {0,3}(?:<!--|<\?|<![A-Z]|<!\[CDATA\[|<\/)/.test(text) ||
        /^ {0,3}(?:[#>]|[-*+]\s|\d+[.)]\s|\[[^\]]+\]:|`{3,}|~{3,})/.test(text);
      const wrapped = text.match(/^\s*(<[^>]*>|\S+)(?:\s+("[^"]*"|'[^']*'|\([^()]*\)))?\s*$/);
      if (wrapped && !notDestination && validDestination(wrapped[1])) {
        destination = wrapped[1];
        if (wrapped[2]) title = wrapped[2];
        length += 1;
      }
    }
  }
  if (!title) {
    const titleLine = lines[index + length];
    // A complete title only: prose that begins with a quote is not a title.
    if (
      titleLine &&
      !titleLine.fenced &&
      !titleLine.code &&
      !titleLine.html &&
      /^\s+("[^"]*"|'[^']*'|\([^()]*\))\s*$/.test(titleLine.line)
    ) {
      title = titleLine.line.trim();
      length += 1;
    }
  }
  return { label, rawLabel: match[1], destination, title, length };
}

/**
 * Accepted reference-link definitions with their source spans, in document
 * order. A definition cannot interrupt a paragraph: only a block boundary
 * starts one, so a prose line that merely parses as a definition is skipped.
 * @param {string} text
 * @returns {Array<{label: string, entry: string, index: number, length: number}>}
 */
function referenceDefinitionSpans(text) {
  const spans = [];
  const lines = scanBlocks(text).lines;
  // Headings and thematic breaks are boundaries; prose is not.
  let atBlockStart = true;
  for (let index = 0; index < lines.length; index++) {
    const { line, fenced, html } = lines[index];
    if (fenced || html || !line.trim()) {
      // Raw HTML is not a definition, and its last line ends the block: the
      // next line starts a new block even without a blank line.
      atBlockStart = true;
      continue;
    }
    const parsed = parseDefinition(lines, index);
    if (!parsed || !atBlockStart) {
      atBlockStart = /^ {0,3}#{1,6}(\s|$)/.test(line) || /^ {0,3}([-*_])( *\1){2,} *$/.test(line);
      continue;
    }
    if (parsed.destination) {
      spans.push({
        label: parsed.label,
        entry:
          `[${parsed.rawLabel}]: ${parsed.destination}` + (parsed.title ? ` ${parsed.title}` : ''),
        index,
        length: parsed.length,
      });
    }
    index += parsed.length - 1;
  }
  return spans;
}

/**
 * Reference-link definitions in Markdown, ignoring fenced examples.
 * The first definition of a label wins.
 * @param {string} text
 * @returns {Map<string, string>}
 */
function referenceDefinitions(text) {
  const definitions = new Map();
  for (const { label, entry } of referenceDefinitionSpans(text)) {
    if (!definitions.has(label)) {
      definitions.set(label, entry);
    }
  }
  return definitions;
}

/**
 * Normalise a Markdown reference label: case-folded with whitespace collapsed.
 * CommonMark matches `[Read][Upgrade  Guide]` with `[Upgrade Guide]:`, while the
 * emitted definition keeps its original spelling.
 * @param {string} label
 * @returns {string}
 */
function normaliseReferenceLabel(label) {
  // CommonMark matches labels with Unicode case folding, not lowercasing: `ẞ`,
  // `ß` and `SS` are one label, as are final and medial sigma. JS has no fold,
  // so lowercase and map those divergences. A round trip through uppercase
  // would also merge dotless `ı` into `i`, which CommonMark keeps distinct.
  return (
    String(label || '')
      // CommonMark strips and collapses spaces, tabs and line endings only: a
      // non-breaking space is part of the label, and JS trim()/\s would merge it.
      .replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '')
      .replace(/[ \t\r\n]+/g, ' ')
      .toLowerCase()
      .replace(/ß/g, 'ss')
      .replace(/ς/g, 'σ')
  );
}

/**
 * Reference labels used by Markdown that renders as links or images.
 * Literal text in code spans is not a reference.
 * @param {string} text
 * @returns {Set<string>}
 */
function referenceLabels(text) {
  // Mask code spans first: `[guide]` inside one does not use a definition.
  const { masked } = maskCodeSpans(text);
  const labels = new Set();
  let index = 0;
  while ((index = masked.indexOf('[', index)) !== -1) {
    const close = masked.indexOf(']', index + 1);
    if (close === -1) break;
    const label = masked.slice(index + 1, close);
    // An escaped bracket or an inline link (`[label](url)`) does not resolve
    // through a definition.
    if (isEscaped(masked, index) || masked[close + 1] === '(') {
      index = close + 1;
      continue;
    }
    let ref = label;
    let next = close + 1;
    if (masked[next] === '[') {
      const refClose = masked.indexOf(']', next + 1);
      if (refClose !== -1) {
        ref = masked.slice(next + 1, refClose) || label;
        next = refClose + 1;
      }
    }
    labels.add(normaliseReferenceLabel(ref));
    index = next;
  }
  return labels;
}

/**
 * Replace inline code spans with placeholders, so link scanning treats them
 * as opaque text.
 * @param {string} text
 * @returns {{masked: string, spans: string[]}}
 */
function maskCodeSpans(text) {
  const spans = [];
  let masked = '';
  let cursor = 0;
  while (cursor < text.length) {
    const tick = nextSpanOpener(text, cursor);
    if (tick === -1) {
      masked += text.slice(cursor);
      break;
    }
    let run = 0;
    while (text[tick + run] === '`') run++;
    const closing = findClosingRun(text, tick + run, run);
    if (closing === -1) {
      // The run is literal text; a later run may still open a real span.
      masked += text.slice(cursor, tick + run);
      cursor = tick + run;
      continue;
    }
    masked += `${text.slice(cursor, tick)}\u0000${spans.length}\u0000`;
    spans.push(text.slice(tick, closing + run));
    cursor = closing + run;
  }
  return { masked, spans };
}

/**
 * Restore the code spans masked by maskCodeSpans().
 * @param {string} text
 * @param {string[]} spans
 * @returns {string}
 */
function restoreCodeSpans(text, spans) {
  let out = '';
  let cursor = 0;
  while (cursor < text.length) {
    const start = text.indexOf('\u0000', cursor);
    if (start === -1) {
      out += text.slice(cursor);
      break;
    }
    const end = text.indexOf('\u0000', start + 1);
    if (end === -1) {
      out += text.slice(cursor);
      break;
    }
    const span = spans[Number(text.slice(start + 1, end))];
    out += text.slice(cursor, start) + (span === undefined ? text.slice(start, end + 1) : span);
    cursor = end + 1;
  }
  return out;
}

/**
 * A line with its inline code spans removed.
 * @param {string} line
 * @returns {string}
 */
function withoutCodeSpans(line) {
  return maskCodeSpans(line).masked;
}

/**
 * Grammar of one inline Markdown link, `[label](destination "title")`.
 * The rewriting pass (global) and the line scanner (sticky) must agree on what
 * a link is, so both are built from this one pattern instead of two copies.
 */
const INLINE_LINK =
  /(!?)\[((?:[^[\]]|\[[^\]]*\])*)\]\(\s*(<[^>]*>|(?:[^()\s\\]|\([^()]*\)|\\[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])+?)((?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\s*)\)/;

/**
 * Rewrite relative file links and images in Markdown to absolute URLs at a ref.
 * Anchors (`#x`), existing absolute URLs and other schemes are left unchanged.
 * Paths resolve from the repository root (the changelog's directory), not from
 * the release page URL; a path that escapes the repository is left as written.
 * @param {string} markdown
 * @param {Object} options - { repo, ref, webBaseUrl }
 * @returns {string}
 */
function absolutiseLinks(markdown, options = {}) {
  const { repo = '', ref = '', webBaseUrl = 'https://github.com' } = options;
  if (!markdown || !repo || !ref) return markdown;
  const base = `${String(webBaseUrl).replace(/\/+$/, '')}/${repo}`;

  const rewrite = (destination, view) => {
    // A Markdown destination may escape punctuation (`Guide\(v2\).md`): decode
    // those escapes first, or the URL names a file with backslashes. Existing
    // percent escapes are left to the segment handling below.
    const dest = String(destination)
      .trim()
      .replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g, '$1');
    // Leave anchors, protocol-relative URLs, absolute URLs and other schemes.
    if (
      !dest ||
      dest.startsWith('#') ||
      dest.startsWith('//') ||
      /^[A-Za-z][A-Za-z0-9+.-]*:/.test(dest)
    ) {
      return destination;
    }
    const hashIndex = dest.indexOf('#');
    const beforeHash = hashIndex === -1 ? dest : dest.slice(0, hashIndex);
    const anchor = hashIndex === -1 ? '' : dest.slice(hashIndex);
    // A query is not a path: its slashes and dot segments must not be
    // normalised away (docs/GUIDE.md?path=foo/../bar keeps its query).
    const queryIndex = beforeHash.indexOf('?');
    const pathPart = queryIndex === -1 ? beforeHash : beforeHash.slice(0, queryIndex);
    const query = queryIndex === -1 ? '' : beforeHash.slice(queryIndex);
    const segments = [];
    for (const part of pathPart.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') {
        // Escaping the repository cannot be pinned to the release tag.
        if (!segments.length) return destination;
        segments.pop();
      } else {
        segments.push(part);
      }
    }
    if (!segments.length) return destination;
    // Keep valid existing escapes (%20); encode only the unescaped characters.
    const file = segments
      .join('/')
      .split(/(%[0-9A-Fa-f]{2})/)
      .map((part) =>
        /^%[0-9A-Fa-f]{2}$/.test(part)
          ? part
          : // Parentheses are legal in a URL only when balanced, and a decoded
            // escape can unbalance them: encode them (GitHub resolves %28/%29).
            encodeURI(part).replace(/[()]/g, (char) => (char === '(' ? '%28' : '%29'))
      )
      .join('');
    return `${base}/${view}/${encodeURIComponent(ref)}/${file}${query}${anchor}`;
  };

  // A definition used by an image must serve raw bytes, not the file page.
  // Code spans and fenced examples are literal: their image-like text is not
  // a reference.
  const imageLabels = new Set();
  const collectImageLabels = (text) => {
    for (const match of text.matchAll(/!\[([^\]]*)\](?:\[([^\]]*)\])?/g)) {
      // A shortcut image (![Diagram]) uses its own text as the label; an inline
      // image has a destination instead of a reference.
      if (match[2] === undefined && text[match.index + match[0].length] === '(') continue;
      // An escaped marker (`\\![Guide]`) is literal text: the bracket is an
      // ordinary reference link, which serves the file page.
      if (isEscaped(text, match.index)) continue;
      imageLabels.add(normaliseReferenceLabel(match[2] || match[1] || ''));
    }
  };
  for (const { line, fenced, code, html } of scanBlocks(String(markdown)).lines) {
    // Indented code is as literal as a fenced block, and raw HTML is literal
    // too: their image-like text is not a reference.
    if (!fenced && !code && !html) collectImageLabels(withoutCodeSpans(line));
  }

  // Only a definition accepted by the block-aware collector is rewritten as
  // one: `Example:` followed by `[g]: docs/LITERAL.md` is prose, not a link.
  let definitionLine = false;
  const rewriteDefinition = (text) =>
    text.replace(/^( {0,3}\[([^\]]+)\]:\s*)(<[^>]*>|\S+)/, (whole, prefix, label, dest) => {
      // An angle-delimited destination keeps its delimiters, as inline links do.
      const angled = dest.startsWith('<') && dest.endsWith('>');
      const target = angled ? dest.slice(1, -1) : dest;
      const url = rewrite(target, imageLabels.has(normaliseReferenceLabel(label)) ? 'raw' : 'blob');
      return `${prefix}${angled ? `<${url}>` : url}`;
    });

  const rewriteText = (text) => {
    const rewritten = text.replace(
      // A label may nest one bracket pair (a linked image); an
      // angle-delimited destination may contain spaces, so it is tried first.
      new RegExp(INLINE_LINK.source, 'g'),
      (whole, bang, label, dest, title, offset) => {
        // An opener escaped by an odd backslash run is literal text: the parity
        // makes `\\[` a backslash and a live link, `\[` a literal bracket. The
        // bracket decides: `\![x](y)` is a literal `!` and an ordinary link.
        const escapedBang = Boolean(bang) && isEscaped(text, offset);
        if (isEscaped(text, offset + (bang ? 1 : 0))) return whole;
        // An angle-delimited destination keeps its delimiters.
        const angled = dest.startsWith('<') && dest.endsWith('>');
        const target = angled ? dest.slice(1, -1) : dest;
        const url = rewrite(target, bang && !escapedBang ? 'raw' : 'blob');
        // Rewrite nested structure inside out: a linked image's own
        // destination is resolved before the enclosing link's.
        const inner = rewriteLabel(label);
        return `${bang}[${inner}](${angled ? `<${url}>` : url}${title})`;
      }
    );
    return definitionLine ? rewriteDefinition(rewritten) : rewritten;
  };

  // A nested label rewrites inside out, but its code spans stay literal.
  function rewriteLabel(label) {
    if (!/\[[^\]]*\]\(/.test(label)) return label;
    const { masked, spans } = maskCodeSpans(label);
    return restoreCodeSpans(rewriteText(masked), spans);
  }

  // Inline code spans are literal: their link-shaped text is not a link, but a
  // link label may contain one. A complete link is therefore rewritten whole
  // before the scan splits at its code span.
  const linkPattern = new RegExp(INLINE_LINK.source, 'y');
  // A code span can cross a line break inside a paragraph (CommonMark): find
  // its closing run on a later line before treating an unmatched run as an
  // opener. The paragraph ends at a blank line or a new block - heading, list
  // item, quote, thematic break, comment block or literal block - so the
  // search stops there. The opener's own line was already searched.
  const startsBlock = (line, item) =>
    !line.trim() ||
    Boolean(item) ||
    /^ {0,3}(?:#{1,6}(?:\s|$)|>|<!--)/.test(line) ||
    /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(line);
  const findSpanClose = (fromIndex, length) => {
    // A heading's inline content ends with its line: an opener inside one
    // (ATX, or the text above a Setext underline) never pairs with a later
    // paragraph's backtick.
    if (/^ {0,3}#{1,6}(?:\s|$)/.test(scanned[fromIndex].line)) return false;
    for (let index = fromIndex + 1; index < scanned.length; index++) {
      const { line, fenced, code, html, item } = scanned[index];
      // A Setext underline turns the paragraph above it into a heading, so the
      // span ends there too.
      if (/^ {0,3}(?:=+|-+)[ \t]*$/.test(line)) return false;
      if (fenced || code || html || startsBlock(line, item)) return false;
      if (findClosingRun(line, 0, length) !== -1) return true;
    }
    return false;
  };
  // openSpan carries a backtick run opened on an earlier line of the paragraph.
  const rewriteLine = (line, index, openSpan = 0) => {
    let out = '';
    let cursor = 0;
    if (openSpan) {
      const close = findClosingRun(line, 0, openSpan);
      if (close === -1) return { text: line, openSpan };
      // Everything through the closer is literal code.
      out += line.slice(0, close + openSpan);
      cursor = close + openSpan;
    }
    while (cursor < line.length) {
      const tick = nextSpanOpener(line, cursor);
      const open = line.indexOf('[', cursor);
      if (open !== -1 && (tick === -1 || open < tick)) {
        if (isEscaped(line, open)) {
          // The opener is literal text (parity, as in rewriteText).
          out += rewriteText(line.slice(cursor, open + 1));
          cursor = open + 1;
          continue;
        }
        // Include a preceding '!' so an image is matched as one link - unless
        // the marker is escaped: `\!` is literal and the bracket is a link.
        const start =
          open > cursor && line[open - 1] === '!' && !isEscaped(line, open - 1) ? open - 1 : open;
        linkPattern.lastIndex = start;
        const link = linkPattern.exec(line);
        if (link) {
          out += rewriteText(line.slice(cursor, start)) + rewriteText(link[0]);
          cursor = linkPattern.lastIndex;
          continue;
        }
        // Not a complete link: try the next bracket before the code span, so a
        // link whose label contains one is still rewritten whole.
        const nextOpen = line.indexOf('[', open + 1);
        if (nextOpen !== -1 && (tick === -1 || nextOpen < tick)) {
          // An image marker belongs to its bracket: resume at `!` so the next
          // match still knows to emit a raw URL (an escaped marker does not).
          const resume =
            nextOpen > cursor && line[nextOpen - 1] === '!' && !isEscaped(line, nextOpen - 1)
              ? nextOpen - 1
              : nextOpen;
          out += rewriteText(line.slice(cursor, resume));
          cursor = resume;
          continue;
        }
        // Otherwise fall through, so a reference definition still reaches
        // rewriteText with its leading bracket intact.
      }
      if (tick === -1) {
        out += rewriteText(line.slice(cursor));
        break;
      }
      let run = 0;
      while (line[tick + run] === '`') run++;
      const closing = findClosingRun(line, tick + run, run);
      if (closing === -1) {
        if (findSpanClose(index, run)) {
          // The span closes on a later line of the paragraph: the rest of this
          // line is literal code, and so is everything up to the closer.
          return {
            text: out + rewriteText(line.slice(cursor, tick)) + line.slice(tick),
            openSpan: run,
          };
        }
        // The run is literal text; a later run may still open a real span.
        out += rewriteText(line.slice(cursor, tick + run));
        cursor = tick + run;
        continue;
      }
      out += rewriteText(line.slice(cursor, tick)) + line.slice(tick, closing + run);
      cursor = closing + run;
    }
    return { text: out, openSpan: 0 };
  };

  // Fenced examples and indented code are literal: their links are not
  // rewritten. Inside a list item the indent is content, not code.
  // A definition may wrap its destination onto the next line (CommonMark,
  // indented or not): the label line is kept pending so the wrapped destination
  // is rewritten with its own label instead of staying relative.
  const scanned = scanBlocks(markdown).lines;
  // The collector's accepted definitions, by line index in the same scan.
  const definitionStarts = new Set(referenceDefinitionSpans(markdown).map((span) => span.index));
  const out = [];
  let pending = -1; // index of a definition line with no destination
  // A backtick run opened on an earlier line of the paragraph, if any.
  let openSpan = 0;
  for (let index = 0; index < scanned.length; index++) {
    const { line, fenced, code, comment, html } = scanned[index];
    if (fenced || code || html || !line.trim()) {
      openSpan = 0;
      pending = -1;
      out.push(line);
      continue;
    }
    if (comment) {
      // A comment line stays literal. Inside a carried code span the `<!--` is
      // literal too, so the span survives until its closer.
      const close = openSpan ? findClosingRun(line, 0, openSpan) : -1;
      if (openSpan && close !== -1) openSpan = 0;
      pending = -1;
      out.push(line);
      continue;
    }
    if (pending !== -1 && index === pending + 1) {
      // The same parser that extracts definitions decides the wrapped form.
      const parsed = parseDefinition(scanned, pending);
      const wrapped = parsed && parsed.destination ? line.match(/^(\s*)(<[^>]*>|\S+)(.*)$/) : null;
      if (wrapped) {
        const angled = wrapped[2].startsWith('<') && wrapped[2].endsWith('>');
        const target = angled ? wrapped[2].slice(1, -1) : wrapped[2];
        // A title, a fence or a code span is not a destination.
        if (!/^["'`(]/.test(target)) {
          const url = rewrite(target, imageLabels.has(parsed.label) ? 'raw' : 'blob');
          // The label line is already out: only the destination line is rewritten.
          out.push(`${wrapped[1]}${angled ? `<${url}>` : url}${wrapped[3]}`);
          pending = -1;
          continue;
        }
      }
    }
    pending = -1;
    const empty = line.match(/^( {0,3}\[([^\]]+)\]:[ \t]*)$/);
    if (empty && definitionStarts.has(index)) {
      pending = index;
      out.push(line);
      continue;
    }
    definitionLine = definitionStarts.has(index);
    const written = rewriteLine(line, index, openSpan);
    openSpan = written.openSpan;
    out.push(written.text);
  }
  return out.join('\n');
}

/**
 * Compare link for a release, or an empty string when the repository is unknown.
 * Without a previous tag GitHub compares the tag with the default branch.
 * @param {Object} options - { repo, previousTag, tag, webBaseUrl }
 * @returns {string}
 */
function buildCompareLink({
  repo = '',
  previousTag = '',
  tag = '',
  webBaseUrl = 'https://github.com',
} = {}) {
  if (!repo || !tag) return '';
  const base = `${String(webBaseUrl).replace(/\/+$/, '')}/${repo}`;
  // Qualify both refs as tags: an unqualified name resolves to a branch when
  // one shares the tag's name, and only the full `refs/tags/` form is resolved
  // as a tag (`tags/x` is read as a ref literally named `tags/x`). The prefix
  // stays outside encodeURIComponent.
  const to = encodeURIComponent(tag);
  return previousTag
    ? `${base}/compare/refs/tags/${encodeURIComponent(previousTag)}...refs/tags/${to}`
    : `${base}/compare/refs/tags/${to}`;
}

/**
 * Move a cut index back when it would split a UTF-16 surrogate pair.
 * @param {string} text
 * @param {number} index
 * @returns {number}
 */
function safeCut(text, index) {
  if (index <= 0 || index >= text.length) return index;
  const before = text.charCodeAt(index - 1);
  const after = text.charCodeAt(index);
  const splitsPair = before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
  return splitsPair ? index - 1 : index;
}

/**
 * Cut Markdown text to at most `max` characters without splitting a link.
 * A link that fits is kept whole; one that does not is replaced by its label,
 * so a destination is never truncated. A complete link may extend past `max`
 * up to `hardMax`, the caller's hard limit.
 * @param {string} text
 * @param {number} max - Preferred cut
 * @param {number} [hardMax=max] - Hard limit for a complete link
 * @returns {string}
 */
function cutMarkdown(text, max, hardMax = max, shortcutLabels = null) {
  const value = String(text);
  if (value.length <= max) return value;
  const cut = safeCut(value, max);
  const links = [];
  // Inline [label](destination "title") and reference [label][ref] links. A
  // label may nest one bracket pair, so a linked image is one unit. The image
  // marker is part of the match: a fallback to alt text must drop it too.
  // An angle-delimited destination can contain an unbalanced parenthesis and
  // can be followed by a title, so it is matched as a whole before the
  // balanced-parenthesis form.
  const pattern =
    /(!?)\[((?:[^[\]]|\[[^\]]*\])*)\]\((?:<[^>\n]*>|(?:[^()]|\([^()]*\))*)(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\s*\)|(!?)\[((?:[^[\]]|\[[^\]]*\])*)\]\[[^\]]*\]/g;
  for (const match of value.matchAll(pattern)) {
    // An escaped marker (`\![Alt](url)`) is literal text before an ordinary
    // link: keep it in the prefix so the alt-text fallback does not drop it.
    const image = match[1] === '!' || match[3] === '!';
    const escaped = image && isEscaped(value, match.index);
    links.push({
      start: match.index + (escaped ? 1 : 0),
      end: match.index + match[0].length,
      label: match[2] !== undefined ? match[2] : match[4],
    });
  }
  if (shortcutLabels && shortcutLabels.size) {
    // A shortcut reference `[guide]` is a link only when a definition exists:
    // cutting through it would leave `[g…` and orphan the definition.
    // `![diagram]` is one token: the `!` is part of the image, and cutting it
    // away would leave broken image syntax.
    for (const match of value.matchAll(/!?\[((?:[^[\]]|\[[^\]]*\])*)\]/g)) {
      const start = match.index;
      const end = start + match[0].length;
      // A shortcut inside a full link (`[label][ref]`, `![alt](url)`) is
      // already covered by it.
      if (links.some((link) => start < link.end && end > link.start)) continue;
      if (!shortcutLabels.has(normaliseReferenceLabel(match[1]))) continue;
      links.push({ start, end, label: match[1] });
    }
    links.sort((a, b) => a.start - b.start);
  }
  for (const link of links) {
    if (link.start >= cut || link.end <= cut) continue;
    // The cut falls inside this link.
    if (link.end <= hardMax) {
      // The complete link fits the hard limit: keep it and stop after it.
      return value.slice(0, link.end);
    }
    // Too long to keep: keep the readable label, never part of the destination.
    const head = value.slice(0, link.start);
    const room = hardMax - head.length;
    if (room <= 0) return head;
    // A linked image reads as its alt text, not as its destinations.
    const readable = link.label
      .replace(/!\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
      .replace(/!\[([^\]]*)\]\[[^\]]*\]/g, '$1')
      .replace(/!\[([^\]]*)\]/g, '$1');
    return `${head}${readable.slice(0, safeCut(readable, room))}`;
  }
  return value.slice(0, cut);
}

/**
 * Shorten one line to a preferred maximum length, marking the cut with an
 * ellipsis. The hard maximum caps the result: a complete link may extend past
 * the preferred cut but never past it.
 * @param {string} line
 * @param {number} max - Preferred maximum
 * @param {number} [hardMax=max] - Hard maximum
 * @returns {string}
 */
function shorten(line, max, hardMax = max, shortcutLabels = null) {
  const limit = Math.min(max, hardMax);
  if (limit <= 0) return '';
  if (line.length <= limit) return line;
  const cut = cutMarkdown(line, limit - 1, hardMax, shortcutLabels).trimEnd();
  // A preserved complete link can use the whole hard budget: an ellipsis then
  // would exceed it. Keep it only when there is room.
  return cut.length + 1 > hardMax ? cut : `${cut}…`;
}

/**
 * Condense release notes: keep headings and the first line (title) of each list
 * item, drop wrapped continuation text and prose, and link to the full notes.
 *
 * The result is always no longer than `maxLength`.
 *
 * @param {string} body - Compiled release notes
 * @param {Object} options - { maxLength, fullChangelogUrl }
 * @returns {string}
 */
function condenseReleaseNotes(body, options = {}) {
  const {
    maxLength = GITHUB_RELEASE_BODY_LIMIT,
    fullChangelogUrl = '',
    compareLink = '',
  } = options;
  const kept = [];
  let keptLength = 0;
  // Each kept line also costs its newline, so the next cut sees what is left.
  const keep = (text) => {
    kept.push(text);
    keptLength += text.length + 1;
  };
  let listIndents = [];
  // A blank line between items was dropped: keep it when the next item starts
  // a different list, or `2.` would continue the preceding bullet's text.
  let pendingBlank = false;
  let lastItemFamily = '';

  // Parsed once: retained entries keep their definitions, and a shortcut
  // reference is recognised as a link when it is cut.
  const definitions = referenceDefinitions(body);
  const shortcutLabels = new Set(definitions.keys());
  for (const { line, fenced, code, nested, item: startsItem, html } of scanBlocks(body).lines) {
    if (!line.trim()) {
      pendingBlank = true;
      continue;
    }
    // Fenced and indented code and raw HTML are examples, not headings or items.
    if (fenced || code || html) continue;
    // Classify the original line, so indented code is not structure.
    // A heading nested under a list item is that item's detail: emitting it at
    // the top level would invent structure, so it is dropped like other detail.
    const heading = !nested && line.match(/^ {0,3}#{2,4}[ \t]/);
    // Ordered items (1. Enable the setting) are list items too, but only where
    // the block scan says one starts: `2.` after a paragraph is its continuation.
    const item = startsItem ? line.match(/^([ \t]*)(?:[-*+]|\d+[.)])[ \t]+/) : null;
    const trimmed = line.trim();
    if (heading) {
      keep(trimmed);
      pendingBlank = false;
      lastItemFamily = '';
      listIndents = [];
    } else if (item) {
      // Another delimiter (`.` or `)`) or bullet character starts a new list.
      const family = item[0].trim().replace(/^\d+/, '#');
      if (pendingBlank && lastItemFamily && family !== lastItemFamily) keep('');
      pendingBlank = false;
      lastItemFamily = family;
      const indent = indentOf(item[1]);
      // A deeply indented item is nested only under a shallower one.
      if (indent < 4 || listIndents.some((seen) => seen < indent)) {
        // The item limit is the preferred cut; the body budget lets a complete
        // link extend past it, and the final cut enforces the budget itself.
        const remaining = Math.max(CONDENSED_ITEM_LENGTH, maxLength - keptLength);
        keep(`${item[1]}${shorten(trimmed, CONDENSED_ITEM_LENGTH, remaining, shortcutLabels)}`);
        listIndents.push(indent);
      }
    } else if (trimmed.startsWith('**Full Changelog**') || /^https?:\/\//.test(trimmed)) {
      keep(trimmed);
      pendingBlank = false;
      lastItemFamily = '';
    }
    // Anything else is continuation text or prose: dropped.
  }

  // The compare link and the changelog footer are built here, outside the
  // truncatable content, so the published notes always keep them.
  const compareLine = compareLink ? `**Full Changelog**: ${compareLink}` : '';
  const footerLine = fullChangelogUrl ? `Full changelog: ${fullChangelogUrl}` : '';
  // The footer is budgeted even when a kept entry already links the changelog:
  // the body-wide cut can remove that entry. It is dropped afterwards when the
  // surviving text still has the link.
  const reserved = [compareLine, footerLine].filter(Boolean).join('\n\n');
  // A deliberate blank separator is not an absent compare/footer line.
  const items = kept.filter((line) => !line || (line !== compareLine && line !== footerLine));
  // Definitions used by retained entries stay with them (they are dropped above).
  const keptLabels = referenceLabels(items.join('\n'));
  const labelDefinitions = [...keptLabels]
    .filter((label) => definitions.has(label))
    .map((label) => ({ label, entry: definitions.get(label) }));
  let keptDefinitions = labelDefinitions.map((definition) => definition.entry);

  const marker = '\n\n[Notes truncated: see the full changelog for every entry.]';
  let condensed = items.join('\n');
  let tail = [reserved, ...keptDefinitions].filter(Boolean).join('\n\n');
  let separator = tail ? '\n\n' : '';
  if (condensed.length + separator.length + tail.length > maxLength) {
    // The compare link and footer are always kept. Definitions share the budget
    // with the entries: labels whose definition does not fit stay readable
    // text, and entries are then cut to what is left, so a changelog full of
    // long definitions never fails the release by itself.
    const source = condensed;
    let pairs = labelDefinitions;
    for (;;) {
      tail = [reserved, ...pairs.map((pair) => pair.entry)].filter(Boolean).join('\n\n');
      separator = tail ? '\n\n' : '';
      if (marker.length + separator.length + tail.length > maxLength) {
        // One definition less buys the reserve its space; below it, give up.
        if (pairs.length) {
          pairs = pairs.slice(0, -1);
          continue;
        }
        throw new Error(
          `The compare link and changelog footer need ${marker.length + separator.length + tail.length} characters, more than the ${maxLength} limit.`
        );
      }
      const budget = maxLength - separator.length - tail.length - marker.length;
      condensed = `${cutMarkdown(source, budget, budget, shortcutLabels).trimEnd()}${marker}`;
      // A definition whose entry was cut away goes too: it would be orphaned,
      // and its space is reused by the entries on the next pass.
      const surviving = referenceLabels(condensed);
      const next = pairs.filter((pair) => surviving.has(pair.label));
      if (next.length === pairs.length) break;
      pairs = next;
    }
    // A dropped definition can fit once a larger one is gone: restore the
    // ones whose entries survived, smallest first, as long as no reference
    // that already resolves is lost.
    const current = referenceLabels(condensed);
    const missing = labelDefinitions
      .filter((pair) => !pairs.includes(pair) && current.has(pair.label))
      .sort((a, b) => a.entry.length - b.entry.length);
    for (const pair of missing) {
      const trial = [...pairs, pair];
      const trialTail = [reserved, ...trial.map((p) => p.entry)].filter(Boolean).join('\n\n');
      const trialSeparator = trialTail ? '\n\n' : '';
      const trialBudget = maxLength - trialSeparator.length - trialTail.length - marker.length;
      if (trialBudget <= 0) continue;
      const trialText = `${cutMarkdown(source, trialBudget, trialBudget, shortcutLabels).trimEnd()}${marker}`;
      const trialLabels = referenceLabels(trialText);
      if (!trialLabels.has(pair.label)) continue;
      if (![...current].every((label) => trialLabels.has(label))) continue;
      pairs = trial;
      condensed = trialText;
    }
    keptDefinitions = pairs.map((pair) => pair.entry);
  }
  // The footer is only added when the surviving text no longer links the
  // changelog: the budget reserved it either way. A URL inside a code span
  // renders as text, not a link, so code spans are ignored when deciding.
  const withoutCode = maskCodeSpans(condensed).masked;
  const escapedUrl = fullChangelogUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // A real inline link with an unescaped label: `\[full](url)` renders as text,
  // and `![img](url)` is an image, not a link readers can follow.
  const linkPattern = new RegExp(
    `(?<![\\\\!])\\[[^\\]]*\\]\\(\\s*(?:<${escapedUrl}>|${escapedUrl})(?:\\s+["'][^)]*)?\\)`
  );
  // An autolink is a bare <url>: strip inline links and images first, so an
  // angle-delimited destination (`[x](<url>)`, `![x]( <url>)`) is not one.
  const withoutLinks = withoutCode.replace(/!?\[(?:[^[\]]|\[[^\]]*\])*\]\([^)]*\)/g, '');
  // An autolink is a tag of its own: the same text inside an attribute
  // (`<span title="<url>">`) is not a link readers can follow.
  const hasAutolink = (text) => {
    const autolink = `<${fullChangelogUrl}>`;
    return text.replace(/<[^>]*>/g, (tag) => (tag === autolink ? tag : '')).includes(autolink);
  };
  // A match inside an HTML tag is attribute text, not a link: scan from the
  // nearest `<`, where a `>` inside a quoted attribute value does not end the
  // tag (title="> [full](url)" is still attribute text).
  const inHtmlTag = (text, index) => {
    const open = text.lastIndexOf('<', index);
    if (open === -1) return false;
    let quote = '';
    for (let position = open + 1; position < index; position++) {
      const char = text[position];
      if (quote) {
        if (char === quote) quote = '';
      } else if (char === '"' || char === "'") {
        quote = char;
      } else if (char === '>') {
        return false;
      }
    }
    return true;
  };
  const hasMarkdownLink = (text) => {
    const pattern = new RegExp(linkPattern.source, 'g');
    let match;
    while ((match = pattern.exec(text))) {
      if (!inHtmlTag(text, match.index)) return true;
    }
    return false;
  };
  const linksChangelog =
    Boolean(fullChangelogUrl) && (hasMarkdownLink(withoutCode) || hasAutolink(withoutLinks));
  const footer = footerLine && !linksChangelog ? footerLine : '';
  const finalTail = [compareLine, footer, ...keptDefinitions].filter(Boolean).join('\n\n');
  const finalSeparator = finalTail ? '\n\n' : '';
  return `${condensed}${finalSeparator}${finalTail}`;
}

/**
 * Compile release notes from the version's changelog section plus a compare link.
 * Condenses the notes when they would exceed GitHub's body limit.
 *
 * @param {Object} options
 * @param {string} options.changelog - CHANGELOG.md content
 * @param {string} options.version - Version being released
 * @param {string} [options.tag] - Tag name (default: v<version>)
 * @param {string} [options.repo] - owner/name for links
 * @param {string} [options.previousTag] - Compare base
 * @param {string} [options.webBaseUrl='https://github.com'] - Web base of the repository host
 * @param {number} [options.limit] - Body limit (default: GitHub's 125,000)
 * @returns {Object} { body, condensed, originalLength, length, compareLink, sectionFound }
 */
function compileReleaseNotes(options = {}) {
  const {
    changelog = '',
    version,
    tag = `v${plainVersion(version)}`,
    repo = '',
    previousTag = '',
    webBaseUrl = 'https://github.com',
    limit = GITHUB_RELEASE_BODY_LIMIT,
  } = options;

  // Relative changelog links are pinned to the release tag, so they resolve
  // from the repository instead of the release page URL. Both the full and
  // the condensed notes derive from this section.
  const section = absolutiseLinks(extractChangelogSection(changelog, version), {
    repo,
    ref: tag,
    webBaseUrl,
  });
  const compareLink = buildCompareLink({ repo, previousTag, tag, webBaseUrl });
  const webBase = String(webBaseUrl).replace(/\/+$/, '');
  const fullChangelogUrl = repo
    ? `${webBase}/${repo}/blob/${encodeURIComponent(tag)}/CHANGELOG.md`
    : '';

  const parts = [`## ${tag}`];
  parts.push(closeOpenFence(section) || `No changelog section found for ${plainVersion(version)}.`);
  if (compareLink) parts.push(`**Full Changelog**: ${compareLink}`);

  const original = parts.join('\n\n');
  const originalLength = original.length;
  if (originalLength <= limit) {
    return {
      body: original,
      condensed: false,
      originalLength,
      length: originalLength,
      compareLink,
      sectionFound: Boolean(section),
    };
  }

  const body = condenseReleaseNotes(original, {
    maxLength: limit,
    fullChangelogUrl: fullChangelogUrl || compareLink,
    compareLink,
  });
  return {
    body,
    condensed: true,
    originalLength,
    length: body.length,
    compareLink,
    sectionFound: Boolean(section),
  };
}

module.exports = {
  GITHUB_RELEASE_BODY_LIMIT,
  plainVersion,
  extractChangelogSection,
  buildCompareLink,
  absolutiseLinks,
  condenseReleaseNotes,
  compileReleaseNotes,
};
