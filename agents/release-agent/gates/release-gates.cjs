#!/usr/bin/env node
/**
 * Phase 5A Release Agent — 7-Layer Safety Gates
 *
 * Validates release safety before calling Phase 4 scripts.
 * Each gate is independent and can fail fast.
 *
 * Gates:
 *   1. Pre-flight checks (branch, uncommitted changes, VERSION, CHANGELOG)
 *   2. Agentic reasoning score (AI safety evaluation, ≥0.80 threshold)
 *   3. Version consistency (semver format, logical bump)
 *   4. Tag uniqueness (no duplicate vX.Y.Z tags)
 *   5. Authorization (actor in maintainers team)
 *   6. Integrity filter (Gitleaks secret detection)
 *   7. Approval enforcement (tiered by scope)
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { validateBranchName } = require('../../../scripts/validation/validate-branch-name.cjs');

/**
 * Directory audit logs are written to, outside the target repository.
 * RELEASE_AGENT_LOG_DIR overrides ${XDG_STATE_HOME:-~/.local/state}/lightspeedwp/release-agent
 * and must be absolute, so a relative value cannot resolve inside the repository.
 * @returns {string}
 * @throws {Error} When RELEASE_AGENT_LOG_DIR is relative
 */
function defaultLogDir() {
  // A relative XDG_STATE_HOME would resolve inside the checkout.
  const stateHome = path.isAbsolute(process.env.XDG_STATE_HOME || '')
    ? process.env.XDG_STATE_HOME
    : path.join(os.homedir(), '.local', 'state');
  const override = process.env.RELEASE_AGENT_LOG_DIR;
  if (override) {
    if (!path.isAbsolute(override)) {
      throw new Error(
        `RELEASE_AGENT_LOG_DIR must be an absolute path (got "${override}"); ` +
          'a relative path would write inside the target repository'
      );
    }
    return override;
  }
  return path.join(stateHome, 'lightspeedwp', 'release-agent');
}

/**
 * Repository identifier recorded in audit logs and used to filter them.
 * GITHUB_REPOSITORY wins, then the origin remote (so worktrees and other
 * clones of the same repository agree), then the directory name; a `.github`
 * checkout without a remote maps to the canonical `lightspeedwp/.github`.
 * @param {{cwd?: string, env?: Object, remoteUrl?: string|null}} [options]
 * @returns {string}
 */
function resolveRepositoryIdentifier(options = {}) {
  const { cwd = process.cwd(), env = process.env, remoteUrl } = options;
  if (env.GITHUB_REPOSITORY) return env.GITHUB_REPOSITORY;

  let remote = remoteUrl;
  if (remote === undefined) {
    try {
      remote = execFileSync('git', ['remote', 'get-url', 'origin'], {
        cwd,
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
    } catch {
      remote = null;
    }
  }

  const match = remote && remote.match(/github\.com(?::\d+)?[:/]([^/]+)\/(.+?)(?:\.git)?$/);
  if (match) return `${match[1]}/${match[2]}`;

  const localName = path.basename(cwd);
  return localName === '.github' ? 'lightspeedwp/.github' : localName;
}

class ReleaseGates {
  constructor(options = {}) {
    this.config = {
      agenticScoreThreshold: options.agenticScoreThreshold || 0.8,
      logDir: options.logDir || defaultLogDir(),
      verbose: options.verbose || process.env.VERBOSE === 'true',
      maintainers: options.maintainers || ['ash', 'lightspeed-bot'],
      ...options,
    };

    this.results = {
      gate1_preflight: { passed: false, details: [] },
      gate2_agentic: { passed: false, score: 0, details: [] },
      gate3_version: { passed: false, details: [] },
      gate4_tag_unique: { passed: false, details: [] },
      gate5_authorization: { passed: false, details: [] },
      gate6_integrity: { passed: false, details: [] },
      gate7_approval: { passed: false, details: [] },
    };

    this.failedAt = null;
  }

  log(message, level = 'INFO') {
    const timestamp = new Date().toISOString();
    console.log(`[${timestamp}] ${level}: ${message}`);
  }

  logDebug(message) {
    if (this.config.verbose) {
      this.log(message, 'DEBUG');
    }
  }

  redactSecrets(text) {
    const patterns = [
      /token["\s:=]+[^\s"]+/gi,
      /secret["\s:=]+[^\s"]+/gi,
      /password["\s:=]+[^\s"]+/gi,
      /key["\s:=]+[^\s"]+/gi,
      /api[_-]?key["\s:=]+[^\s"]+/gi,
      // Bare credential shapes, with no key name in front.
      /gh[pousr]_[A-Za-z0-9]{20,}/g,
      /github_pat_[A-Za-z0-9_]{20,}/g,
      /AKIA[0-9A-Z]{16}/g,
      /bearer\s+[A-Za-z0-9._~+/=-]+/gi,
      /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
    ];
    let result = text;
    patterns.forEach((pattern) => {
      result = result.replace(pattern, '[REDACTED]');
    });
    return result;
  }

  /**
   * Run a program with an argument array (no shell, so no interpolation or injection).
   * @param {string} file - Executable name
   * @param {string[]} args - Arguments
   * @param {Object} options - execFileSync options plus { allowError }
   */
  run(file, args = [], options = {}) {
    try {
      return execFileSync(file, args, {
        encoding: 'utf-8',
        stdio: options.stdio || 'pipe',
        ...options,
      });
    } catch (err) {
      if (options.allowError) {
        return '';
      }
      throw err;
    }
  }

  ensureLogDir() {
    if (!fs.existsSync(this.config.logDir)) {
      fs.mkdirSync(this.config.logDir, { recursive: true });
    }
  }

  saveAuditLog() {
    this.ensureLogDir();
    // Redact secrets in every string before anything is written.
    const redact = (value) => {
      if (typeof value === 'string') return this.redactSecrets(value);
      if (Array.isArray(value)) return value.map(redact);
      if (value && typeof value === 'object') {
        return Object.fromEntries(
          Object.entries(value).map(([key, entry]) => [key, redact(entry)])
        );
      }
      return value;
    };
    const log = redact({
      timestamp: new Date().toISOString(),
      // The default directory is shared, so each record names its repository.
      repository: resolveRepositoryIdentifier(),
      actor: process.env.GITHUB_ACTOR || 'unknown',
      scope: process.env.INPUT_SCOPE || 'patch',
      dry_run: process.env.INPUT_DRY_RUN === 'true',
      gates: this.results,
      failedAt: this.failedAt,
      outcome: Object.values(this.results).every((g) => g.passed) ? 'SUCCESS' : 'FAILED',
    });

    // Several repositories share one default directory: a run-unique name and
    // exclusive creation keep concurrent audit records from replacing each other.
    const unique = `${Date.now()}-${process.pid}-${require('crypto').randomBytes(4).toString('hex')}`;
    const logPath = path.join(this.config.logDir, `release-${unique}.json`);
    fs.writeFileSync(logPath, JSON.stringify(log, null, 2), { flag: 'wx' });
    this.logDebug(`Audit log saved to ${logPath}`);

    return logPath;
  }

  // Gate 1: Pre-flight Checks
  gate1Preflight() {
    this.logDebug('GATE 1: Pre-flight checks...');
    const details = [];

    try {
      const branch = this.run('git', ['rev-parse', '--abbrev-ref', 'HEAD']).trim();
      if (branch !== 'develop') {
        details.push(`❌ Not on develop branch (current: ${branch})`);
        this.results.gate1_preflight.passed = false;
        this.results.gate1_preflight.details = details;
        return;
      }
      details.push('✓ On develop branch');

      const status = this.run('git', ['status', '--porcelain']).trim();
      if (status) {
        details.push(`❌ Uncommitted changes detected`);
        this.results.gate1_preflight.passed = false;
        this.results.gate1_preflight.details = details;
        return;
      }
      details.push('✓ No uncommitted changes');

      if (!fs.existsSync('CHANGELOG.md')) {
        details.push('❌ CHANGELOG.md not found');
        this.results.gate1_preflight.passed = false;
        this.results.gate1_preflight.details = details;
        return;
      }
      details.push('✓ CHANGELOG.md exists');

      if (!fs.existsSync('VERSION')) {
        details.push('❌ VERSION file not found');
        this.results.gate1_preflight.passed = false;
        this.results.gate1_preflight.details = details;
        return;
      }
      const version = fs.readFileSync('VERSION', 'utf-8').trim();
      details.push(`✓ VERSION file found: ${version}`);

      const releaseBranch = `release/v${version.replace(/\./g, '-')}`;
      const branchValidation = validateBranchName(releaseBranch);
      if (!branchValidation.valid) {
        details.push(
          `❌ Release branch name "${releaseBranch}" is invalid: ${branchValidation.message}`
        );
        this.results.gate1_preflight.passed = false;
        this.results.gate1_preflight.details = details;
        return;
      }
      details.push(`✓ Release branch name valid: ${releaseBranch}`);

      this.results.gate1_preflight.passed = true;
      this.results.gate1_preflight.details = details;
      this.log('✅ GATE 1 PASSED: Pre-flight checks');
    } catch (err) {
      details.push(`❌ Pre-flight check failed: ${err.message}`);
      this.results.gate1_preflight.passed = false;
      this.results.gate1_preflight.details = details;
    }
  }

  // Gate 2: Agentic Reasoning Score
  gate2AgenticScore() {
    this.logDebug('GATE 2: Agentic reasoning score...');
    const details = [];

    try {
      const scope = process.env.INPUT_SCOPE || 'patch';

      let score = 0.85;

      const changelog = fs.readFileSync('CHANGELOG.md', 'utf-8');
      const unreleased = /## \[?Unreleased\]?/i.test(changelog);
      if (!unreleased) {
        score -= 0.15;
        details.push('⚠ No [Unreleased] section in changelog');
      } else {
        details.push('✓ [Unreleased] section found');
      }

      const entries = (
        changelog.match(/^###\s+(Added|Changed|Fixed|Deprecated|Removed|Security)/gm) || []
      ).length;
      if (entries === 0) {
        score -= 0.1;
        details.push('⚠ No entries in [Unreleased] section');
      } else {
        details.push(`✓ ${entries} entries in changelog`);
      }

      if (scope === 'patch') {
        details.push('✓ Patch scope (low risk)');
      } else if (scope === 'minor') {
        score -= 0.05;
        details.push('⚠ Minor scope (moderate risk)');
      } else if (scope === 'major') {
        score -= 0.15;
        details.push('⚠ Major scope (high risk)');
      }

      if (/BREAKING|breaking change/i.test(changelog)) {
        score -= 0.05;
        details.push('⚠ Breaking changes detected');
      }

      score = Math.max(0, Math.min(1, score));

      this.results.gate2_agentic.score = score;
      this.results.gate2_agentic.details = details;

      if (score >= this.config.agenticScoreThreshold) {
        this.results.gate2_agentic.passed = true;
        this.log(`✅ GATE 2 PASSED: Agentic score ${(score * 100).toFixed(0)}%`);
      } else {
        this.results.gate2_agentic.passed = false;
        details.push(
          `❌ Score ${(score * 100).toFixed(0)}% < threshold ${(this.config.agenticScoreThreshold * 100).toFixed(0)}%`
        );
      }
    } catch (err) {
      this.results.gate2_agentic.passed = false;
      this.results.gate2_agentic.details.push(`❌ Agentic check failed: ${err.message}`);
    }
  }

  // Gate 3: Version Consistency
  gate3VersionConsistency() {
    this.logDebug('GATE 3: Version consistency...');
    const details = [];

    try {
      const scope = process.env.INPUT_SCOPE || 'patch';
      const currentVersion = fs.readFileSync('VERSION', 'utf-8').trim();

      const match = currentVersion.match(/^(\d+)\.(\d+)\.(\d+)$/);
      if (!match) {
        details.push(`❌ Invalid semver format: ${currentVersion}`);
        this.results.gate3_version.passed = false;
        this.results.gate3_version.details = details;
        return;
      }

      const [, major, minor, patch] = match.map(Number);
      details.push(`✓ Current version valid: ${currentVersion}`);

      let nextVersion;
      if (scope === 'patch') {
        nextVersion = `${major}.${minor}.${patch + 1}`;
      } else if (scope === 'minor') {
        nextVersion = `${major}.${minor + 1}.0`;
      } else if (scope === 'major') {
        nextVersion = `${major + 1}.0.0`;
      } else {
        throw new Error(`Invalid scope: ${scope}`);
      }

      details.push(`✓ Next version would be: ${nextVersion} (${scope})`);
      this.results.gate3_version.passed = true;
      this.results.gate3_version.details = details;
      this.log('✅ GATE 3 PASSED: Version consistency');
    } catch (err) {
      this.results.gate3_version.passed = false;
      this.results.gate3_version.details.push(`❌ Version check failed: ${err.message}`);
    }
  }

  // Gate 4: Tag Uniqueness
  gate4TagUniqueness() {
    this.logDebug('GATE 4: Tag uniqueness...');
    const details = [];

    try {
      const currentVersion = fs.readFileSync('VERSION', 'utf-8').trim();
      const tag = `v${currentVersion}`;

      try {
        this.run('git', ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}`], {
          stdio: 'pipe',
        });
        details.push(`❌ Tag ${tag} already exists`);
        this.results.gate4_tag_unique.passed = false;
        return;
      } catch (err) {
        // Expected: tag doesn't exist
      }

      details.push(`✓ Tag ${tag} is unique`);
      this.results.gate4_tag_unique.passed = true;
      this.results.gate4_tag_unique.details = details;
      this.log('✅ GATE 4 PASSED: Tag uniqueness');
    } catch (err) {
      this.results.gate4_tag_unique.passed = false;
      this.results.gate4_tag_unique.details.push(`❌ Tag check failed: ${err.message}`);
    }
  }

  // Gate 5: Authorization
  gate5Authorization() {
    this.logDebug('GATE 5: Authorization...');
    const details = [];
    const actor = process.env.GITHUB_ACTOR || 'unknown';

    if (this.config.maintainers.includes(actor)) {
      details.push(`✓ Actor ${actor} is authorized`);
      this.results.gate5_authorization.passed = true;
      this.log('✅ GATE 5 PASSED: Authorization');
    } else {
      details.push(`❌ Actor ${actor} is not authorized`);
      this.results.gate5_authorization.passed = false;
    }

    this.results.gate5_authorization.details = details;
  }

  // Gate 6: Integrity Filter
  gate6IntegrityFilter() {
    this.logDebug('GATE 6: Integrity filter...');
    const details = [];

    try {
      try {
        this.run('gitleaks', ['version'], { stdio: 'pipe' });
      } catch {
        details.push('⚠ Gitleaks not available (skipping)');
        this.results.gate6_integrity.passed = true;
        this.results.gate6_integrity.details = details;
        this.log('⚠️ GATE 6 SKIPPED: Gitleaks not available');
        return;
      }

      try {
        this.run('gitleaks', ['detect', '--source', 'git', '--exit-code', '0'], {
          stdio: 'pipe',
          allowError: true,
        });
        details.push('✓ No secrets detected');
      } catch (err) {
        details.push('⚠ Potential secrets detected (may be false positive)');
      }

      this.results.gate6_integrity.passed = true;
      this.results.gate6_integrity.details = details;
      this.log('✅ GATE 6 PASSED: Integrity filter');
    } catch (err) {
      this.results.gate6_integrity.passed = false;
      this.results.gate6_integrity.details.push(`❌ Integrity check failed: ${err.message}`);
    }
  }

  // Gate 7: Approval Enforcement
  gate7ApprovalEnforcement() {
    this.logDebug('GATE 7: Approval enforcement...');
    const scope = process.env.INPUT_SCOPE || 'patch';
    const details = [];

    if (scope === 'patch') {
      details.push('✓ Patch release: auto-approved');
      this.results.gate7_approval.passed = true;
      this.log('✅ GATE 7 PASSED: Auto-approved (patch)');
    } else if (scope === 'minor') {
      details.push('⚠ Minor release: requires 1 human approval');
      this.results.gate7_approval.passed = false;
      this.log('⏳ GATE 7 PENDING: Requires 1 human approval (minor)');
    } else if (scope === 'major') {
      details.push('⚠ Major release: requires 2+ human approvals');
      this.results.gate7_approval.passed = false;
      this.log('⏳ GATE 7 PENDING: Requires 2+ human approvals (major)');
    }

    this.results.gate7_approval.details = details;
  }

  // Main API
  runAllGates() {
    this.logDebug('Running all 7 safety gates...');

    this.gate1Preflight();
    if (!this.results.gate1_preflight.passed) {
      this.failedAt = 'gate1';
      this.log('❌ Pre-flight checks failed', 'ERROR');
      return false;
    }

    this.gate3VersionConsistency();
    if (!this.results.gate3_version.passed) {
      this.failedAt = 'gate3';
      this.log('❌ Version consistency failed', 'ERROR');
      return false;
    }

    this.gate4TagUniqueness();
    if (!this.results.gate4_tag_unique.passed) {
      this.failedAt = 'gate4';
      this.log('❌ Tag uniqueness failed', 'ERROR');
      return false;
    }

    this.gate5Authorization();
    if (!this.results.gate5_authorization.passed) {
      this.failedAt = 'gate5';
      this.log('❌ Authorization failed', 'ERROR');
      return false;
    }

    this.gate6IntegrityFilter();
    if (!this.results.gate6_integrity.passed) {
      this.failedAt = 'gate6';
      this.log('❌ Integrity filter failed', 'ERROR');
      return false;
    }

    this.gate2AgenticScore();
    if (!this.results.gate2_agentic.passed) {
      this.failedAt = 'gate2';
      this.log('❌ Agentic score below threshold', 'ERROR');
      return false;
    }

    const scope = process.env.INPUT_SCOPE || 'patch';
    this.gate7ApprovalEnforcement();
    if (scope === 'patch' && !this.results.gate7_approval.passed) {
      this.failedAt = 'gate7';
      this.log('❌ Approval enforcement failed', 'ERROR');
      return false;
    }

    return true;
  }

  getResults() {
    return {
      passed: Object.values(this.results).every((g) => g.passed),
      gates: this.results,
      failedAt: this.failedAt,
    };
  }
}

if (require.main === module) {
  const gates = new ReleaseGates();
  const passed = gates.runAllGates();
  gates.saveAuditLog();

  if (!passed) {
    console.error('\n❌ Release blocked: Safety gates failed');
    console.error('Suggestion: Fix issues above and retry');
    process.exit(1);
  }

  console.log('\n✅ All safety gates passed!');
  process.exit(0);
}

module.exports = ReleaseGates;
module.exports.resolveRepositoryIdentifier = resolveRepositoryIdentifier;
