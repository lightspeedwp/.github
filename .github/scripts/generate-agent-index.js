#!/usr/bin/env node

/**
 * Agent Index Generator
 * Generates searchable agent index from all .agent.md specification files
 * Outputs to docs/AGENT-INDEX.md
 */

import fs from 'fs';
import path from 'path';
import * as YAML from 'js-yaml';
import { fileURLToPath, pathToFileURL } from 'url';
import { isRootRelativeImplementation } from './implementation-path.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const REPO_ROOT = path.join(__dirname, '../../');
const OUTPUT_FILE = path.join(__dirname, '../../docs/AGENT-INDEX.md');
const AGENT_LOCATIONS = [path.join(REPO_ROOT, 'agents'), path.join(REPO_ROOT, '.github/agents')];

// Category metadata
const CATEGORY_INFO = {
  configuration: { icon: '⚙️', description: 'Configuration and setup agents' },
  analysis: { icon: '🔍', description: 'Analysis and research agents' },
  integration: { icon: '🔗', description: 'Integration and API agents' },
  planning: { icon: '📋', description: 'Planning and roadmap agents' },
  governance: { icon: '📋', description: 'Governance and process agents' },
  automation: { icon: '⚡', description: 'Automation and workflow agents' },
  tooling: { icon: '🛠️', description: 'Development tools and utilities' },
  mode: { icon: '🎯', description: 'Operational modes and frameworks' },
};

function getCategoryInfo(category) {
  return Object.hasOwn(CATEGORY_INFO, category)
    ? CATEGORY_INFO[category]
    : { icon: '📦', description: category };
}

// Parse YAML frontmatter
function parseFrontmatter(content) {
  const normalised = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  const match = normalised.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  if (!match) return null;

  try {
    return YAML.load(match[1]);
  } catch (error) {
    console.error(`Error parsing frontmatter: ${error.message}`);
    return null;
  }
}

/**
 * Normalise a repository-relative path for Markdown links on every platform.
 * @param {string} value Path to normalise.
 * @returns {string} POSIX-style path.
 */
function toPosixPath(value) {
  return value.replace(/\\/g, '/');
}

// Parse agent spec file
function parseAgentSpec(filePath, repoRoot) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    const frontmatter = parseFrontmatter(content);

    if (!frontmatter) {
      console.warn(`Invalid frontmatter in ${filePath}`);
      return null;
    }

    // Extract first paragraph of content after frontmatter, using the same
    // BOM/CRLF/delimiter rules as parseFrontmatter so a description-less spec
    // still yields a summary.
    const normalised = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
    const contentMatch = normalised.match(
      /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n+([\s\S]*?)(?:\r?\n##|$)/
    );
    const summary = contentMatch ? contentMatch[1].trim().split(/\r?\n/)[0] : '';

    // Calculate relative path from repo root for correct linking
    const relPath = toPosixPath(path.relative(repoRoot, filePath));

    return {
      name: frontmatter.name || path.basename(filePath, '.agent.md'),
      description: frontmatter.description || summary || '',
      file: path.basename(filePath),
      path: relPath,
      category: frontmatter.category || 'unknown',
      status: frontmatter.status || 'active',
      version: frontmatter.version || '1.0.0',
      implementation: frontmatter.implementation || null,
      tags: frontmatter.tags || [],
      created_date: frontmatter.created_date || '',
      last_updated: frontmatter.last_updated || '',
      author: frontmatter.author || 'Unknown',
      language: frontmatter.language || 'en',
    };
  } catch (error) {
    console.error(`Error parsing ${filePath}: ${error.message}`);
    return null;
  }
}

// Collect all agent specs
function collectAgentSpecs() {
  const specs = [];

  const visitedDirectories = new Set();
  const canonicalRoot = fs.realpathSync.native(REPO_ROOT);

  // Find all .agent.md files
  function walkDir(dir) {
    if (!fs.existsSync(dir)) {
      return;
    }

    try {
      // A symlinked root would let the walk read specs from outside the
      // repository; keep every descended directory inside the repo.
      if (fs.lstatSync(dir).isSymbolicLink()) return;
      const canonicalDir = fs.realpathSync.native(dir);
      if (canonicalDir !== canonicalRoot && !canonicalDir.startsWith(canonicalRoot + path.sep)) {
        return;
      }
      if (visitedDirectories.has(canonicalDir)) return;
      visitedDirectories.add(canonicalDir);
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      // A consolidated agent folder keeps its spec in AGENT.md alone (GIT-2623).
      // Index AGENT.md only when no real *.agent.md sits beside it, so folders
      // that still carry both files are not listed twice - and a symlinked or
      // directory entry the walk skips does not hide the AGENT.md.
      const hasAgentSpec = entries.some(
        (entry) => entry.isFile() && !entry.isSymbolicLink() && entry.name.endsWith('.agent.md')
      );

      for (const entry of entries) {
        const entryPath = path.join(dir, entry.name);
        if (entry.isSymbolicLink()) {
          try {
            fs.statSync(entryPath);
          } catch (error) {
            console.warn(`Error inspecting ${entryPath}: ${error.message}`);
          }
          continue;
        }

        if (entry.isDirectory()) {
          walkDir(entryPath);
        } else if (
          entry.isFile() &&
          (entry.name.endsWith('.agent.md') || (entry.name === 'AGENT.md' && !hasAgentSpec))
        ) {
          const spec = parseAgentSpec(entryPath, REPO_ROOT);
          if (spec) {
            specs.push(spec);
          }
        }
      }
    } catch (error) {
      console.warn(`Error reading directory ${dir}: ${error.message}`);
    }
  }

  // Search all agent locations
  for (const location of AGENT_LOCATIONS) {
    walkDir(location);
  }

  // Also search plugins directories (handle glob-like pattern)
  const pluginsDir = path.join(REPO_ROOT, 'plugins');
  if (fs.existsSync(pluginsDir)) {
    const pluginEntries = fs.readdirSync(pluginsDir, { withFileTypes: true });
    for (const entry of pluginEntries) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      const agentsPath = path.join(pluginsDir, entry.name, 'agents');
      walkDir(agentsPath);
    }
  }

  return dedupeFallbackSpecs(specs).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Drop a folder's fallback AGENT.md when another folder already publishes a
 * spec for the same agent name (ADR Generator).
 *
 * The AGENT.md fallback exists for consolidated agents that have no
 * *.agent.md beside them; it must not list an agent a second time.
 *
 * @param {Array<{name: string, path: string}>} specs
 * @returns {Array} Specs without the duplicate fallbacks
 */
function dedupeFallbackSpecs(specs) {
  // Names are compared like reference labels: trimmed and case-insensitive.
  const key = (name) =>
    String(name || '')
      .trim()
      .toLowerCase();
  const explicitNames = new Set(
    specs.filter((spec) => path.basename(spec.path) !== 'AGENT.md').map((spec) => key(spec.name))
  );
  return specs.filter(
    (spec) => path.basename(spec.path) !== 'AGENT.md' || !explicitNames.has(key(spec.name))
  );
}

// Build the implementation link for the Discovery section.
//
// `spec.path` and repo-root-relative `spec.implementation` values (anything
// containing a `/`, e.g. `agents/changelog-agent/`) are both relative to the
// repository root, so joining the implementation onto the spec's directory
// double-prefixes the path (`agents/agents/...`). Only bare names keep the
// legacy spec-directory-relative join.
function buildImplementationLink(spec) {
  const raw = String(spec.implementation);
  // The result is a link target, not a filesystem path, so use POSIX
  // operations and forward slashes on every platform (`spec.path` comes from
  // `path.relative`, which emits backslashes on Windows).
  // The root-relative rule is shared with the validator (implementation-path.js).
  // A bare name keeps this generator's legacy meaning: relative to the spec's folder.
  const specDir = path.posix.dirname(spec.path.split(path.sep).join('/'));
  const joined = isRootRelativeImplementation(raw)
    ? path.posix.normalize(raw)
    : path.posix.join(specDir, raw);
  // path.normalize keeps one trailing slash; strip it so the template below
  // emits exactly one. (`agents/X/` must not become `agents/X//`.)
  const implPath = joined.replace(/\/+$/, '');
  const display = raw.endsWith('/') ? raw : `${raw}/`;
  return `[\`${display}\`](../${implPath}/)`;
}

function escapeTableCell(value) {
  return String(value)
    .replace(/\s*[\r\n]+\s*/g, ' ')
    .trim()
    .replace(/\|/g, '\\|');
}

function countCategories(specs) {
  const categories = Object.create(null);
  for (const spec of specs) {
    categories[spec.category] = (categories[spec.category] || 0) + 1;
  }
  return categories;
}

// Generate markdown index
// The date the index was first created. Regeneration keeps it; only last_updated moves.
function existingCreatedDate() {
  try {
    // Read only the opening front matter, so a matching line in the body is ignored.
    const front = fs
      .readFileSync(OUTPUT_FILE, 'utf8')
      .match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
    if (!front) return null;
    const match = front[1].match(/^created_date:\s*['"]?(\d{4}-\d{2}-\d{2})['"]?\s*$/m);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function generateIndex(specs) {
  const today = new Date().toISOString().split('T')[0];
  const created = existingCreatedDate() || today;
  let markdown = `---
file_type: documentation
title: Agent Index
description: Searchable index of all agent specifications
created_date: ${created}
last_updated: ${today}
author: Agent Index Generator
language: en
status: active
---

# Agent Index

Complete searchable index of all ${specs.length} agent specifications in the LightSpeed \`.github\` control plane.

**Generated**: ${today}

## Quick Stats

| Metric | Count |
| --- | --- |
| Total Agents | ${specs.length} |
| Active Agents | ${specs.filter((s) => s.status === 'active').length} |
| Draft Agents | ${specs.filter((s) => s.status === 'draft').length} |
| Deprecated Agents | ${specs.filter((s) => s.status === 'deprecated').length} |

## Agents by Category

`;

  // Group by category
  const byCategory = Object.create(null);
  for (const spec of specs) {
    const cat = spec.category || 'unknown';
    if (!byCategory[cat]) {
      byCategory[cat] = [];
    }
    byCategory[cat].push(spec);
  }

  // Generate category sections
  for (const [category, agents] of Object.entries(byCategory)) {
    const catInfo = getCategoryInfo(category);
    markdown += `\n### ${catInfo.icon} ${category.charAt(0).toUpperCase() + category.slice(1)}\n\n`;
    markdown += `${catInfo.description}\n\n`;

    markdown += `| Agent | Status | Version | Tags |\n`;
    markdown += `| --- | --- | --- | --- |\n`;

    for (const agent of agents) {
      const statusBadge =
        agent.status === 'active'
          ? '✅ Active'
          : agent.status === 'draft'
            ? '📝 Draft'
            : '🚫 Deprecated';
      const tags = agent.tags.length > 0 ? agent.tags.map((t) => `\`${t}\``).join(', ') : '—';
      const specLink = `[${escapeTableCell(agent.name)}](../${agent.path})`;

      markdown += `| ${specLink} | ${statusBadge} | ${agent.version} | ${tags} |\n`;
    }

    markdown += '\n';
  }

  // Add all agents section
  markdown += `\n## All Agents (Alphabetical)\n\n`;

  markdown += `| Agent | Category | Status | Version | Updated |\n`;
  markdown += `| --- | --- | --- | --- | --- |\n`;

  for (const spec of specs) {
    const statusBadge = spec.status === 'active' ? '✅' : spec.status === 'draft' ? '📝' : '🚫';
    const specLink = `[${escapeTableCell(spec.name)}](../${spec.path})`;
    const catInfo = getCategoryInfo(spec.category);

    markdown += `| ${specLink} | ${catInfo.icon} ${spec.category} | ${statusBadge} ${spec.status} | ${spec.version} | ${spec.last_updated} |\n`;
  }

  // Add discovery section
  markdown += `\n## Discovery\n\n`;
  markdown += `### By Implementation Status\n\n`;
  markdown += `**With Implementation Directory** (${specs.filter((s) => s.implementation).length})\n\n`;

  for (const spec of specs.filter((s) => s.implementation)) {
    markdown += `- [${spec.name}](../${spec.path}) → ${buildImplementationLink(spec)}\n`;
  }

  markdown += `\n**Specification-Only** (${specs.filter((s) => !s.implementation).length})\n\n`;

  for (const spec of specs.filter((s) => !s.implementation)) {
    markdown += `- [${spec.name}](../${spec.path}) — ${spec.description}\n`;
  }

  // Add tags section
  const allTags = new Set();
  for (const spec of specs) {
    for (const tag of spec.tags) {
      allTags.add(tag);
    }
  }

  if (allTags.size > 0) {
    markdown += `\n## Agents by Tag\n\n`;

    for (const tag of Array.from(allTags).sort()) {
      const tagged = specs.filter((s) => s.tags.includes(tag));
      markdown += `### \`${tag}\`\n\n`;

      for (const spec of tagged) {
        markdown += `- [${spec.name}](../${spec.path})\n`;
      }

      markdown += '\n';
    }
  }

  // Add author section
  const byAuthor = {};
  for (const spec of specs) {
    const author = spec.author || 'Unknown';
    if (!byAuthor[author]) {
      byAuthor[author] = [];
    }
    byAuthor[author].push(spec);
  }

  markdown += `\n## Agents by Author\n\n`;
  for (const [author, agents] of Object.entries(byAuthor).sort()) {
    markdown += `### ${author} (${agents.length})\n\n`;
    for (const agent of agents) {
      markdown += `- [${agent.name}](../${agent.path}) — ${agent.description}\n`;
    }
    markdown += '\n';
  }

  // Add footer
  markdown += `\n---\n\n`;
  markdown += `## Related Documentation\n\n`;
  markdown += `- [Agent Developer Guide](./AGENT-DEVELOPER-GUIDE.md)\n`;
  markdown += `- [Agent Specification Audit - Phase 3 Results](../.github/reports/audit/AGENT-SPECS-PHASE3-RESULTS.md)\n`;
  markdown += `- [CONTRIBUTING.md](../CONTRIBUTING.md)\n\n`;
  markdown += `**Generated**: ${new Date().toISOString()}\n`;
  markdown += `**Total Agents**: ${specs.length}\n`;

  return markdown;
}

// Lines that legitimately change on every run (timestamps). The --check mode
// and the idempotency test ignore exactly these lines; everything else must
// be byte-identical between runs.
const STAMP_PATTERNS = [
  /^(created_date|last_updated):/,
  /^\*\*Generated\*\*:/,
  /^Complete searchable index/,
];

function stripStamps(markdown) {
  return markdown
    .split('\n')
    .filter((line) => !STAMP_PATTERNS.some((re) => re.test(line)))
    .join('\n');
}

// Main execution
function main() {
  const check = process.argv.includes('--check');
  console.log('Generating agent index...');

  const specs = collectAgentSpecs();
  console.log(`Found ${specs.length} agent specifications`);

  const markdown = generateIndex(specs);

  if (check) {
    const current = fs.existsSync(OUTPUT_FILE) ? fs.readFileSync(OUTPUT_FILE, 'utf8') : null;
    if (current === null || stripStamps(current) !== stripStamps(markdown)) {
      console.error('agent index drifted from generated output');
      process.exit(1);
    }
    console.log('✅ Agent index is current (ignoring date stamps).');
    return 0;
  }

  // Ensure directory exists
  const outputDir = path.dirname(OUTPUT_FILE);
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  // Write output
  fs.writeFileSync(OUTPUT_FILE, markdown, 'utf8');
  console.log(`✅ Agent index generated: ${OUTPUT_FILE}`);

  // Print summary
  console.log('\n📊 Agent Index Summary:');
  console.log(`   Total agents: ${specs.length}`);
  console.log(`   Active: ${specs.filter((s) => s.status === 'active').length}`);
  console.log(`   Draft: ${specs.filter((s) => s.status === 'draft').length}`);
  console.log(`   Deprecated: ${specs.filter((s) => s.status === 'deprecated').length}`);

  const categories = countCategories(specs);
  console.log('\n📂 By Category:');
  for (const [cat, count] of Object.entries(categories).sort()) {
    console.log(`   ${cat}: ${count}`);
  }

  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main());
}

export {
  buildImplementationLink,
  parseAgentSpec,
  generateIndex,
  toPosixPath,
  countCategories,
  dedupeFallbackSpecs,
};
