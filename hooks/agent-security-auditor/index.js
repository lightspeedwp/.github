#!/usr/bin/env node
/**
 * Agent Security Auditor Hook
 *
 * Scans an agent's text/config files for likely hardcoded credentials and
 * unsafe patterns. Confirmed credential assignments (quoted OR unquoted, in
 * Markdown, JSON, YAML, JS, and .env files) are reported as errors and block.
 * A file may opt out with the directive `SKIP:agent-security-auditor`; skips
 * are surfaced as warnings so bypasses remain auditable.
 *
 * @module hooks/agent-security-auditor
 */

const fs = require('fs');
const path = require('path');
const { parse } = require('@babel/parser');

const SCANNABLE_EXT = new Set(['.json', '.md', '.js', '.yaml', '.yml']);
const SKIP_DIRECTIVE = 'SKIP:agent-security-auditor';

// Keys whose assigned values are treated as credentials.
const SECRET_KEY =
  '(?:password|passwd|pwd|api[_-]?key|secret[_-]?key|access[_-]?key|aws_secret_access_key|auth[_-]?token|client[_-]?secret|private[_-]?key|secret|token)';
// key <:|=> value, where value is single/double quoted or an unquoted scalar.
const ASSIGN_RE = new RegExp(
  `${SECRET_KEY}["']?\\s*[:=]\\s*(?<val>'[^']+'|"[^"]+"|[^\\s#'"]+)`,
  'gi'
);

const SOFT_PATTERNS = [
  { name: 'Bearer token', regex: /bearer\s+[A-Za-z0-9._-]{16,}/gi },
  { name: 'Private key block', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
];

// Values that are references or placeholders, not real secrets.
const SAFE_VALUE_RE =
  /^(?:\$\{|\$\{\{|<|secrets\.|env\.|process\.env|os\.environ|vault:|process\.|import\.meta)/i;
// Exact fake values used by repository test fixtures and documented negative
// examples. Near-miss values (for example a suffixed token) stay eligible for
// scanning; broad prefixes would wrongly exempt them.
const FIXTURE_VALUES = new Set([
  'test-token-12345',
  'valid_key_pem_format',
  'gh_test_token',
  'secret123',
  'FAKE_TOKEN_1234567890abcdef',
  'secret-key-123',
  'my-secret',
  'my-secret\\n✅',
]);
// Prefixes that mark a value as an obvious placeholder (matched at start).
const PLACEHOLDER_PREFIX_RE = /^(?:your[-_]|example|placeholder|changeme|change-me)/i;
// Whole-value placeholder tokens.
const PLACEHOLDER_RE =
  /^(?:xxx+|redacted|none|null|true|false|test|dummy|sample|todo|tbd|\.\.\.|\*+|my-secret|valid_key_pem_format)$/i;
// Decoration markers used in documentation examples (checks, crosses, bullets,
// emoji). Deliberately excludes ASCII punctuation so symbol-only credentials
// such as alternating '!' and '@' are still detected.
const DECORATION_ONLY_RE =
  /^[\s\u2022\u25cb\u25cf\u2705\u2714\u2716\u274c\u26a0\u{1f300}-\u{1faff}]*$/u;
// Variation selectors (U+FE0F) are combining marks; strip them before the
// character-class test so the regex stays lint-clean.
const VARIATION_SELECTOR_RE = /\ufe0f/gu;

/**
 * Whether one logical line is a reference/placeholder/example (not secret material).
 * @param {string} line
 * @returns {boolean}
 */
function isExemptLine(line) {
  if (SAFE_VALUE_RE.test(line)) return true;
  if (FIXTURE_VALUES.has(line)) return true;
  if (PLACEHOLDER_PREFIX_RE.test(line)) return true;
  if (PLACEHOLDER_RE.test(line)) return true;
  if (line.includes('example') || line.includes('YOUR_')) return true;
  // Pure UPPER_SNAKE_CASE tokens are env-var-name references, not secrets.
  if (/^[A-Z][A-Z0-9_]+$/.test(line)) return true;
  return false;
}

/**
 * Decide whether an assigned value looks like a real hardcoded secret.
 * @param {string} rawValue captured value (may be quoted)
 * @returns {boolean}
 */
function isLikelySecret(rawValue) {
  const value = rawValue.replace(/^['"]|['"]$/g, '').trim();
  // Apply the minimum length to the complete value, not to escaped fragments.
  if (value.length < 8) return false;
  // Escaped line breaks continue documentation examples inside JS strings.
  // Decide over the WHOLE value: it is a placeholder only when every line is,
  // so a real secret appended after an escape cannot hide behind a placeholder line.
  const fragments = value.split(/\\[nr]/).map((line) => line.trim());
  // Decoration markers are exempt only as fragments of an escaped documentation
  // example (e.g. a check mark after an escaped line break). A value made
  // entirely of emoji must stay eligible for detection.
  const isDocumentationExample = fragments.length > 1;
  return fragments.some(
    (line) =>
      !isExemptLine(line) &&
      !(isDocumentationExample && DECORATION_ONLY_RE.test(line.replace(VARIATION_SELECTOR_RE, '')))
  );
}

function isScannable(file) {
  const base = path.basename(file);
  if (base === '.env' || base.startsWith('.env.')) return true;
  return SCANNABLE_EXT.has(path.extname(file));
}

function getAllFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...getAllFiles(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

function lineOf(content, index) {
  return content.slice(0, index).split('\n').length;
}

/**
 * Return source ranges for real, non-computed JavaScript member expressions.
 * Parsing failures produce no exemptions so credential scanning fails closed.
 * @param {string} content JavaScript source.
 * @returns {Array<[number, number]>} Start/end offsets.
 */
function javascriptMemberExpressionRanges(content) {
  const ranges = [];
  let ast;
  try {
    ast = parse(content, { sourceType: 'unambiguous', plugins: ['jsx'] });
  } catch {
    return ranges;
  }

  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (
      (node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression') &&
      !node.computed &&
      typeof node.start === 'number' &&
      typeof node.end === 'number'
    ) {
      const source = content.slice(node.start, node.end);
      if (/^[a-z_$][\w$]*(?:\.[a-z_$][\w$]*)+$/i.test(source)) {
        ranges.push([node.start, node.end]);
      }
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === 'loc' || key === 'start' || key === 'end') continue;
      visit(value);
    }
  };

  visit(ast);
  return ranges;
}

/**
 * Return absolute source ranges for JavaScript fenced blocks in Markdown.
 * @param {string} content Markdown source.
 * @returns {Array<[number, number]>} Content start/end offsets.
 */
function markdownJavaScriptFenceRanges(content) {
  const ranges = [];
  let offset = 0;
  let openFence = null;

  for (const line of content.split('\n')) {
    const lineEnd = offset + line.length;
    const match = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (!openFence && match) {
      const marker = match[1];
      const remainder = match[2];
      const language = remainder.trim().split(/\s+/, 1)[0].toLowerCase();
      if (marker[0] !== '`' || !remainder.includes('`')) {
        openFence = {
          character: marker[0],
          length: marker.length,
          start: lineEnd + 1,
          collect: language === 'js' || language === 'javascript',
        };
      }
    } else if (openFence && match) {
      const marker = match[1];
      if (
        marker[0] === openFence.character &&
        marker.length >= openFence.length &&
        match[2].trim() === ''
      ) {
        if (openFence.collect) ranges.push([openFence.start, offset]);
        openFence = null;
      }
    }
    offset = lineEnd + 1;
  }

  if (openFence && openFence.collect) ranges.push([openFence.start, content.length]);
  return ranges;
}

/**
 * @param {string} targetPath Path to a file or directory to audit.
 * @returns {{valid: boolean, errors: string[], warnings: string[]}}
 */
function validate(targetPath) {
  const errors = [];
  const warnings = [];

  const isFile = fs.statSync(targetPath).isFile();
  const files = (isFile ? [targetPath] : getAllFiles(targetPath)).filter(isScannable);

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = isFile ? path.basename(file) : path.relative(targetPath, file);

    if (content.includes(SKIP_DIRECTIVE)) {
      warnings.push(`Security audit skipped via directive in ${rel}`);
      continue;
    }

    const isJavaScript = path.extname(file) === '.js' && !path.basename(file).startsWith('.env.');
    const memberRanges = isJavaScript ? javascriptMemberExpressionRanges(content) : [];
    if (path.extname(file) === '.md') {
      for (const [start, end] of markdownJavaScriptFenceRanges(content)) {
        const blockRanges = javascriptMemberExpressionRanges(content.slice(start, end));
        for (const [localStart, localEnd] of blockRanges) {
          memberRanges.push([start + localStart, start + localEnd]);
        }
      }
    }
    for (const m of content.matchAll(ASSIGN_RE)) {
      const value = m.groups && m.groups.val ? m.groups.val : '';
      const expression = value.replace(/[;,)}\]]+$/, '');
      const valueStart = m.index + m[0].length - value.length;
      const valueEnd = valueStart + expression.length;
      // Only a parsed member expression at this exact source range is a runtime reference.
      if (memberRanges.some(([start, end]) => start === valueStart && end === valueEnd)) {
        continue;
      }
      if (isLikelySecret(value)) {
        errors.push(`Hardcoded credential in ${rel}:${lineOf(content, m.index)}`);
      }
    }
    for (const { name, regex } of SOFT_PATTERNS) {
      for (const m of content.matchAll(regex)) {
        errors.push(`${name} in ${rel}:${lineOf(content, m.index)}`);
      }
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

module.exports = {
  name: 'agent-security-auditor',
  description: 'Scans agent files for hardcoded secrets and unsafe patterns',
  validate,
  isLikelySecret,
  javascriptMemberExpressionRanges,
  markdownJavaScriptFenceRanges,
};

if (require.main === module) {
  const target = process.argv[2] || process.cwd();
  const result = validate(target);
  for (const w of result.warnings) console.warn(`⚠️  ${w}`);
  if (result.valid) {
    console.log(`✅ agent-security-auditor: no hardcoded secrets in ${target}`);
    process.exit(0);
  }
  console.error(`❌ agent-security-auditor: ${target}`);
  for (const e of result.errors) console.error(`- ${e}`);
  process.exit(1);
}
