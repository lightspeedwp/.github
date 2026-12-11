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
      !match[2].trim()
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
  let fence = null;
  for (const line of String(text).split(/\r?\n/)) {
    fence = nextFence(fence, line);
  }
  // Keep the compare link outside the fenced block.
  return fence ? `${text}\n${fence.char.repeat(fence.length)}` : text;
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
 * Remove HTML comments while leaving fenced code untouched.
 * Comment text in a fence is literal content, not a comment.
 * @param {string} text
 * @returns {string} Text with comments removed (their newlines kept)
 */
function stripHtmlComments(text) {
  const out = [];
  let fence = null;
  let inComment = false;
  for (const line of String(text).split(/\r?\n/)) {
    // Indented code is literal: a comment marker in it is not a comment.
    if (!inComment && !fence && /^( {4,}|\t)/.test(line)) {
      out.push(line);
      continue;
    }
    let visible = '';
    let cursor = 0;
    // Cache both openers; only re-search once the cursor passes them.
    let nextComment = line.indexOf('<!--');
    let nextTick = line.indexOf('`');
    while (cursor < line.length) {
      if (inComment) {
        const end = line.indexOf('-->', cursor);
        if (end === -1) {
          break;
        }
        inComment = false;
        cursor = end + 3;
        if (nextComment !== -1 && nextComment < cursor) {
          nextComment = line.indexOf('<!--', cursor);
        }
        if (nextTick !== -1 && nextTick < cursor) {
          nextTick = line.indexOf('`', cursor);
        }
      } else if (fence) {
        // Inside a fence everything is literal, including comment markers.
        visible += line.slice(cursor);
        fence = nextFence(fence, line.slice(cursor));
        cursor = line.length;
      } else {
        // Recognise a fence opener from the original line before scanning its
        // info string for comment markers.
        const opener = !line.slice(0, cursor).trim() ? nextFence(null, line) : null;
        if (opener) {
          visible += line.slice(cursor);
          fence = opener;
          cursor = line.length;
          continue;
        }
        if (nextTick !== -1 && nextTick < cursor) {
          nextTick = line.indexOf('`', cursor);
        }
        if (nextTick !== -1 && (nextComment === -1 || nextTick < nextComment)) {
          let runLength = 0;
          while (line[nextTick + runLength] === '`') runLength++;
          const run = '`'.repeat(runLength);
          const close = line.indexOf(run, nextTick + runLength);
          if (close !== -1) {
            // Inline code span: markers inside it are literal.
            const end = close + runLength;
            visible += line.slice(cursor, end);
            cursor = end;
            if (nextComment !== -1 && nextComment < cursor) {
              nextComment = line.indexOf('<!--', cursor);
            }
            nextTick = line.indexOf('`', cursor);
            continue;
          }
        }
        if (nextComment === -1) {
          visible += line.slice(cursor);
          fence = nextFence(fence, line.slice(cursor));
          cursor = line.length;
        } else if (nextComment > 0 && isEscaped(line, nextComment)) {
          // Escaped opener: changelog prose, not a comment.
          visible += line.slice(cursor, nextComment + 4);
          cursor = nextComment + 4;
          nextComment = line.indexOf('<!--', cursor);
          if (nextTick !== -1 && nextTick < cursor) {
            nextTick = line.indexOf('`', cursor);
          }
        } else {
          visible += line.slice(cursor, nextComment);
          inComment = true;
          cursor = nextComment + 4;
          nextComment = line.indexOf('<!--', cursor);
          if (nextTick !== -1 && nextTick < cursor) {
            nextTick = line.indexOf('`', cursor);
          }
        }
      }
    }
    out.push(visible);
  }
  return out.join('\n');
}

/**
 * Content indentation of a Markdown list item, or null when the line is not one.
 * A list item's content starts after its marker and following spaces (one space
 * when the marker is followed by five or more, which starts indented code).
 * @param {string} line
 * @returns {number|null}
 */
function listItemContentIndent(line) {
  // CommonMark gives a thematic break precedence over a list item.
  if (/^ {0,3}(?:(\*[ \t]*){3,}|(-[ \t]*){3,}|(_[ \t]*){3,})$/.test(line)) return null;
  const match = line.match(/^( {0,3})([-*+]|\d+[.)])( +)\S/);
  if (!match) return null;
  const spaces = match[3].length >= 5 ? 1 : match[3].length;
  return match[1].length + match[2].length + spaces;
}

/**
 * Extract one version's section from a Keep a Changelog file.
 *
 * Matches `## [1.2.3] - 2026-01-01`, `## [1.2.3]` and `## v1.2.3`, and stops at
 * the next level-2 heading. `[Unreleased]` never matches.
 *
 * @param {string} changelog - Full CHANGELOG.md content
 * @param {string} version - Version to find (with or without a leading v)
 * @returns {string|null} Section body without the heading; null when absent
 */
function extractChangelogSection(changelog, version) {
  const wanted = plainVersion(version);
  if (!changelog || !wanted) return null;

  const sourceText = stripHtmlComments(changelog);
  const lines = sourceText.split(/\r?\n/);
  const section = [];
  let found = false;
  let fence = null; // { char, length } of the open fenced block
  // Content indents of the open list items. A heading indented at least this
  // far belongs to a list item instead of ending the section.
  const listIndents = [];

  for (const line of lines) {
    const inFence = Boolean(fence);
    fence = nextFence(fence, line);
    // Opening, inside or closing a fence: not block structure.
    const fenced = inFence || Boolean(fence);
    if (!inFence && line.trim()) {
      const leading = line.match(/^ */)[0].length;
      const itemIndent = listItemContentIndent(line);
      // A non-blank line less indented than an item's content ends that item.
      while (listIndents.length && listIndents[listIndents.length - 1] > leading) {
        listIndents.pop();
      }
      if (itemIndent !== null) {
        listIndents.push(itemIndent);
      }
    }
    // Headings inside a fenced block are content, not section boundaries.
    // ATX headings allow up to three leading spaces.
    const heading = !fenced && /^ {0,3}##(?:\s|$)/.test(line);
    // A heading nested in a list item is that item's content, not a boundary.
    const nested =
      heading &&
      listIndents.length > 0 &&
      line.match(/^ */)[0].length >= listIndents[listIndents.length - 1];
    // Any level-2 heading ends the section, including "## Contributors" and "## Reference".
    if (found && heading && !nested) break;
    if (heading) {
      if (found && nested) {
        // A heading inside a list item is content of the release section.
        section.push(line);
        continue;
      }
      const bracketed = line.match(/^ {0,3}##\s+\[([^\]]+)\]/);
      const bare = bracketed ? null : line.match(/^ {0,3}##\s+(v?\d[^\s]*)/);
      if (bracketed || bare) {
        const label = plainVersion(bracketed ? bracketed[1] : bare[1]);
        if (label === wanted) {
          found = true;
        }
      }
      continue;
    }
    if (found) section.push(line);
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
  const needed = [...used]
    .filter((label) => definitions.has(label))
    .map((label) => definitions.get(label));
  return needed.length ? `${section}\n\n${needed.join('\n')}` : section;
}

/**
 * Reference-link definitions in Markdown, ignoring fenced examples.
 * The first definition of a label wins.
 * @param {string} text
 * @returns {Map<string, string>}
 */
function referenceDefinitions(text) {
  const definitions = new Map();
  const lines = String(text).split(/\r?\n/);
  let fence = null;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    fence = nextFence(fence, line);
    if (fence) continue;
    const match = line.match(/^ {0,3}\[([^\]]+)\]:\s*(.*)$/);
    if (!match) continue;
    const label = match[1].toLowerCase();
    let destination = match[2].trim();
    if (!destination) {
      // A wrapped definition puts the destination on the next line.
      const next = lines[index + 1] || '';
      if (/^\s+\S/.test(next)) {
        destination = next.trim();
        index += 1;
      }
    }
    if (destination && !definitions.has(label)) {
      definitions.set(label, `[${match[1]}]: ${destination}`);
    }
  }
  return definitions;
}

/**
 * Reference labels a Markdown text points at, scanned forward only.
 * @param {string} text
 * @returns {Set<string>} Lower-case labels
 */
function referenceLabels(text) {
  const labels = new Set();
  let index = 0;
  while ((index = text.indexOf('[', index)) !== -1) {
    const close = text.indexOf(']', index + 1);
    if (close === -1) break;
    const label = text.slice(index + 1, close);
    let ref = label;
    let next = close + 1;
    if (text[next] === '[') {
      const refClose = text.indexOf(']', next + 1);
      if (refClose !== -1) {
        ref = text.slice(next + 1, refClose) || label;
        next = refClose + 1;
      }
    }
    labels.add(ref.toLowerCase());
    index = next;
  }
  return labels;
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
  const to = encodeURIComponent(tag);
  return previousTag
    ? `${base}/compare/${encodeURIComponent(previousTag)}...${to}`
    : `${base}/compare/${to}`;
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
 * so a destination is never truncated.
 * @param {string} text
 * @param {number} max
 * @returns {string}
 */
function cutMarkdown(text, max) {
  const value = String(text);
  if (value.length <= max) return value;
  const cut = safeCut(value, max);
  const links = [];
  // Inline [label](destination) and reference [label][ref] links.
  const pattern = /\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)|\[([^\]]*)\]\[[^\]]*\]/g;
  for (const match of value.matchAll(pattern)) {
    links.push({
      start: match.index,
      end: match.index + match[0].length,
      label: match[1] !== undefined ? match[1] : match[2],
    });
  }
  for (const link of links) {
    if (link.start >= cut || link.end <= cut) continue;
    // The cut falls inside this link.
    if (link.end <= max) {
      // The complete link fits: keep it and stop after it.
      return value.slice(0, link.end);
    }
    // Too long to keep: keep the readable label, never part of the destination.
    const head = value.slice(0, link.start);
    const room = max - head.length;
    if (room <= 0) return head;
    return `${head}${link.label.slice(0, safeCut(link.label, room))}`;
  }
  return value.slice(0, cut);
}

/**
 * Shorten one line to a maximum length, marking the cut with an ellipsis.
 * @param {string} line
 * @param {number} max
 * @returns {string}
 */
function shorten(line, max) {
  if (line.length <= max) return line;
  return `${cutMarkdown(line, max - 1).trimEnd()}…`;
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
  let fence = null;
  let listIndents = [];

  for (const line of String(body).split(/\r?\n/)) {
    if (!line.trim()) continue;
    const before = fence;
    fence = nextFence(fence, line);
    // Fenced examples are code, not headings or items (opening, inside or closing).
    if (before || fence) continue;
    // Classify the original line, so indented code is not structure.
    const heading = line.match(/^ {0,3}#{2,4}\s/);
    // Ordered items (1. Enable the setting) are list items too.
    const item = line.match(/^( *)(?:[-*+]|\d+[.)])\s+/);
    const trimmed = line.trim();
    if (heading) {
      kept.push(trimmed);
      listIndents = [];
    } else if (item) {
      const indent = item[1].length;
      // A deeply indented item is nested only under a shallower one.
      if (indent < 4 || listIndents.some((seen) => seen < indent)) {
        // Keep the list indentation so a qualifier stays under its parent.
        kept.push(`${item[1]}${shorten(trimmed, CONDENSED_ITEM_LENGTH)}`);
        listIndents.push(indent);
      }
    } else if (trimmed.startsWith('**Full Changelog**') || /^https?:\/\//.test(trimmed)) {
      kept.push(trimmed);
    }
    // Anything else is continuation text or prose: dropped.
  }

  // The compare link and the changelog footer are built here, outside the
  // truncatable content, so the published notes always keep them.
  const compareLine = compareLink ? `**Full Changelog**: ${compareLink}` : '';
  const footer =
    fullChangelogUrl && !kept.some((line) => line.includes(fullChangelogUrl))
      ? `Full changelog: ${fullChangelogUrl}`
      : '';
  const items = kept.filter((line) => line !== compareLine && line !== footer);
  // Definitions used by retained entries stay with them (they are dropped above).
  const definitions = referenceDefinitions(body);
  const keptLabels = referenceLabels(items.join('\n'));
  const keptDefinitions = [...keptLabels]
    .filter((label) => definitions.has(label))
    .map((label) => definitions.get(label));
  const tail = [compareLine, footer, ...keptDefinitions].filter(Boolean).join('\n\n');
  const separator = tail ? '\n\n' : '';

  const marker = '\n\n[Notes truncated: see the full changelog for every entry.]';
  let condensed = items.join('\n');
  if (condensed.length + separator.length + tail.length > maxLength) {
    if (marker.length + separator.length + tail.length > maxLength) {
      throw new Error(
        `The compare link and changelog footer need ${marker.length + separator.length + tail.length} characters, more than the ${maxLength} limit.`
      );
    }
    const budget = maxLength - separator.length - tail.length - marker.length;
    condensed = `${cutMarkdown(condensed, budget).trimEnd()}${marker}`;
  }
  return `${condensed}${separator}${tail}`;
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

  const section = extractChangelogSection(changelog, version);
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
  condenseReleaseNotes,
  compileReleaseNotes,
};
