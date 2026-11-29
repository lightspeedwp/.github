#!/usr/bin/env node

/**
 * Normalise canonical root agent profiles and migrate legacy folder AGENT.md
 * entry files without moving their implementation folders.
 */

const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const yaml = require('js-yaml');
const {
  PERMISSION_VALUES,
  STATUS_VALUES,
  SUBAGENT_FIELDS,
} = require('../validation/lib/skills-spec.js');

const ALLOWED_DOMAINS = new Set([
  'wp-core',
  'block-theme',
  'plugin-hardening',
  'perf',
  'a11y',
  'i18n',
  'security',
  'headless',
  'generic',
  'governance',
  'awesome-copilot',
  'lightspeed',
]);

const REPO_ROOT = path.resolve(__dirname, '../..');
const DEFAULT_DATE = '2026-11-27';

function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return { data: null, body: content, match: null, repaired: false };
  const source = match[1];
  let repaired = false;
  let data;
  try {
    data = yaml.load(source) || {};
  } catch {
    const repairedSource = source
      .replace(/("(?:[^"\\]|\\.)*")'/g, '$1')
      .replace(/^(\s*tags):-\s*(.*)$/gm, '$1:\n  - $2');
    repaired = repairedSource !== source;
    try {
      data = yaml.load(repairedSource) || {};
    } catch (error) {
      return { data: null, body: content, match, error: error.message, repaired };
    }
  }
  return { data, body: content.slice(match[0].length), match, repaired };
}

function firstHeading(body) {
  const match = body.match(/^#\s+(.+)$/m);
  return match ? match[1].trim() : '';
}

function normaliseDate(value) {
  if (value === undefined || value === null) return DEFAULT_DATE;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return undefined;
    return value.toISOString().slice(0, 10);
  }
  if (typeof value !== 'string') return undefined;

  const match = value.match(
    /^(\d{4}-\d{2}-\d{2})(?:[Tt ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:[Zz]|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)?$/
  );
  if (!match) return undefined;

  const date = match[1];
  const calendarDate = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(calendarDate.getTime()) || calendarDate.toISOString().slice(0, 10) !== date) {
    return undefined;
  }
  return date;
}

function normaliseTools(value) {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((tool) => tool.trim())
      .filter(Boolean);
  }
  return undefined;
}

function maskCharacters(characters, start, end) {
  for (let index = start; index < end; index++) {
    if (characters[index] !== '\r' && characters[index] !== '\n') characters[index] = ' ';
  }
}

function maskInlineCode(body, characters, start, end) {
  let index = start;
  while (index < end) {
    if (body[index] === '\\') {
      index += 2;
      continue;
    }
    if (body[index] !== '`') {
      index++;
      continue;
    }

    const openingEnd = index + 1;
    let runEnd = openingEnd;
    while (runEnd < end && body[runEnd] === '`') runEnd++;
    const runLength = runEnd - index;
    let cursor = runEnd;
    let closingEnd = -1;

    while (cursor < end) {
      const closingStart = body.indexOf('`', cursor);
      if (closingStart === -1 || closingStart >= end) break;
      let tickEnd = closingStart + 1;
      while (tickEnd < end && body[tickEnd] === '`') tickEnd++;
      if (tickEnd - closingStart === runLength) {
        closingEnd = tickEnd;
        break;
      }
      cursor = tickEnd;
    }

    if (closingEnd === -1) {
      index = runEnd;
      continue;
    }
    maskCharacters(characters, index, closingEnd);
    index = closingEnd;
  }
}

function maskCodeRanges(body) {
  const characters = body.split('');
  let fence = null;
  let segmentStart = 0;
  let lineStart = 0;

  while (lineStart < body.length) {
    let contentEnd = lineStart;
    while (contentEnd < body.length && body[contentEnd] !== '\r' && body[contentEnd] !== '\n') {
      contentEnd++;
    }
    let lineEnd = contentEnd;
    if (body[lineEnd] === '\r' && body[lineEnd + 1] === '\n') lineEnd += 2;
    else if (body[lineEnd] === '\r' || body[lineEnd] === '\n') lineEnd++;

    const line = body.slice(lineStart, contentEnd);
    if (fence) {
      const closing = line.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
      if (closing && closing[1][0] === fence.character && closing[1].length >= fence.length) {
        maskCharacters(characters, fence.start, lineEnd);
        segmentStart = lineEnd;
        fence = null;
      }
    } else {
      const opening = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
      if (opening && (opening[1][0] !== '`' || !opening[2].includes('`'))) {
        maskInlineCode(body, characters, segmentStart, lineStart);
        fence = {
          start: lineStart,
          character: opening[1][0],
          length: opening[1].length,
        };
      }
    }
    lineStart = lineEnd;
  }

  if (fence) {
    maskCharacters(characters, fence.start, body.length);
    segmentStart = body.length;
  }
  maskInlineCode(body, characters, segmentStart, body.length);
  return characters.join('');
}

function adjustLinks(body, oldDirectory, newDirectory) {
  if (oldDirectory === newDirectory) return body;

  const legacySelfPath = path.resolve(oldDirectory, 'AGENT.md');
  const canonicalSelfPath = path.resolve(newDirectory, `${path.basename(oldDirectory)}.agent.md`);
  const rebaseHref = (href) => {
    if (/^(?:[A-Za-z][A-Za-z0-9+.-]*:|#|\/)/.test(href)) return href;
    const suffixIndex = href.search(/[?#]/);
    const target = suffixIndex === -1 ? href : href.slice(0, suffixIndex);
    const suffix = suffixIndex === -1 ? '' : href.slice(suffixIndex);
    const sourceTarget = path.resolve(oldDirectory, target);
    const absoluteTarget = sourceTarget === legacySelfPath ? canonicalSelfPath : sourceTarget;
    return `${path.relative(newDirectory, absoluteTarget).split(path.sep).join('/') || '.'}${suffix}`;
  };

  const maskedBody = maskCodeRanges(body);
  const replacements = [];
  const replaceTarget = (rawTarget, offset, targetOffset) => {
    const angled = rawTarget.startsWith('<') && rawTarget.endsWith('>');
    const href = angled ? rawTarget.slice(1, -1) : rawTarget;
    const replacement = `${angled ? '<' : ''}${rebaseHref(href)}${angled ? '>' : ''}`;
    if (replacement !== rawTarget) {
      replacements.push({
        start: offset + targetOffset,
        end: offset + targetOffset + rawTarget.length,
        value: replacement,
      });
    }
  };

  body.replace(
    /\]\((<[^>]*>|[^)\s]+)(\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\)/g,
    (full, rawTarget, _title = '', offset) => {
      if (maskedBody[offset] !== ']' || maskedBody[offset + 1] !== '(') return full;
      replaceTarget(rawTarget, offset, 2);
      return full;
    }
  );
  body.replace(
    /^(\s*\[[^\]]+\]:\s*)(<[^>]+>|\S+)(.*)$/gm,
    (full, prefix, rawTarget, _trailing = '', offset) => {
      const targetOffset = offset + prefix.length;
      if (maskedBody[targetOffset] === ' ') return full;
      replaceTarget(rawTarget, offset, prefix.length);
      return full;
    }
  );

  for (const replacement of replacements.sort((left, right) => right.start - left.start)) {
    body = `${body.slice(0, replacement.start)}${replacement.value}${body.slice(replacement.end)}`;
  }
  return body;
}

function normaliseProfile({ data, body, slug, legacyDirectory }) {
  const errors = [];
  const next = { ...data };
  const rawName = typeof next.name === 'string' ? next.name.trim() : '';
  const name = rawName.includes(':') ? slug : rawName || slug;
  const description = typeof next.description === 'string' ? next.description.trim() : '';

  if (!name) errors.push(`${slug}: name is required`);
  if (!description) errors.push(`${slug}: description is required`);

  const metadata =
    next.metadata && typeof next.metadata === 'object' && !Array.isArray(next.metadata)
      ? { ...next.metadata }
      : {};

  for (const [key, value] of Object.entries(next)) {
    if (SUBAGENT_FIELDS.includes(key) || key === 'metadata') continue;
    metadata[key] = typeof value === 'string' ? value : JSON.stringify(value);
    delete next[key];
  }

  if (next.domain !== undefined && !ALLOWED_DOMAINS.has(next.domain)) {
    metadata.original_domain = String(next.domain);
    next.domain = 'generic';
  }

  if (next.status !== undefined && !STATUS_VALUES.includes(next.status)) {
    metadata.original_status = String(next.status);
    next.status = 'draft';
  }

  if (Object.hasOwn(next, 'created_date')) {
    const createdDate = normaliseDate(next.created_date);
    if (createdDate) next.created_date = createdDate;
    else {
      errors.push(`${slug}: created_date is not a valid calendar date`);
      delete next.created_date;
    }
  }

  if (Array.isArray(next.tags) && next.tags.length > 8) {
    metadata.extra_tags = JSON.stringify(next.tags.slice(8));
    next.tags = next.tags.slice(0, 8);
  }

  if (Array.isArray(next.permissions)) {
    const allowed = next.permissions.filter((permission) => PERMISSION_VALUES.includes(permission));
    const extra = next.permissions.filter((permission) => !PERMISSION_VALUES.includes(permission));
    if (extra.length > 0) metadata.extra_permissions = JSON.stringify(extra);
    next.permissions = allowed;
  }

  for (const [key, value] of Object.entries(metadata)) {
    if (typeof value !== 'string') metadata[key] = JSON.stringify(value);
  }

  if (Object.keys(metadata).length > 0) next.metadata = metadata;
  else delete next.metadata;

  next.name = name;
  next.description = description;
  next.file_type = 'agent';
  next.title =
    typeof next.title === 'string' && next.title.trim() && next.title.trim() !== 'AGENT'
      ? next.title.trim()
      : firstHeading(body) || name;
  const lastUpdated = normaliseDate(next.last_updated);
  if (lastUpdated) next.last_updated = lastUpdated;
  else {
    errors.push(`${slug}: last_updated is not a valid calendar date`);
    delete next.last_updated;
  }

  const tools = normaliseTools(next.tools);
  if (tools) next.tools = tools;
  else delete next.tools;

  if (legacyDirectory) next.implementation = `agents/${legacyDirectory}/`;

  return { data: next, body, errors };
}

function serialiseProfile(data, body) {
  const frontmatter = yaml.dump(data, { lineWidth: 120, noRefs: true, quotingType: "'" }).trimEnd();
  return `---\n${frontmatter}\n---\n\n${body.trimStart()}`;
}

function collectChanges(repoRoot = REPO_ROOT) {
  const agentsDir = path.join(repoRoot, 'agents');
  const changes = [];
  const errors = [];

  for (const entry of fs.readdirSync(agentsDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.agent.md')) continue;
    const filePath = path.join(agentsDir, entry.name);
    const content = fs.readFileSync(filePath, 'utf8');
    const parsed = parseFrontmatter(content);
    if (!parsed.data) {
      errors.push(`${entry.name}: ${parsed.error || 'missing or invalid frontmatter'}`);
      continue;
    }
    const slug = entry.name.replace(/\.agent\.md$/, '');
    const normalised = normaliseProfile({ ...parsed, slug });
    errors.push(...normalised.errors);
    if (normalised.errors.length > 0) continue;
    if (parsed.repaired || !isDeepStrictEqual(normalised.data, parsed.data)) {
      const output = serialiseProfile(normalised.data, parsed.body);
      changes.push({ type: 'update', filePath, output });
    }
  }

  for (const entry of fs.readdirSync(agentsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const legacyPath = path.join(agentsDir, entry.name, 'AGENT.md');
    if (!fs.existsSync(legacyPath)) continue;
    const targetPath = path.join(agentsDir, `${entry.name}.agent.md`);
    if (fs.existsSync(targetPath)) {
      errors.push(`${entry.name}: canonical profile already exists`);
      continue;
    }
    const content = fs.readFileSync(legacyPath, 'utf8');
    const parsed = parseFrontmatter(content);
    if (!parsed.data) {
      errors.push(`${entry.name}/AGENT.md: ${parsed.error || 'missing or invalid frontmatter'}`);
      continue;
    }
    const normalised = normaliseProfile({
      ...parsed,
      slug: entry.name,
      legacyDirectory: entry.name,
    });
    errors.push(...normalised.errors);
    if (normalised.errors.length > 0) continue;
    const adjustedBody = adjustLinks(parsed.body, path.dirname(legacyPath), agentsDir);
    const output = serialiseProfile(normalised.data, adjustedBody);
    changes.push({ type: 'migrate', filePath: targetPath, legacyPath, output });
  }

  return { changes, errors };
}

function applyChanges(changes) {
  for (const change of changes) {
    fs.mkdirSync(path.dirname(change.filePath), { recursive: true });
    fs.writeFileSync(change.filePath, change.output);
    if (change.type === 'migrate') fs.unlinkSync(change.legacyPath);
  }
}

function main(args) {
  const write = args.includes('--write');
  const unknown = args.filter((arg) => arg !== '--write');
  if (unknown.length > 0) {
    console.error('Usage: node scripts/agents/normalize-agent-profiles.cjs [--write]');
    return 2;
  }
  const { changes, errors } = collectChanges();
  if (errors.length > 0) {
    for (const error of errors) console.error(`ERROR ${error}`);
    return 1;
  }
  if (write) applyChanges(changes);
  console.log(`${write ? 'Updated' : 'Would update'} ${changes.length} agent profile(s).`);
  for (const change of changes) {
    console.log(`${change.type}: ${path.relative(REPO_ROOT, change.filePath)}`);
  }
  return changes.length > 0 && !write ? 1 : 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { collectChanges, normaliseProfile, adjustLinks, applyChanges };
