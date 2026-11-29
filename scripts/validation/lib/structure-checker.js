#!/usr/bin/env node

/**
 * Canonical root-profile inventory for the Phase 4 report.
 *
 * Profile validation uses the canonical agent-spec-validator. Implementation
 * folders are optional, so checkAllAgents() records one entry per root profile
 * instead of imposing the legacy seven-component folder template. checkAgent()
 * remains available for explicit folder audits.
 */

import fs from 'fs';
import { createRequire } from 'module';
import path from 'path';
import PackageJsonValidator from './package-json-validator.js';

const moduleRequire = createRequire(import.meta.url);
const { validate: validateAgentProfile } = moduleRequire('../../../hooks/agent-spec-validator');
const yaml = moduleRequire('js-yaml');
const { splitFrontmatter } = moduleRequire('./skills-spec.js');

/**
 * Read a root profile's YAML `name`, or undefined when it is missing or unreadable.
 * Parse problems are reported by the profile validator, so they are ignored here.
 */
function readProfileName(profilePath) {
  try {
    const split = splitFrontmatter(fs.readFileSync(profilePath, 'utf8'));
    const data = split ? yaml.load(split.frontmatter, { schema: yaml.JSON_SCHEMA }) : null;
    return typeof data?.name === 'string' && data.name.trim() !== '' ? data.name : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Required components for agent structure (7-item template)
 */
const REQUIRED_COMPONENTS = {
  // Issue #3464 adopts the open AGENTS.md format for an agent's working
  // instructions and retires the bespoke AGENT.md. The legacy name is still
  // accepted, with a warning, until each agent folder has been migrated. The
  // org-wide Copilot definition is a separate root `agents/<name>.agent.md`.
  'AGENTS.md': {
    type: 'file',
    description: 'Agent working instructions',
    legacyNames: ['AGENT.md'],
  },
  'CHANGELOG.md': { type: 'file', description: 'Version history' },
  'package.json': { type: 'file', description: 'Dependencies and scripts' },
  'README.md': { type: 'file', description: 'Documentation' },
  skills: { type: 'directory', description: 'Agent-specific skills' },
  // `.jest.config.cjs` discovers both folder names, and AGENTS.md allows either (GIT-2307).
  tests: { type: 'directory', description: 'Test suite', alternateNames: ['__tests__'] },
  config: { type: 'directory', description: 'Configuration files' },
};

/**
 * Whether a path exists and is the kind of entry a component requires.
 * @param {string} candidate - Absolute path to test
 * @param {'file' | 'directory'} type - Required entry type
 * @returns {boolean} True when the path exists with that type
 */
function hasRequiredType(candidate, type) {
  const stats = fs.statSync(candidate, { throwIfNoEntry: false });
  if (!stats) return false;
  return type === 'directory' ? stats.isDirectory() : stats.isFile();
}

class StructureChecker {
  constructor(options = {}) {
    this.rootDir = options.rootDir || process.cwd();
    this.agentsDir = path.join(this.rootDir, 'agents');
    this.results = {
      total: 0,
      conformant: 0,
      nonConformant: 0,
      byAgent: [],
    };
  }

  /**
   * Check a single agent's folder structure
   */
  checkAgent(agentPath) {
    const agentName = path.basename(agentPath);
    const missing = [];
    const present = [];
    const issues = [];

    // Check each required component
    for (const [component, info] of Object.entries(REQUIRED_COMPONENTS)) {
      let componentPath = path.join(agentPath, component);
      let legacyName = null;
      // Judge each path by type, not just existence: a directory named `AGENTS.md` or a file
      // named `tests` must not hide a valid fallback.
      if (!hasRequiredType(componentPath, info.type) && info.legacyNames) {
        legacyName = info.legacyNames.find((name) =>
          hasRequiredType(path.join(agentPath, name), info.type)
        );
        if (legacyName) componentPath = path.join(agentPath, legacyName);
      }
      // An alternate name is equally valid, so it counts as present with no warning.
      if (!hasRequiredType(componentPath, info.type) && info.alternateNames) {
        const alternate = info.alternateNames.find((name) =>
          hasRequiredType(path.join(agentPath, name), info.type)
        );
        if (alternate) componentPath = path.join(agentPath, alternate);
      }
      const exists = hasRequiredType(componentPath, info.type);

      if (!exists) {
        missing.push({
          component,
          type: info.type,
          description: info.description,
        });
      } else {
        present.push(component);

        // Validate file-specific requirements
        // Push whatever issues each validator found, regardless of its own
        // `valid` flag (which only reflects error-severity issues) - warning-only
        // results were previously dropped here and never surfaced to the caller.
        if (component === 'package.json') {
          const validation = this.validatePackageJson(componentPath);
          issues.push(...validation.issues);
        } else if (component === 'CHANGELOG.md') {
          const validation = this.validateChangelog(componentPath);
          issues.push(...validation.issues);
        } else if (component === 'AGENTS.md') {
          if (legacyName) {
            issues.push({
              component: legacyName,
              severity: 'warning',
              message: `${legacyName} is the legacy name; #3464 adopts AGENTS.md. Rename it when this agent is migrated`,
            });
          }
          const validation = this.validateAgentMd(componentPath, legacyName !== null);
          issues.push(...validation.issues);
        } else if (component === 'config') {
          const validation = this.validateConfigDir(componentPath);
          issues.push(...validation.issues);
        }
      }
    }

    // Warnings are surfaced in `issues` for reporting but do not gate conformance -
    // phase-4-structure-audit.js already treats error/warning severities differently
    // downstream ("Fix validation errors before component is considered conformant").
    const isConformant =
      missing.length === 0 && issues.filter((issue) => issue.severity === 'error').length === 0;

    return {
      agent: agentName,
      path: agentPath,
      conformant: isConformant,
      present,
      missing,
      issues,
      componentCount: present.length,
      maxComponents: Object.keys(REQUIRED_COMPONENTS).length,
    };
  }

  /**
   * Validate package.json requirements
   */
  validatePackageJson(packageJsonPath) {
    const validator = new PackageJsonValidator({ rootDir: this.rootDir });
    const result = validator.validate(packageJsonPath);
    const issues = [...result.errors, ...result.warnings].map((issue) => ({
      component: 'package.json',
      field: issue.field,
      severity: issue.severity,
      message: issue.message,
    }));

    return {
      valid: result.valid,
      issues,
    };
  }

  /**
   * Validate CHANGELOG.md format
   */
  validateChangelog(changelogPath) {
    const issues = [];

    try {
      const content = fs.readFileSync(changelogPath, 'utf-8');

      if (content.length < 100) {
        issues.push({
          component: 'CHANGELOG.md',
          severity: 'warning',
          message: 'CHANGELOG appears too short (<100 chars)',
        });
      }

      if (!content.includes('##') || !content.includes('Added')) {
        issues.push({
          component: 'CHANGELOG.md',
          severity: 'warning',
          message: 'CHANGELOG should use "## [version]" and "### Added" sections',
        });
      }
    } catch (error) {
      issues.push({
        component: 'CHANGELOG.md',
        severity: 'error',
        message: `Cannot read: ${error.message}`,
      });
    }

    return {
      valid: issues.filter((i) => i.severity === 'error').length === 0,
      issues,
    };
  }

  /**
   * Validate an agent's instructions file.
   *
   * AGENTS.md is free-form, so only the legacy AGENT.md is checked for the
   * sections its old template recommended.
   * @param {string} agentMdPath - Path of AGENTS.md, or of the legacy AGENT.md
   * @param {boolean} [legacy] - Whether the file is the legacy AGENT.md
   */
  validateAgentMd(agentMdPath, legacy = false) {
    const issues = [];
    const name = path.basename(agentMdPath);

    try {
      const content = fs.readFileSync(agentMdPath, 'utf-8');

      if (legacy) {
        if (content.length < 200) {
          issues.push({
            component: name,
            severity: 'warning',
            message: `${name} appears incomplete (<200 chars)`,
          });
        }

        const requiredSections = ['Description', 'Capabilities', 'Skills'];
        for (const section of requiredSections) {
          if (!content.includes(section)) {
            issues.push({
              component: name,
              severity: 'warning',
              message: `Missing recommended section: ${section}`,
            });
          }
        }
      }
    } catch (error) {
      issues.push({
        component: name,
        severity: 'error',
        message: `Cannot read: ${error.message}`,
      });
    }

    return {
      valid: issues.filter((i) => i.severity === 'error').length === 0,
      issues,
    };
  }

  /**
   * Validate config/ directory structure
   */
  validateConfigDir(configDirPath) {
    const issues = [];

    try {
      const files = fs.readdirSync(configDirPath);

      const hasDefaultJson = files.includes('default.json');
      const hasEnvExample = files.includes('.env.example');

      if (!hasDefaultJson) {
        issues.push({
          component: 'config',
          severity: 'warning',
          message: 'Missing config/default.json',
        });
      }

      if (!hasEnvExample) {
        issues.push({
          component: 'config',
          severity: 'warning',
          message: 'Missing config/.env.example',
        });
      }
    } catch (error) {
      issues.push({
        component: 'config',
        severity: 'error',
        message: `Cannot read: ${error.message}`,
      });
    }

    return {
      valid: issues.filter((i) => i.severity === 'error').length === 0,
      issues,
    };
  }

  /**
   * Check all agents in the agents/ directory
   */
  checkAllAgents() {
    if (!fs.existsSync(this.agentsDir)) {
      console.error(`Agents directory not found: ${this.agentsDir}`);
      return this.results;
    }

    const profiles = fs
      .readdirSync(this.agentsDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.agent.md'))
      .map((entry) => entry.name)
      .sort();

    // Unique YAML names across the root set, matching validate-agents.js.
    const idsByName = new Map();
    for (const profile of profiles) {
      const name = readProfileName(path.join(this.agentsDir, profile));
      if (name === undefined) continue;
      const ids = idsByName.get(name) || [];
      ids.push(profile.replace(/\.agent\.md$/, ''));
      idsByName.set(name, ids);
    }

    for (const profile of profiles) {
      const profilePath = path.join(this.agentsDir, profile);
      const validation = validateAgentProfile(profilePath);
      const agentId = profile.replace(/\.agent\.md$/, '');
      const name = readProfileName(profilePath);
      const sharedWith = name === undefined ? [] : (idsByName.get(name) || []).filter((id) => id !== agentId);
      if (sharedWith.length > 0) {
        validation.valid = false;
        validation.errors.push(
          `Duplicate canonical YAML name ${JSON.stringify(name)} is also used by ${sharedWith.sort().join(', ')}. ` +
            'Fix: give every root agents/*.agent.md profile a unique YAML name.'
        );
      }
      const result = {
        agent: profile.replace(/\.agent\.md$/, ''),
        path: profilePath,
        conformant: validation.valid,
        present: ['canonical profile'],
        missing: [],
        issues: [
          ...validation.errors.map((message) => ({
            component: profile,
            severity: 'error',
            message,
          })),
          ...validation.warnings.map((message) => ({
            component: profile,
            severity: 'warning',
            message,
          })),
        ],
        componentCount: 1,
        maxComponents: 1,
      };
      this.results.byAgent.push(result);
      this.results.total++;
      if (result.conformant) {
        this.results.conformant++;
      } else {
        this.results.nonConformant++;
      }
    }

    return this.results;
  }

  /**
   * Generate summary report
   */
  generateSummary() {
    const total = this.results.total;
    const conformant = this.results.conformant;
    const nonConformant = this.results.nonConformant;
    const conformancePercentage = total > 0 ? Math.round((conformant / total) * 100) : 0;

    return {
      timestamp: new Date().toISOString(),
      summary: {
        total,
        conformant,
        nonConformant,
        conformancePercentage,
      },
      details: this.results.byAgent,
    };
  }
}

export default StructureChecker;
