#!/usr/bin/env node
/**
 * Phase 5A Release Agent — Safety Gates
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
 * Every gate reports a status: passed, failed, missing, skipped, not-applicable or pending.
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
      ...options,
      agenticScoreThreshold: options.agenticScoreThreshold ?? 0.8,
      logDir: options.logDir ?? defaultLogDir(),
      verbose: options.verbose ?? process.env.VERBOSE === 'true',
      // Approvals for minor/major releases (logins); INPUT_APPROVALS is the CLI input.
      approvals:
        options.approvals ??
        (process.env.INPUT_APPROVALS || '')
          .split(/[,;]/)
          .map((approval) => approval.trim())
          .filter(Boolean),
      requiredApprovals: options.requiredApprovals ?? { patch: 0, minor: 1, major: 2 },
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
   * Parse a strict X.Y.Z version.
   * @param {string} text
   * @returns {{major: number, minor: number, patch: number}}
   */
  parseVersion(text) {
    const match = String(text)
      .trim()
      .match(/^(\d+)\.(\d+)\.(\d+)$/);
    if (!match) throw new Error(`Invalid semver format: ${text}`);
    const [major, minor, patch] = match.slice(1).map(Number);
    return { major, minor, patch };
  }

  /**
   * Version being released: the current VERSION bumped by the scope.
   * Computed once per instance so every gate validates the same target.
   * @param {string} [scope]
   * @returns {string}
   */
  nextVersion(scope = process.env.INPUT_SCOPE || 'patch') {
    if (this._nextVersion && this._nextVersionScope === scope) return this._nextVersion;
    const { major, minor, patch } = this.parseVersion(fs.readFileSync('VERSION', 'utf-8'));
    const bumps = {
      major: `${major + 1}.0.0`,
      minor: `${major}.${minor + 1}.0`,
      patch: `${major}.${minor}.${patch + 1}`,
    };
    if (!bumps[scope]) throw new Error(`Invalid scope: ${scope}`);
    this._nextVersion = bumps[scope];
    this._nextVersionScope = scope;
    return this._nextVersion;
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
   * @param {Object} options - execFileSync options plus { maxBuffer }
   */
  run(file, args = [], options = {}) {
    const { maxBuffer = 64 * 1024 * 1024, ...execOptions } = options;
    return execFileSync(file, args, {
      encoding: 'utf-8',
      stdio: execOptions.stdio || 'pipe',
      maxBuffer,
      ...execOptions,
    });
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
      schemaVersion: 2,
      timestamp: new Date().toISOString(),
      // The default directory is shared, so each record names its repository.
      repository: resolveRepositoryIdentifier(),
      actor: process.env.GITHUB_ACTOR || 'unknown',
      scope: process.env.INPUT_SCOPE || 'patch',
      dry_run: process.env.INPUT_DRY_RUN === 'true',
      target: this.releaseTarget(),
      gates: this.results,
      failedAt: this.failedAt,
      outcome: this.evaluateOutcome().outcome,
    });

    // Several repositories share one default directory: a run-unique name and
    // exclusive creation keep concurrent audit records from replacing each other.
    const unique = `${Date.now()}-${process.pid}-${require('crypto').randomBytes(4).toString('hex')}`;
    const logPath = path.join(this.config.logDir, `release-${unique}.json`);
    fs.writeFileSync(logPath, JSON.stringify(log, null, 2), { flag: 'wx' });
    this.logDebug(`Audit log saved to ${logPath}`);

    return logPath;
  }

  /**
   * The release target this run validates, recorded in the audit log.
   * @returns {{version: string|null, branch: string|null, tag: string|null}}
   */
  releaseTarget() {
    try {
      const version = this.nextVersion();
      return {
        version,
        branch: this.releaseBranchName(version),
        tag: this.releaseTagName(version),
      };
    } catch {
      return { version: null, branch: null, tag: null };
    }
  }

  /**
   * One outcome for every surface: blocking gates only, advisory gates never.
   * @returns {{passed: boolean, failedAt: string|null, outcome: 'SUCCESS'|'FAILED'}}
   */
  evaluateOutcome() {
    const blocking = Object.values(this.results).filter((gate) => !gate.advisory);
    const passed = blocking.every((gate) => gate.passed);
    return { passed, failedAt: this.failedAt, outcome: passed ? 'SUCCESS' : 'FAILED' };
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

      let parsed = null;
      try {
        parsed = this.parseVersion(currentVersion);
      } catch {
        parsed = null;
      }
      if (!parsed) {
        details.push(`❌ Invalid semver format: ${currentVersion}`);
        this.results.gate3_version.passed = false;
        this.results.gate3_version.details = details;
        return;
      }

      details.push(`✓ Current version valid: ${currentVersion}`);
      const nextVersion = this.nextVersion(scope);

      details.push(`✓ Next version would be: ${nextVersion} (${scope})`);
      this.results.gate3_version.passed = true;
      this.results.gate3_version.status = 'passed';
      this.results.gate3_version.details = details;
      this.log('✅ GATE 3 PASSED: Version consistency');
    } catch (err) {
      details.push(`❌ Version check failed: ${err.message}`);
      this.results.gate3_version.passed = false;
      this.results.gate3_version.details = details;
      this.logDebug(err.stack);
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
      } catch (err) {
        // Exit 1 means the tag is absent; anything else is a real git failure.
        if (err.status !== 1) {
          throw new Error(`git could not check tag ${tag}: ${String(err.message).split('\n')[0]}`, {
            cause: err,
          });
        }
      }

      // A fresh or shallow checkout may not have the remote's tags locally.
      let hasOrigin = false;
      try {
        hasOrigin = this.run('git', ['remote']).split(/\r?\n/).includes('origin');
      } catch {
        hasOrigin = false;
      }
      if (hasOrigin) {
        const remoteTag = this.run('git', ['ls-remote', '--tags', 'origin', `refs/tags/${tag}`], {
          timeout: 30000,
          env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
        }).trim();
        if (remoteTag) {
          details.push(`❌ Tag ${tag} already exists on origin`);
          this.results.gate4_tag_unique.passed = false;
          this.results.gate4_tag_unique.details = details;
          return;
        }
        details.push(`✓ Tag ${tag} is absent locally and on origin`);
      } else {
        details.push(`✓ Tag ${tag} is unique (no origin remote to check)`);
      }
      this.results.gate4_tag_unique.passed = true;
      this.results.gate4_tag_unique.status = 'passed';
      this.results.gate4_tag_unique.details = details;
      this.log('✅ GATE 4 PASSED: Tag uniqueness');
    } catch (err) {
      details.push(`❌ Tag check failed: ${err.message}`);
      this.results.gate4_tag_unique.passed = false;
      this.results.gate4_tag_unique.details = details;
      this.logDebug(err.stack);
    }
  }

  // Gate 5: Authorization
  /**
   * Paths whose owners may authorise a release. A release changes the version,
   * the changelog and the release tooling, so only owners of that surface count.
   * @returns {string[]}
   */
  releaseSurface() {
    return [
      'VERSION',
      'CHANGELOG.md',
      'scripts/workflows/release/run-release-with-gates.cjs',
      'agents/release-agent/gates/release-gates.cjs',
    ];
  }

  /**
   * Whether a CODEOWNERS pattern covers a repository path (gitignore-style,
   * simplified: a leading "/" anchors at the root, "*" matches within one
   * segment, "**" crosses segments, and a trailing "/" covers a directory tree).
   * @param {string} pattern
   * @param {string} target
   * @returns {boolean}
   */
  codeownersPatternMatches(pattern, target) {
    if (pattern === '*') return true;
    const dirOnly = pattern.endsWith('/');
    const body = pattern.replace(/^\/+/, '').replace(/\/+$/, '');
    if (!body) return false;
    const anchored = pattern.startsWith('/') || body.includes('/');
    const escape = (segment) => segment.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    const segments = body.split('/');
    let source = '';
    segments.forEach((segment, index) => {
      const last = index === segments.length - 1;
      if (segment === '**') {
        // "**" crosses any number of segments, including none.
        source += last ? '.*' : '(?:[^/]+/)*';
        return;
      }
      source += escape(segment).replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]');
      if (!last) source += '/';
    });
    const lastSegment = segments[segments.length - 1];
    // A final segment with * or ? matches direct children only (gitignore semantics).
    const lastIsWildcard = lastSegment !== '**' && /[*?]/.test(lastSegment);
    const suffix = dirOnly ? '(?:/.*)?$' : lastIsWildcard ? '$' : '(?:$|/.*$)';
    const regex = new RegExp(`^${anchored ? '' : '(?:.*/)?'}${source}${suffix}`);
    return regex.test(target);
  }

  /**
   * Owner handles for the release surface, from the target's CODEOWNERS.
   * Owners of unrelated paths (for example a website) do not authorise a
   * release. The last matching entry wins per path, as on GitHub.
   * @returns {string[]|null} Handles without "@", lowercased; null when no file exists
   */
  readCodeowners() {
    const file = ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS']
      .map((candidate) => path.resolve(candidate))
      .find((candidate) => fs.existsSync(candidate));
    if (!file) return null;

    const entries = [];
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const content = line.replace(/#.*$/, '').trim();
      if (!content) continue;
      // The first token is the file pattern, not an owner.
      const [pattern, ...tokens] = content.split(/\s+/);
      const owners = tokens
        .filter((token) => token.startsWith('@'))
        .map((token) => token.slice(1).toLowerCase());
      // Keep ownerless and email-only entries: the last match wins, so they
      // must be able to override earlier owners.
      entries.push({ pattern, owners });
    }

    const selected = new Set();
    for (const target of this.releaseSurface()) {
      const matching = entries.filter((entry) =>
        this.codeownersPatternMatches(entry.pattern, target)
      );
      const last = matching[matching.length - 1];
      if (last) last.owners.forEach((owner) => selected.add(owner));
    }
    return [...selected];
  }

  gate5Authorization() {
    this.logDebug('GATE 5: Authorization...');
    const details = [];
    // GitHub logins are case-insensitive.
    const actor = (process.env.GITHUB_ACTOR || 'unknown').toLowerCase();
    const owners = this.readCodeowners();

    if (owners === null) {
      details.push('❌ missing-evidence: no CODEOWNERS file at the target root');
      this.results.gate5_authorization.passed = false;
      this.results.gate5_authorization.status = 'missing';
    } else if (owners.length === 0) {
      details.push('❌ missing-evidence: no CODEOWNERS entry covers the release surface');
      this.results.gate5_authorization.passed = false;
      this.results.gate5_authorization.status = 'missing';
    } else if (owners.includes(actor)) {
      details.push(`✓ Actor ${actor} owns a release-surface path in CODEOWNERS`);
      this.results.gate5_authorization.passed = true;
      this.results.gate5_authorization.status = 'passed';
      this.log('✅ GATE 5 PASSED: Authorization');
    } else {
      details.push(
        `❌ Actor ${actor} is not listed in CODEOWNERS (${owners.map((owner) => `@${owner}`).join(', ')})`
      );
      if (owners.some((owner) => owner.includes('/'))) {
        details.push(
          'ℹ Team handles cannot be resolved locally; list an individual owner or authorise in CI'
        );
      }
      this.results.gate5_authorization.passed = false;
      this.results.gate5_authorization.status = 'failed';
    }

    if (process.env.GITHUB_ACTIONS !== 'true') {
      details.push(
        'ℹ Actor identity comes from the environment and is not authenticated outside CI'
      );
    }

    this.results.gate5_authorization.details = details;
  }

  // Gate 6: Integrity Filter
  gate6IntegrityFilter() {
    this.logDebug('GATE 6: Integrity filter...');
    const details = [];

    // The binary path is configurable so a target can pin its own gitleaks.
    const gitleaks = this.config.gitleaksPath || 'gitleaks';
    // `dir` scans the working tree being released; `detect` is a deprecated
    // alias that scans git history instead. --redact keeps secrets out of errors.
    try {
      // 42 is reserved for leaks: gitleaks exits 1 for tool errors by default.
      this.run(gitleaks, ['dir', '.', '--redact', '--no-banner', '--exit-code', '42'], {
        stdio: 'pipe',
        timeout: this.config.gitleaksTimeout ?? 300000,
      });
      details.push('✓ No secrets detected in the working tree');
      this.results.gate6_integrity.passed = true;
      this.results.gate6_integrity.status = 'passed';
      this.log('✅ GATE 6 PASSED: Integrity filter');
    } catch (err) {
      const message = this.redactSecrets(String(err.message || '').split('\n')[0]);
      this.results.gate6_integrity.passed = false;
      if (err.code === 'ENOENT') {
        details.push('❌ missing-tool: gitleaks is not installed; the integrity check cannot run');
        this.results.gate6_integrity.status = 'missing';
        this.log('❌ GATE 6 FAILED: gitleaks is missing', 'ERROR');
      } else if (err.status === 42) {
        details.push(`❌ potential secrets detected: ${message}`);
        this.results.gate6_integrity.status = 'failed';
        this.log('❌ GATE 6 FAILED: potential secrets detected', 'ERROR');
      } else {
        details.push(
          `❌ gitleaks could not complete (${err.code || `exit ${err.status}`}): ${message}`
        );
        this.results.gate6_integrity.status = 'failed';
        this.log('❌ GATE 6 FAILED: integrity check error', 'ERROR');
      }
    }

    this.results.gate6_integrity.details = details;
  }

  // Gate 7: Approval Enforcement
  gate7ApprovalEnforcement() {
    this.logDebug('GATE 7: Approval enforcement...');
    const scope = process.env.INPUT_SCOPE || 'patch';
    const details = [];
    const required = this.config.requiredApprovals[scope];
    if (required === undefined) {
      this.results.gate7_approval.passed = false;
      this.results.gate7_approval.status = 'failed';
      this.results.gate7_approval.details = [
        `❌ Unknown scope "${scope}"; expected one of ${Object.keys(this.config.requiredApprovals).join(', ')}`,
      ];
      return;
    }
    const approvals = [
      ...new Set(this.config.approvals.map((approval) => String(approval).toLowerCase())),
    ];
    const approved = approvals.length >= required;

    if (required === 0) {
      details.push('✓ Patch release: auto-approved');
    } else if (approved) {
      details.push(`✓ ${approvals.length} approval(s) supplied; ${scope} requires ${required}`);
    } else {
      details.push(
        `⏳ ${scope} release: requires ${required} human approval(s), ${approvals.length} supplied`
      );
    }

    this.results.gate7_approval.passed = approved;
    this.results.gate7_approval.status = approved ? 'passed' : 'pending';
    this.results.gate7_approval.details = details;
    if (approved) {
      this.log(`✅ GATE 7 PASSED: ${scope} approvals satisfied`);
    } else {
      this.log(`⏳ GATE 7 PENDING: ${required} approval(s) required (${scope})`);
    }
  }

  // Gate 8: Required checks
  /**
   * Required check names from the environment and the target's instructions.
   * @returns {string[]}
   */
  readRequiredChecks() {
    const names = new Set();
    const add = (value) => {
      for (const part of String(value).split(/[,;]/)) {
        const name = part.trim().replace(/^`+|`+$/g, '');
        if (name) names.add(name);
      }
    };
    add(process.env.INPUT_REQUIRED_CHECKS || '');
    for (const file of ['AGENTS.md', 'CLAUDE.md']) {
      if (!fs.existsSync(file)) continue;
      // Only real instruction lines count: a "Required checks:" example inside
      // a fenced code block is documentation, not enforcement.
      let inFence = false;
      for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
        if (/^\s*(```|~~~)/.test(line)) {
          inFence = !inFence;
          continue;
        }
        if (inFence) continue;
        const match = line.match(/^[ \t>*#-]*Required checks?[ \t*]*:[* \t]*(.+)$/i);
        if (match) add(match[1]);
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

    // Several check runs can share a name (matrix jobs, re-runs); keep them all
    // so an older success cannot mask a newer failure.
    const reported = new Map();
    for (const check of this.config.reportedChecks || []) {
      const conclusion = String(
        check.conclusion || check.state || check.status || ''
      ).toUpperCase();
      reported.set(check.name, [...(reported.get(check.name) || []), conclusion]);
    }
    const hasReport = reported.size > 0;
    let passed = true;

    for (const name of required) {
      if (!hasReport) {
        // Fail closed: a named check that was never observed is not a pass.
        details.push(`- ${name}: unverified (no check run data supplied)`);
        passed = false;
        continue;
      }
      const conclusions = reported.get(name) || [];
      if (conclusions.length === 0) {
        details.push(`- ${name}: missing`);
        passed = false;
      } else if (conclusions.every((c) => ['SUCCESS', 'SKIPPED', 'NEUTRAL'].includes(c))) {
        details.push(`- ${name}: ${conclusions.includes('SUCCESS') ? 'passed' : 'skipped'}`);
      } else {
        details.push(`- ${name}: failed (${conclusions.join(', ')})`);
        passed = false;
      }
    }

    this.results.gate8_required_checks.passed = passed;
    this.results.gate8_required_checks.status = passed ? 'passed' : 'failed';
    this.results.gate8_required_checks.details = details;
  }

  /**
   * Run one gate, recording an exception as a failed gate so the audit log
   * still gets a status for it.
   * @param {string} key - Result key
   * @param {Function} gate - Gate method
   * @returns {boolean}
   */
  runGate(key, gate) {
    try {
      gate();
    } catch (err) {
      this.results[key].passed = false;
      this.results[key].status = 'failed';
      this.results[key].details = [...(this.results[key].details || []), `❌ ${err.message}`];
      this.logDebug(err.stack);
    }
    return this.results[key].passed;
  }

  // Main API
  runAllGates() {
    this.logDebug('Running all safety gates...');

    // Information only: run first so its report is present even on a hard failure.
    this.runGate('gate2_agentic', () => this.gate2AgenticScore());

    const blocking = [
      ['gate1_preflight', () => this.gate1Preflight()],
      ['gate3_version', () => this.gate3VersionConsistency()],
      ['gate4_tag_unique', () => this.gate4TagUniqueness()],
      ['gate5_authorization', () => this.gate5Authorization()],
      ['gate6_integrity', () => this.gate6IntegrityFilter()],
      ['gate8_required_checks', () => this.gate8RequiredChecks()],
      ['gate7_approval', () => this.gate7ApprovalEnforcement()],
    ];
    for (const [key, gate] of blocking) {
      if (!this.runGate(key, gate)) {
        this.failedAt = key.replace(/_.*$/, '');
        this.log(`❌ ${key} failed`, 'ERROR');
        return false;
      }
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
      status: result.status,
      advisory: Boolean(result.advisory),
      details: [...(result.details || [])],
    }));
  }

  getResults() {
    const outcome = this.evaluateOutcome();
    return {
      passed: outcome.passed,
      gates: this.results,
      failedAt: this.failedAt,
      summary: this.summary(),
    };
  }
}

if (require.main === module) {
  const gates = new ReleaseGates();
  let passed;
  try {
    passed = gates.runAllGates();
  } finally {
    // The audit record is written even when a gate throws.
    gates.saveAuditLog();
  }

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
