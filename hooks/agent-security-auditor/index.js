#!/usr/bin/env node
/**
 * Agent Security Auditor Hook
 *
 * Scans an agent's `.json`, `.md`, `.js`, `.yaml`, `.yml` and `.env` files for
 * likely hardcoded credentials and unsafe patterns. Confirmed credential
 * assignments (quoted OR unquoted) are reported as errors and block.
 * A file may opt out with the directive `SKIP:agent-security-auditor`; skips
 * are surfaced as warnings so bypasses remain auditable.
 *
 * @module hooks/agent-security-auditor
 */

const fs = require('fs');
const path = require('path');

const SCANNABLE_EXT = new Set(['.json', '.md', '.js', '.yaml', '.yml']);
const SKIP_DIRECTIVE = 'SKIP:agent-security-auditor';

// Exact fake values used by repository test fixtures and documented negative
// examples. Near-miss values are deliberately not exempted.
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
// Prefixes that mark a value as an obvious placeholder (matched at start).
const PLACEHOLDER_PREFIX_RE = /^(?:your[-_]|example|placeholder|changeme|change-me)/i;
// Whole-value placeholder tokens.
const PLACEHOLDER_RE =
  /^(?:xxx+|redacted|none|null|true|false|test|dummy|sample|todo|tbd|\.\.\.|\*+)$/i;

/**
 * Decide whether an assigned value looks like a real hardcoded secret.
 * @param {string} rawValue captured value (may be quoted)
 * @param {{allowRuntimeReferences?: boolean}} options Whether unquoted JavaScript property references are safe.
 * @returns {boolean}
 */
function isLikelySecret(rawValue, options = {}) {
  const captured = rawValue.trim();
  const value = captured.replace(/^['"]|['"]$/g, '').trim();
  if (value.length < 8) return false;
  if (SAFE_VALUE_RE.test(value)) return false;
  // Only unquoted JavaScript property expressions are runtime references. A
  // quoted string, YAML scalar or .env value with the same text remains a literal.
  const quoted = /^(?:'[^']*'|"[^"]*")$/.test(captured);
  if (
    !quoted &&
    options.allowRuntimeReferences &&
    /^(?:appCredentials|credentials|config|options|params|context|self|tokens)\.[A-Za-z_$][\w$]*[;,)\]}]*$/i.test(
      captured
    )
  ) {
    return false;
  }
  if (FIXTURE_VALUES.has(value)) return false;
  if (PLACEHOLDER_PREFIX_RE.test(value)) return false;
  if (PLACEHOLDER_RE.test(value)) return false;
  if (value.includes('example') || value.includes('YOUR_')) return false;
  // Pure UPPER_SNAKE_CASE tokens are env-var-name references, not secrets.
  if (/^[A-Z][A-Z0-9_]+$/.test(value)) return false;
  return true;
}

function isScannable(file) {
  const base = path.basename(file);
  if (base === '.env' || base.startsWith('.env.')) return true;
  return SCANNABLE_EXT.has(path.extname(file));
}

function getAllFiles(target) {
  if (fs.statSync(target).isFile()) return [target];

  const out = [];
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    if (entry.name === '.git') continue;
    const full = path.join(target, entry.name);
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
 * Precompute line offsets and Markdown fenced-code state in one pass.
 * @param {string} content
 * @returns {{lineStarts: number[], fencedLines: boolean[]}}
 */
function getMarkdownFenceContext(content) {
  const lineStarts = [];
  const fencedLines = [];
  let lineStart = 0;
  let openFence = null;

  for (const line of content.split('\n')) {
    lineStarts.push(lineStart);
    const match = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (match) {
      const marker = match[1];
      const character = marker[0];
      const length = marker.length;
      const remainder = match[2];

      if (!openFence) {
        if (character !== '`' || !remainder.includes('`')) {
          openFence = { character, length };
        }
      } else if (
        character === openFence.character &&
        length >= openFence.length &&
        remainder.trim() === ''
      ) {
        openFence = null;
      }
    }
    fencedLines.push(openFence !== null);
    lineStart += line.length + 1;
  }

  return { lineStarts, fencedLines };
}

/**
 * @param {string} targetPath Path to an agent (or any) directory.
 * @returns {{valid: boolean, errors: string[], warnings: string[]}}
 */
function validate(targetPath) {
  const errors = [];
  const warnings = [];

  const files = getAllFiles(targetPath).filter(isScannable);
  const displayRoot = fs.statSync(targetPath).isFile() ? path.dirname(targetPath) : targetPath;

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(displayRoot, file);

    if (content.includes(SKIP_DIRECTIVE)) {
      warnings.push(`Security audit skipped via directive in ${rel}`);
      continue;
    }

    const extension = path.extname(file);
    const { lineStarts, fencedLines } = getMarkdownFenceContext(content);
    let lineIndex = 0;
    for (const m of content.matchAll(ASSIGN_RE)) {
      while (lineIndex + 1 < lineStarts.length && m.index >= lineStarts[lineIndex + 1]) {
        lineIndex += 1;
      }
      const value = m.groups && m.groups.val ? m.groups.val : '';
      const allowRuntimeReferences =
        extension === '.js' || (extension === '.md' && fencedLines[lineIndex]);
      if (isLikelySecret(value, { allowRuntimeReferences })) {
        errors.push(`Hardcoded credential in ${rel}:${lineIndex + 1}`);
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
