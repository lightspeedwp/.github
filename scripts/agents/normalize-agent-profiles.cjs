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

const INLINE_CODE = /(`[^`\n]*`)/;
const FENCE_LINE = /^[ \t]{0,3}(`{3,}|~{3,})/;

/**
 * Rebase links outside code. Fenced blocks (``` or ~~~, closed by a fence of the
 * same character and at least the same length, or the end of the body) and
 * inline code spans hold literal text, not links, so they are copied unchanged.
 */
function adjustLinks(body, oldDirectory, newDirectory, profileRewrite) {
  if (oldDirectory === newDirectory) return body;

  const rebaseProse = (text) =>
    text
      .split(INLINE_CODE)
      .map((part, index) =>
        index % 2 === 1 ? part : adjustLinkSegment(part, oldDirectory, newDirectory, profileRewrite)
      )
      .join('');

  const output = [];
  let prose = [];
  let fence = null;

  const flushProse = () => {
    if (prose.length > 0) output.push(rebaseProse(prose.join('\n')));
    prose = [];
  };

  for (const line of body.split('\n')) {
    const opening = FENCE_LINE.exec(line);
    if (fence) {
      output.push(line);
      if (opening && opening[1][0] === fence.char && opening[1].length >= fence.length) {
        fence = null;
      }
    } else if (opening) {
      flushProse();
      output.push(line);
      fence = { char: opening[1][0], length: opening[1].length };
    } else {
      prose.push(line);
      continue;
    }
  }
  flushProse();

  // Lines were split on '\n', so rejoining preserves the original layout.
  return output.join('\n');
}

function adjustLinkSegment(body, oldDirectory, newDirectory, profileRewrite) {
  const rebaseHref = (href) => {
    if (/^(?:[A-Za-z][A-Za-z0-9+.-]*:|#|\/)/.test(href)) return href;
    const suffixIndex = href.search(/[?#]/);
    const target = suffixIndex === -1 ? href : href.slice(0, suffixIndex);
    const suffix = suffixIndex === -1 ? '' : href.slice(suffixIndex);
    let absoluteTarget = path.resolve(oldDirectory, target);
    // A link to the legacy AGENT.md must follow the migrated canonical profile.
    if (profileRewrite && absoluteTarget === path.resolve(profileRewrite.from)) {
      absoluteTarget = path.resolve(profileRewrite.to);
    }
    return `${path.relative(newDirectory, absoluteTarget).split(path.sep).join('/') || '.'}${suffix}`;
  };

  const inlineAdjusted = body.replace(
    /\]\((<[^>]*>|[^)\s]+)(\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\)/g,
    (full, rawTarget, title = '') => {
      const angled = rawTarget.startsWith('<') && rawTarget.endsWith('>');
      const href = angled ? rawTarget.slice(1, -1) : rawTarget;
      return `](${angled ? '<' : ''}${rebaseHref(href)}${angled ? '>' : ''}${title})`;
    }
  );

  return inlineAdjusted.replace(
    /^(\s*\[[^\]]+\]:\s*)(<[^>]+>|\S+)(.*)$/gm,
    (full, prefix, rawTarget, trailing = '') => {
      const angled = rawTarget.startsWith('<') && rawTarget.endsWith('>');
      const href = angled ? rawTarget.slice(1, -1) : rawTarget;
      return `${prefix}${angled ? '<' : ''}${rebaseHref(href)}${angled ? '>' : ''}${trailing}`;
    }
  );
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
    const adjustedBody = adjustLinks(parsed.body, path.dirname(legacyPath), agentsDir, {
      from: legacyPath,
      to: targetPath,
    });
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
