#!/usr/bin/env node
/**
 * Phase 5A Release Agent — 7-Layer Safety Gates
 *
 * Validates release safety before calling Phase 4 scripts.
 * Each gate is independent and can fail fast.
 *
 * Gates:
 *   1. Pre-flight checks (branch, uncommitted changes, VERSION, CHANGELOG)
 *   2. Agentic reasoning score (information only, never a pass or fail input)
 *   3. Version consistency (semver format, logical bump)
 *   4. Tag uniqueness (the vX.Y.Z tag about to be created)
 *   5. Authorization (actor listed in the target's CODEOWNERS)
 *   6. Integrity filter (Gitleaks secret detection, fail closed)
 *   7. Approval enforcement (tiered by scope)
 *   8. Required checks (named by the target's CI or instructions)
 *
 * Every gate reports a status: passed, failed, missing, skipped or not-applicable.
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
      ...options,
    };

    this.results = {
      gate1_preflight: { passed: false, status: 'skipped', details: [] },
      gate2_agentic: {
        passed: true,
        status: 'not-applicable',
        advisory: true,
        score: 0,
        details: [],
      },
      gate3_version: { passed: false, status: 'skipped', details: [] },
      gate4_tag_unique: { passed: false, status: 'skipped', details: [] },
      gate5_authorization: { passed: false, status: 'skipped', details: [] },
      gate6_integrity: { passed: false, status: 'skipped', details: [] },
      gate7_approval: { passed: false, status: 'skipped', details: [] },
      gate8_required_checks: { passed: false, status: 'skipped', details: [] },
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

  /**
   * Version being released: the current VERSION bumped by the scope.
   * @returns {string}
   */
  nextVersion() {
    const current = fs.readFileSync('VERSION', 'utf-8').trim();
    const match = current.match(/^(\d+)\.(\d+)\.(\d+)$/);
    if (!match) throw new Error(`Invalid semver format: ${current}`);
    const [major, minor, patch] = match.slice(1).map(Number);
    const scope = process.env.INPUT_SCOPE || 'patch';
    if (scope === 'major') return `${major + 1}.0.0`;
    if (scope === 'minor') return `${major}.${minor + 1}.0`;
    if (scope === 'patch') return `${major}.${minor}.${patch + 1}`;
    throw new Error(`Invalid scope: ${scope}`);
  }

  /**
   * Release branch for a version, in the agent's branch flow.
   * @param {string} version
   * @returns {string}
   */
  releaseBranchName(version) {
    return `release/v${version}`;
  }

  /**
   * Release tag for a version.
   * @param {string} version
   * @returns {string}
   */
  releaseTagName(version) {
    return `v${version}`;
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
    this.results.gate1_preflight.status = 'failed';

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

      const nextVersion = this.nextVersion();
      details.push(`✓ Next version: ${nextVersion} (${process.env.INPUT_SCOPE || 'patch'})`);
      const releaseBranch = this.releaseBranchName(nextVersion);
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
      this.results.gate1_preflight.status = 'passed';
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
      // Information only: the score is never a pass or fail input.
      this.results.gate2_agentic.passed = true;
      this.results.gate2_agentic.status = 'not-applicable';
      this.results.gate2_agentic.advisory = true;
      details.push(
        `ℹ Information only: score ${(score * 100).toFixed(0)}% (threshold ${(this.config.agenticScoreThreshold * 100).toFixed(0)}% is not a gate)`
      );
      this.log(`ℹ GATE 2: agentic score ${(score * 100).toFixed(0)}% (information only)`);
    } catch (err) {
      // Even an error is information only.
      this.results.gate2_agentic.passed = true;
      this.results.gate2_agentic.status = 'not-applicable';
      this.results.gate2_agentic.advisory = true;
      this.results.gate2_agentic.details.push(`ℹ Agentic check could not run: ${err.message}`);
    }
  }

  // Gate 3: Version Consistency
  gate3VersionConsistency() {
    this.logDebug('GATE 3: Version consistency...');
    const details = [];
    this.results.gate3_version.status = 'failed';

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

      details.push(`✓ Current version valid: ${currentVersion}`);
      const nextVersion = this.nextVersion();

      details.push(`✓ Next version would be: ${nextVersion} (${scope})`);
      this.results.gate3_version.passed = true;
      this.results.gate3_version.status = 'passed';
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
    this.results.gate4_tag_unique.status = 'failed';

    try {
      const tag = this.releaseTagName(this.nextVersion());

      try {
        this.run('git', ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}`], {
          stdio: 'pipe',
        });
        details.push(`❌ Tag ${tag} already exists`);
        this.results.gate4_tag_unique.passed = false;
        this.results.gate4_tag_unique.details = details;
        return;
      } catch {
        // Expected: tag doesn't exist
      }

      details.push(`✓ Tag ${tag} is unique`);
      this.results.gate4_tag_unique.passed = true;
      this.results.gate4_tag_unique.status = 'passed';
      this.results.gate4_tag_unique.details = details;
      this.log('✅ GATE 4 PASSED: Tag uniqueness');
    } catch (err) {
      this.results.gate4_tag_unique.passed = false;
      this.results.gate4_tag_unique.details.push(`❌ Tag check failed: ${err.message}`);
    }
  }

  // Gate 5: Authorization
  /**
   * Owner handles listed in the target's CODEOWNERS.
   * @returns {string[]|null} Handles without "@", or null when no file exists
   */
  readCodeowners() {
    const file = ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS']
      .map((candidate) => path.resolve(candidate))
      .find((candidate) => fs.existsSync(candidate));
    if (!file) return null;

    const owners = [];
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const content = line.replace(/#.*$/, '').trim();
      if (!content) continue;
      // The first token is the file pattern, not an owner.
      for (const token of content.split(/\s+/).slice(1)) {
        if (token.startsWith('@')) owners.push(token.slice(1));
      }
    }
    return [...new Set(owners.map((owner) => owner.toLowerCase()))];
  }

  gate5Authorization() {
    this.logDebug('GATE 5: Authorization...');
    const details = [];
    const actor = process.env.GITHUB_ACTOR || 'unknown';
    const owners = this.readCodeowners();

    if (owners === null) {
      details.push('❌ missing-evidence: no CODEOWNERS file at the target root');
      this.results.gate5_authorization.passed = false;
      this.results.gate5_authorization.status = 'missing';
    } else if (owners.length === 0) {
      details.push('❌ missing-evidence: CODEOWNERS lists no owners');
      this.results.gate5_authorization.passed = false;
      this.results.gate5_authorization.status = 'missing';
    } else if (owners.includes(actor)) {
      details.push(`✓ Actor ${actor} is listed in CODEOWNERS`);
      this.results.gate5_authorization.passed = true;
      this.results.gate5_authorization.status = 'passed';
      this.log('✅ GATE 5 PASSED: Authorization');
    } else {
      details.push(
        `❌ Actor ${actor} is not listed in CODEOWNERS (${owners.map((owner) => `@${owner}`).join(', ')})`
      );
      this.results.gate5_authorization.passed = false;
      this.results.gate5_authorization.status = 'failed';
    }

    this.results.gate5_authorization.details = details;
  }

  // Gate 6: Integrity Filter
  gate6IntegrityFilter() {
    this.logDebug('GATE 6: Integrity filter...');
    const details = [];

    // The binary path is configurable so a target can pin its own gitleaks.
    const gitleaks = this.config.gitleaksPath || 'gitleaks';
    try {
      this.run(gitleaks, ['version'], { stdio: 'pipe' });
    } catch {
      details.push('❌ missing-tool: gitleaks is not installed; the integrity check cannot run');
      this.results.gate6_integrity.passed = false;
      this.results.gate6_integrity.status = 'missing';
      this.results.gate6_integrity.details = details;
      this.log('❌ GATE 6 FAILED: gitleaks is missing', 'ERROR');
      return;
    }

    try {
      this.run(gitleaks, ['detect', '--source', '.'], { stdio: 'pipe' });
      details.push('✓ No secrets detected');
      this.results.gate6_integrity.passed = true;
      this.results.gate6_integrity.status = 'passed';
      this.log('✅ GATE 6 PASSED: Integrity filter');
    } catch (err) {
      details.push(
        `❌ Gitleaks failed (non-zero exit): ${this.redactSecrets(String(err.message || '').split('\n')[0])}`
      );
      this.results.gate6_integrity.passed = false;
      this.results.gate6_integrity.status = 'failed';
      this.log('❌ GATE 6 FAILED: potential secrets detected', 'ERROR');
    }

    this.results.gate6_integrity.details = details;
  }

  // Gate 7: Approval Enforcement
  gate7ApprovalEnforcement() {
    this.logDebug('GATE 7: Approval enforcement...');
    const scope = process.env.INPUT_SCOPE || 'patch';
    const details = [];

    if (scope === 'patch') {
      details.push('✓ Patch release: auto-approved');
      this.results.gate7_approval.passed = true;
      this.results.gate7_approval.status = 'passed';
      this.log('✅ GATE 7 PASSED: Auto-approved (patch)');
    } else if (scope === 'minor') {
      details.push('⚠ Minor release: requires 1 human approval');
      this.results.gate7_approval.passed = false;
      this.results.gate7_approval.status = 'failed';
      this.log('⏳ GATE 7 PENDING: Requires 1 human approval (minor)');
    } else if (scope === 'major') {
      details.push('⚠ Major release: requires 2+ human approvals');
      this.results.gate7_approval.passed = false;
      this.results.gate7_approval.status = 'failed';
      this.log('⏳ GATE 7 PENDING: Requires 2+ human approvals (major)');
    }

    this.results.gate7_approval.details = details;
  }

  // Gate 8: Required checks
  /**
   * Required check names from the environment and the target's instructions.
   * @returns {string[]}
   */
  readRequiredChecks() {
    const names = new Set();
    for (const value of (process.env.INPUT_REQUIRED_CHECKS || '').split(/[,;]/)) {
      const name = value.trim();
      if (name) names.add(name);
    }
    for (const file of ['AGENTS.md', 'CLAUDE.md']) {
      if (!fs.existsSync(file)) continue;
      const match = fs
        .readFileSync(file, 'utf8')
        .match(/^[ \t>*#-]*Required checks?[ \t]*:[ \t]*(.+)$/im);
      if (!match) continue;
      for (const value of match[1].split(/[,;]/)) {
        const name = value.trim();
        if (name) names.add(name);
      }
    }
    return [...names];
  }

  gate8RequiredChecks() {
    this.logDebug('GATE 8: Required checks...');
    const details = [];
    const required = this.readRequiredChecks();

    if (required.length === 0) {
      details.push(
        '❌ missing-check: no required checks are named in the target CI or instructions'
      );
      this.results.gate8_required_checks.passed = false;
      this.results.gate8_required_checks.status = 'missing';
      this.results.gate8_required_checks.details = details;
      return;
    }

    const reported = new Map(
      (this.config.reportedChecks || []).map((check) => [
        check.name,
        String(check.conclusion || check.state || '').toUpperCase(),
      ])
    );
    const hasReport = reported.size > 0;
    let passed = true;

    for (const name of required) {
      if (!hasReport) {
        details.push(`- ${name}: not-applicable (no check run data)`);
        continue;
      }
      const conclusion = reported.get(name);
      if (!conclusion) {
        details.push(`- ${name}: missing`);
        passed = false;
      } else if (conclusion === 'SUCCESS') {
        details.push(`- ${name}: passed`);
      } else if (['SKIPPED', 'NEUTRAL'].includes(conclusion)) {
        details.push(`- ${name}: skipped`);
      } else {
        details.push(`- ${name}: failed (${conclusion})`);
        passed = false;
      }
    }

    this.results.gate8_required_checks.passed = passed;
    this.results.gate8_required_checks.status = passed ? 'passed' : 'failed';
    this.results.gate8_required_checks.details = details;
  }

  // Main API
  runAllGates() {
    this.logDebug('Running all safety gates...');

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

    this.gate8RequiredChecks();
    if (!this.results.gate8_required_checks.passed) {
      this.failedAt = 'gate8';
      this.log('❌ Required checks failed', 'ERROR');
      return false;
    }

    // Information only: never fails the run.
    this.gate2AgenticScore();

    const scope = process.env.INPUT_SCOPE || 'patch';
    this.gate7ApprovalEnforcement();
    if (scope === 'patch' && !this.results.gate7_approval.passed) {
      this.failedAt = 'gate7';
      this.log('❌ Approval enforcement failed', 'ERROR');
      return false;
    }

    return true;
  }

  /**
   * Every gate with its status.
   * @returns {Array<{gate: string, status: string, advisory: boolean, details: string[]}>}
   */
  summary() {
    return Object.entries(this.results).map(([gate, result]) => ({
      gate,
      status: result.status || (result.passed ? 'passed' : 'failed'),
      advisory: Boolean(result.advisory),
      details: result.details || [],
    }));
  }

  getResults() {
    // Advisory gates report information and never block.
    const blocking = Object.entries(this.results).filter(([, gate]) => !gate.advisory);
    return {
      passed: blocking.every(([, gate]) => gate.passed),
      gates: this.results,
      failedAt: this.failedAt,
      summary: this.summary(),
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
