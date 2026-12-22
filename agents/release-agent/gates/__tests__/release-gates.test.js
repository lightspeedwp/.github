/**
 * @jest-environment node
 */
/**
 * Phase 5A Release Agent — Safety Gates Test Suite
 *
 * Comprehensive tests for 7-layer safety gates:
 *   1. Pre-flight checks
 *   2. Agentic reasoning score
 *   3. Version consistency
 *   4. Tag uniqueness
 *   5. Authorization
 *   6. Integrity filter
 *   7. Approval enforcement
 *
 * Target: 60+ tests, >85% code coverage
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');
const ReleaseGates = require('../release-gates.cjs');

// Tests set environment variables freely; restore them so order cannot matter.
let savedEnv;
beforeEach(() => {
  savedEnv = { ...process.env };
});
afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in savedEnv)) delete process.env[key];
  }
  Object.assign(process.env, savedEnv);
  if (TMP_DIR) {
    process.chdir(ORIGINAL_CWD);
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
    TMP_DIR = undefined;
  }
});

// Test fixtures and utilities
// Per-run unique directory: two concurrent runs must not delete each other's repo.
let TMP_DIR;
// Jest reuses one worker process across multiple test files. Resetting to
// "/" (filesystem root) instead of the real starting directory leaves the
// cwd there for whatever test file runs next in that worker, breaking any
// test that resolves a relative path.
const ORIGINAL_CWD = process.cwd();

function setupTestRepo() {
  TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'release-gates-test-'));
  process.chdir(TMP_DIR);

  // Initialize git repo
  execSync('git init');
  execSync('git config user.email "test@example.com"');
  execSync('git config user.name "Test User"');

  // Create initial VERSION file
  fs.writeFileSync('VERSION', '1.0.0', 'utf-8');
  fs.writeFileSync('CHANGELOG.md', defaultChangelog(), 'utf-8');

  execSync('git add .');
  execSync('git commit -m "Initial commit"');
  // Modern git initialises the repo on `main` already, which would make
  // later `git checkout -b main` steps fail with "already exists".
  // Rename the initial branch aside so tests control branch creation.
  execSync('git branch -m tmp-init');
  execSync('git branch develop');
  execSync('git checkout develop');
}

function defaultChangelog() {
  return `# Changelog

## [Unreleased]

### Added
- New feature 1
- New feature 2

### Fixed
- Bug fix 1

## [1.0.0] - 2025-01-01

### Added
- Initial release
`;
}

// ============================================================================
// GATE 1: Pre-flight Checks Tests
// ============================================================================

describe('GATE 1: Pre-flight Checks', () => {
  beforeEach(() => {
    setupTestRepo();
    process.env.GITHUB_ACTOR = 'ash';
    process.env.INPUT_SCOPE = 'patch';
  });

  afterEach(() => {
    process.chdir(ORIGINAL_CWD);
  });

  test('Should pass with valid pre-flight state', () => {
    const gates = new ReleaseGates();
    gates.gate1Preflight();
    expect(gates.results.gate1_preflight.passed).toBe(true);
  });

  test('Should fail when not on develop branch', () => {
    execSync('git checkout -b main');
    const gates = new ReleaseGates();
    gates.gate1Preflight();
    expect(gates.results.gate1_preflight.passed).toBe(false);
    expect(gates.results.gate1_preflight.details[0]).toMatch(/not on develop/i);
  });

  test('Should fail with uncommitted changes', () => {
    fs.writeFileSync('VERSION', '1.0.1', 'utf-8');
    const gates = new ReleaseGates();
    gates.gate1Preflight();
    expect(gates.results.gate1_preflight.passed).toBe(false);
  });

  test('Should fail when CHANGELOG.md is missing', () => {
    fs.unlinkSync('CHANGELOG.md');
    const gates = new ReleaseGates();
    gates.gate1Preflight();
    expect(gates.results.gate1_preflight.passed).toBe(false);
  });

  test('Should fail when VERSION file is missing', () => {
    fs.unlinkSync('VERSION');
    const gates = new ReleaseGates();
    gates.gate1Preflight();
    expect(gates.results.gate1_preflight.passed).toBe(false);
  });

  test('Should record version from VERSION file', () => {
    const gates = new ReleaseGates();
    gates.gate1Preflight();
    const details = gates.results.gate1_preflight.details.join('\n');
    expect(details).toMatch(/1\.0\.0/);
  });

  test('Should validate the release branch of the version being released', () => {
    process.env.INPUT_SCOPE = 'patch';
    const gates = new ReleaseGates();
    gates.gate1Preflight();
    const details = gates.results.gate1_preflight.details.join('\n');
    expect(details).toMatch(/release\/v1\.0\.1/);
    expect(details).not.toMatch(/release\/v1-0-0/);
  });
});

// ============================================================================
// GATE 2: Agentic Reasoning Score Tests
// ============================================================================

describe('GATE 2: Agentic Reasoning Score', () => {
  beforeEach(() => {
    setupTestRepo();
    process.env.INPUT_SCOPE = 'patch';
  });

  afterEach(() => {
    process.chdir(ORIGINAL_CWD);
  });

  test('Should pass with valid changelog (score >= 0.80)', () => {
    const gates = new ReleaseGates();
    gates.gate2AgenticScore();
    expect(gates.results.gate2_agentic.passed).toBe(true);
    expect(gates.results.gate2_agentic.score).toBeGreaterThanOrEqual(0.8);
  });

  test('Should report a low score without failing the gate', () => {
    fs.writeFileSync('CHANGELOG.md', '# Changelog\n\n## [Unreleased]\n\n', 'utf-8');
    const gates = new ReleaseGates();
    gates.gate2AgenticScore();
    // Information only: the score is reported, never a pass or fail input.
    expect(gates.results.gate2_agentic.passed).toBe(true);
    expect(gates.results.gate2_agentic.status).toBe('not-applicable');
    expect(gates.results.gate2_agentic.score).toBeLessThan(0.8);
  });

  test('Should have proper score for patch release', () => {
    process.env.INPUT_SCOPE = 'patch';
    const gates = new ReleaseGates();
    gates.gate2AgenticScore();
    const details = gates.results.gate2_agentic.details.join('\n');
    expect(details).toMatch(/patch.*low risk/i);
  });

  test('Should reduce score for minor release', () => {
    process.env.INPUT_SCOPE = 'minor';
    const gates = new ReleaseGates();
    gates.gate2AgenticScore();
    const details = gates.results.gate2_agentic.details.join('\n');
    expect(details).toMatch(/minor.*moderate/i);
  });

  test('Should reduce score for major release', () => {
    process.env.INPUT_SCOPE = 'major';
    const gates = new ReleaseGates();
    gates.gate2AgenticScore();
    const details = gates.results.gate2_agentic.details.join('\n');
    expect(details).toMatch(/major.*high risk/i);
  });

  test('Should penalize releases with breaking changes', () => {
    const changelog = `# Changelog

## [Unreleased]

### BREAKING
- Old API removed

## [1.0.0] - 2025-01-01
- Initial release
`;
    fs.writeFileSync('CHANGELOG.md', changelog, 'utf-8');
    const gates = new ReleaseGates();
    gates.gate2AgenticScore();
    const details = gates.results.gate2_agentic.details.join('\n');
    expect(details).toMatch(/breaking/i);
  });

  test('Should never use the threshold as a pass or fail input', () => {
    const gates = new ReleaseGates({ agenticScoreThreshold: 0.99 });
    gates.gate2AgenticScore();
    expect(gates.results.gate2_agentic.passed).toBe(true);
  });
});

// ============================================================================
// GATE 3: Version Consistency Tests
// ============================================================================

describe('GATE 3: Version Consistency', () => {
  beforeEach(() => {
    setupTestRepo();
  });

  afterEach(() => {
    process.chdir(ORIGINAL_CWD);
  });

  test('Should pass with valid semver (X.Y.Z)', () => {
    const gates = new ReleaseGates();
    gates.gate3VersionConsistency();
    expect(gates.results.gate3_version.passed).toBe(true);
  });

  test('Should calculate patch bump correctly (1.0.0 -> 1.0.1)', () => {
    process.env.INPUT_SCOPE = 'patch';
    const gates = new ReleaseGates();
    gates.gate3VersionConsistency();
    const details = gates.results.gate3_version.details.join('\n');
    expect(details).toMatch(/1\.0\.1/);
  });

  test('Should calculate minor bump correctly (1.0.0 -> 1.1.0)', () => {
    process.env.INPUT_SCOPE = 'minor';
    const gates = new ReleaseGates();
    gates.gate3VersionConsistency();
    const details = gates.results.gate3_version.details.join('\n');
    expect(details).toMatch(/1\.1\.0/);
  });

  test('Should calculate major bump correctly (1.0.0 -> 2.0.0)', () => {
    process.env.INPUT_SCOPE = 'major';
    const gates = new ReleaseGates();
    gates.gate3VersionConsistency();
    const details = gates.results.gate3_version.details.join('\n');
    expect(details).toMatch(/2\.0\.0/);
  });

  test('Should reject invalid semver formats', () => {
    fs.writeFileSync('VERSION', 'invalid-version', 'utf-8');
    const gates = new ReleaseGates();
    gates.gate3VersionConsistency();
    expect(gates.results.gate3_version.passed).toBe(false);
  });

  test('Should reject malformed versions', () => {
    fs.writeFileSync('VERSION', '1.2', 'utf-8');
    const gates = new ReleaseGates();
    gates.gate3VersionConsistency();
    expect(gates.results.gate3_version.passed).toBe(false);
  });

  test('Should handle 0.x versions correctly', () => {
    fs.writeFileSync('VERSION', '0.1.0', 'utf-8');
    process.env.INPUT_SCOPE = 'minor';
    const gates = new ReleaseGates();
    gates.gate3VersionConsistency();
    const details = gates.results.gate3_version.details.join('\n');
    expect(details).toMatch(/0\.2\.0/);
  });
});

// ============================================================================
// GATE 4: Tag Uniqueness Tests
// ============================================================================

describe('GATE 4: Tag Uniqueness', () => {
  beforeEach(() => {
    setupTestRepo();
  });

  afterEach(() => {
    process.chdir(ORIGINAL_CWD);
  });

  test('Should pass when tag does not exist', () => {
    const gates = new ReleaseGates();
    gates.gate4TagUniqueness();
    expect(gates.results.gate4_tag_unique.passed).toBe(true);
  });

  test('Should fail when the next tag already exists', () => {
    process.env.INPUT_SCOPE = 'patch';
    // Explicit -m avoids depending on the invoking environment's global
    // git config: with tag.gpgsign=true (common on developer machines,
    // e.g. for commit/tag signing), a bare `git tag <name>` creates an
    // annotated tag and opens $EDITOR for a message, which hangs/fails
    // under a non-interactive test runner. -m alone doesn't override
    // tag.gpgsign, though -- an annotated tag can still be signed and
    // fail if no signing key is configured, so --no-sign is required too.
    execSync('git tag -m "test tag" --no-sign v1.0.1');
    const gates = new ReleaseGates();
    gates.gate4TagUniqueness();
    expect(gates.results.gate4_tag_unique.passed).toBe(false);
  });

  test('Should check the tag of the version being released, not the current one', () => {
    process.env.INPUT_SCOPE = 'patch';
    execSync('git tag -m "current" --no-sign v1.0.0');
    const gates = new ReleaseGates();
    gates.gate4TagUniqueness();
    expect(gates.results.gate4_tag_unique.passed).toBe(true);
    expect(gates.results.gate4_tag_unique.details.join(' ')).toMatch(/v1\.0\.1/);
  });

  test('Should format tag as vX.Y.Z', () => {
    const gates = new ReleaseGates();
    gates.gate4TagUniqueness();
    const details = gates.results.gate4_tag_unique.details.join('\n');
    expect(details).toMatch(/v\d+\.\d+\.\d+/);
  });
});

// ============================================================================
// GATE 5: Authorization Tests
// ============================================================================

describe('GATE 5: Authorization', () => {
  beforeEach(() => {
    setupTestRepo();
    fs.mkdirSync('.github', { recursive: true });
    fs.writeFileSync('.github/CODEOWNERS', '* @ash @lightspeed-bot\n');
  });

  afterEach(() => {
    process.chdir(ORIGINAL_CWD);
  });

  test('Should pass for actors listed in CODEOWNERS', () => {
    process.env.GITHUB_ACTOR = 'ash';
    const gates = new ReleaseGates();
    gates.gate5Authorization();
    expect(gates.results.gate5_authorization.passed).toBe(true);
  });

  test('Should pass for every configured owner', () => {
    process.env.GITHUB_ACTOR = 'lightspeed-bot';
    const gates = new ReleaseGates();
    gates.gate5Authorization();
    expect(gates.results.gate5_authorization.passed).toBe(true);
  });

  test('Should match the actor case-insensitively', () => {
    fs.writeFileSync('.github/CODEOWNERS', '* @Ash\n');
    process.env.GITHUB_ACTOR = 'ASH';
    const gates = new ReleaseGates();
    gates.gate5Authorization();
    expect(gates.results.gate5_authorization.passed).toBe(true);
  });

  test('Should let a later ownerless entry override earlier owners', () => {
    fs.writeFileSync(
      '.github/CODEOWNERS',
      '* @ash\n/VERSION\n/CHANGELOG.md\n/scripts/\n/agents/\n'
    );
    process.env.GITHUB_ACTOR = 'ash';
    const gates = new ReleaseGates();
    gates.gate5Authorization();
    expect(gates.results.gate5_authorization.passed).toBe(false);
    expect(gates.results.gate5_authorization.status).toBe('missing');
  });

  test('Should not authorise an owner of an unrelated path', () => {
    fs.writeFileSync('.github/CODEOWNERS', '* @ash\n/website/ @webdev\n');
    process.env.GITHUB_ACTOR = 'webdev';
    const gates = new ReleaseGates();
    gates.gate5Authorization();
    expect(gates.results.gate5_authorization.passed).toBe(false);
  });

  test('Should fail for unauthorized actors', () => {
    process.env.GITHUB_ACTOR = 'unknown-user';
    const gates = new ReleaseGates();
    gates.gate5Authorization();
    expect(gates.results.gate5_authorization.passed).toBe(false);
  });

  test('Should not accept a caller-supplied owner list', () => {
    process.env.GITHUB_ACTOR = 'custom-maintainer';
    const gates = new ReleaseGates({ maintainers: ['custom-maintainer'] });
    gates.gate5Authorization();
    expect(gates.results.gate5_authorization.passed).toBe(false);
  });

  test('Should not treat a pattern that starts with @ as an owner', () => {
    fs.writeFileSync('.github/CODEOWNERS', '@mallory @ash\n');
    process.env.GITHUB_ACTOR = 'mallory';
    const gates = new ReleaseGates();
    gates.gate5Authorization();
    expect(gates.results.gate5_authorization.passed).toBe(false);
  });

  test('Should block with missing evidence when CODEOWNERS is absent', () => {
    fs.unlinkSync('.github/CODEOWNERS');
    process.env.GITHUB_ACTOR = 'ash';
    const gates = new ReleaseGates();
    gates.gate5Authorization();
    expect(gates.results.gate5_authorization.passed).toBe(false);
    expect(gates.results.gate5_authorization.status).toBe('missing');
    expect(gates.results.gate5_authorization.details.join(' ')).toMatch(/missing-evidence/);
  });

  test('Should block when CODEOWNERS lists no owners', () => {
    fs.writeFileSync('.github/CODEOWNERS', '# nobody\n');
    process.env.GITHUB_ACTOR = 'ash';
    const gates = new ReleaseGates();
    gates.gate5Authorization();
    expect(gates.results.gate5_authorization.passed).toBe(false);
    expect(gates.results.gate5_authorization.details.join(' ')).toMatch(/missing-evidence/);
  });
});

// ============================================================================
// GATE 6: Integrity Filter Tests
// ============================================================================

describe('GATE 6: Integrity Filter', () => {
  let binDir;

  beforeEach(() => {
    setupTestRepo();
    binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitleaks-bin-'));
  });

  afterEach(() => {
    process.chdir(ORIGINAL_CWD);
    fs.rmSync(binDir, { recursive: true, force: true });
  });

  const stubGitleaks = (detectExitCode) => {
    const file = path.join(binDir, 'gitleaks');
    // `version` must succeed; only the detect run carries the tested exit code.
    fs.writeFileSync(
      file,
      `#!/bin/sh\necho "$@" >> "$(dirname "$0")/args.log"\nexit ${detectExitCode}\n`
    );
    fs.chmodSync(file, 0o755);
    return file;
  };

  test('Should block with missing-tool when gitleaks is absent', () => {
    const gates = new ReleaseGates({ gitleaksPath: path.join(binDir, 'gitleaks') });
    gates.gate6IntegrityFilter();
    expect(gates.results.gate6_integrity.passed).toBe(false);
    expect(gates.results.gate6_integrity.status).toBe('missing');
    expect(gates.results.gate6_integrity.details.join(' ')).toMatch(/missing-tool/);
  });

  test('Should pass when gitleaks reports no secrets', () => {
    const gates = new ReleaseGates({ gitleaksPath: stubGitleaks(0) });
    gates.gate6IntegrityFilter();
    expect(gates.results.gate6_integrity.passed).toBe(true);
    const args = fs.readFileSync(path.join(binDir, 'args.log'), 'utf8');
    expect(args).toMatch(/dir \. --redact --no-banner/);
  });

  test('Should block when gitleaks reports detected secrets (reserved exit 42)', () => {
    const gates = new ReleaseGates({ gitleaksPath: stubGitleaks(42) });
    gates.gate6IntegrityFilter();
    expect(gates.results.gate6_integrity.passed).toBe(false);
    expect(gates.results.gate6_integrity.status).toBe('failed');
    expect(gates.results.gate6_integrity.details.join(' ')).toMatch(/potential secrets/);
  });

  test('Should distinguish a tool error (exit 1) from detected secrets', () => {
    const gates = new ReleaseGates({ gitleaksPath: stubGitleaks(1) });
    gates.gate6IntegrityFilter();
    expect(gates.results.gate6_integrity.passed).toBe(false);
    expect(gates.results.gate6_integrity.details.join(' ')).toMatch(/could not complete/);
  });
});

// ============================================================================
// GATE 8: Required Checks Tests
// ============================================================================

describe('GATE 8: Required checks', () => {
  beforeEach(() => {
    setupTestRepo();
  });

  afterEach(() => {
    process.chdir(ORIGINAL_CWD);
    delete process.env.INPUT_REQUIRED_CHECKS;
  });

  test('Should block with missing-check when none are named', () => {
    const gates = new ReleaseGates();
    gates.gate8RequiredChecks();
    expect(gates.results.gate8_required_checks.passed).toBe(false);
    expect(gates.results.gate8_required_checks.status).toBe('missing');
    expect(gates.results.gate8_required_checks.details.join(' ')).toMatch(/missing-check/);
  });

  test('Should read required checks from the target instructions', () => {
    fs.writeFileSync('AGENTS.md', '# Rules\n\nRequired checks: Lint, Jest\n');
    const gates = new ReleaseGates({
      reportedChecks: [
        { name: 'Lint', conclusion: 'SUCCESS' },
        { name: 'Jest', conclusion: 'SUCCESS' },
      ],
    });
    gates.gate8RequiredChecks();
    expect(gates.results.gate8_required_checks.passed).toBe(true);
    expect(gates.results.gate8_required_checks.details.join(' ')).toMatch(/Lint/);
  });

  test('Should read required checks from the environment', () => {
    process.env.INPUT_REQUIRED_CHECKS = 'Typecheck';
    const gates = new ReleaseGates({
      reportedChecks: [{ name: 'Typecheck', conclusion: 'SUCCESS' }],
    });
    gates.gate8RequiredChecks();
    expect(gates.results.gate8_required_checks.passed).toBe(true);
  });

  test('Should parse bold Required checks labels and strip backticks', () => {
    fs.writeFileSync('AGENTS.md', '**Required checks:** `Lint`\n');
    const gates = new ReleaseGates({
      reportedChecks: [{ name: 'Lint', conclusion: 'SUCCESS' }],
    });
    gates.gate8RequiredChecks();
    expect(gates.results.gate8_required_checks.passed).toBe(true);
    expect(gates.results.gate8_required_checks.details.join(' ')).not.toMatch(/`/);
  });

  test('Should fail closed when required checks have no run data', () => {
    process.env.INPUT_REQUIRED_CHECKS = 'Lint';
    const gates = new ReleaseGates();
    gates.gate8RequiredChecks();
    expect(gates.results.gate8_required_checks.passed).toBe(false);
    expect(gates.results.gate8_required_checks.details.join(' ')).toMatch(/unverified/);
  });

  test('Should not let a duplicate success mask a failure', () => {
    process.env.INPUT_REQUIRED_CHECKS = 'Lint';
    const gates = new ReleaseGates({
      reportedChecks: [
        { name: 'Lint', conclusion: 'SUCCESS' },
        { name: 'Lint', conclusion: 'FAILURE' },
      ],
    });
    gates.gate8RequiredChecks();
    expect(gates.results.gate8_required_checks.passed).toBe(false);
    expect(gates.results.gate8_required_checks.details.join(' ')).toMatch(/FAILURE/);
  });

  test('Should ignore Required checks examples inside code fences', () => {
    fs.writeFileSync('AGENTS.md', '# Rules\n\n```\nRequired checks: TotallyFakeCheck\n```\n');
    const gates = new ReleaseGates();
    gates.gate8RequiredChecks();
    expect(gates.results.gate8_required_checks.passed).toBe(false);
    expect(gates.results.gate8_required_checks.details.join(' ')).toMatch(/missing-check/);
  });

  test('Should report each check as passed, failed, skipped or missing', () => {
    process.env.INPUT_REQUIRED_CHECKS = 'Lint,Jest,CodeQL,Skipped';
    const gates = new ReleaseGates({
      reportedChecks: [
        { name: 'Lint', conclusion: 'SUCCESS' },
        { name: 'Jest', conclusion: 'FAILURE' },
        { name: 'Skipped', conclusion: 'SKIPPED' },
      ],
    });
    gates.gate8RequiredChecks();
    const details = gates.results.gate8_required_checks.details.join('\n');
    expect(details).toMatch(/Lint: passed/);
    expect(details).toMatch(/Jest: failed/);
    expect(details).toMatch(/CodeQL: missing/);
    expect(details).toMatch(/Skipped: skipped/);
    expect(gates.results.gate8_required_checks.passed).toBe(false);
  });
});

// ============================================================================
// SUMMARY
// ============================================================================

describe('Gate summary', () => {
  beforeEach(() => {
    setupTestRepo();
  });

  afterEach(() => {
    process.chdir(ORIGINAL_CWD);
  });

  test('Should list every gate with one of the five states', () => {
    const gates = new ReleaseGates();
    gates.gate2AgenticScore();
    const summary = gates.summary();
    expect(summary.map((line) => line.gate)).toEqual([
      'gate1_preflight',
      'gate2_agentic',
      'gate3_version',
      'gate4_tag_unique',
      'gate5_authorization',
      'gate6_integrity',
      'gate7_approval',
      'gate8_required_checks',
    ]);
    for (const line of summary) {
      expect(line.status).toMatch(/^(passed|failed|missing|skipped|pending|not-applicable)$/);
    }
  });

  test('Should report a successful gate as passed', () => {
    const gates = new ReleaseGates();
    gates.gate1Preflight();
    gates.gate3VersionConsistency();
    gates.gate4TagUniqueness();
    const byGate = Object.fromEntries(gates.summary().map((line) => [line.gate, line.status]));
    expect(byGate.gate1_preflight).toBe('passed');
    expect(byGate.gate3_version).toBe('passed');
    expect(byGate.gate4_tag_unique).toBe('passed');
  });
});

// ============================================================================
// GATE 7: Approval Enforcement Tests
// ============================================================================

describe('GATE 7: Approval Enforcement', () => {
  beforeEach(() => {
    setupTestRepo();
  });

  afterEach(() => {
    process.chdir(ORIGINAL_CWD);
  });

  test('Should auto-approve patch releases', () => {
    process.env.INPUT_SCOPE = 'patch';
    const gates = new ReleaseGates();
    gates.gate7ApprovalEnforcement();
    expect(gates.results.gate7_approval.passed).toBe(true);
  });

  test('Should require approval for minor releases', () => {
    process.env.INPUT_SCOPE = 'minor';
    const gates = new ReleaseGates();
    gates.gate7ApprovalEnforcement();
    expect(gates.results.gate7_approval.passed).toBe(false);
    expect(gates.results.gate7_approval.details[0]).toMatch(/requires.*1.*approval/i);
  });

  test('Should require 2+ approvals for major releases', () => {
    process.env.INPUT_SCOPE = 'major';
    const gates = new ReleaseGates();
    gates.gate7ApprovalEnforcement();
    expect(gates.results.gate7_approval.passed).toBe(false);
    expect(gates.results.gate7_approval.details[0]).toMatch(/requires.*2.*approval/i);
  });
});

// ============================================================================
// Audit Logs
// ============================================================================

describe('Audit logs', () => {
  let logDir;
  let savedStateHome;
  let savedLogDir;
  let savedRepository;

  beforeEach(() => {
    setupTestRepo();
    logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-log-'));
    savedStateHome = process.env.XDG_STATE_HOME;
    savedLogDir = process.env.RELEASE_AGENT_LOG_DIR;
    savedRepository = process.env.GITHUB_REPOSITORY;
  });

  afterEach(() => {
    process.chdir(ORIGINAL_CWD);
    if (savedStateHome === undefined) delete process.env.XDG_STATE_HOME;
    else process.env.XDG_STATE_HOME = savedStateHome;
    if (savedLogDir === undefined) delete process.env.RELEASE_AGENT_LOG_DIR;
    else process.env.RELEASE_AGENT_LOG_DIR = savedLogDir;
    if (savedRepository === undefined) delete process.env.GITHUB_REPOSITORY;
    else process.env.GITHUB_REPOSITORY = savedRepository;
    fs.rmSync(logDir, { recursive: true, force: true });
  });

  test('Should write outside the repository by default', () => {
    // The override wins over XDG_STATE_HOME, so clear an inherited one.
    delete process.env.RELEASE_AGENT_LOG_DIR;
    process.env.XDG_STATE_HOME = logDir;
    const gates = new ReleaseGates();
    expect(gates.config.logDir).toBe(path.join(logDir, 'lightspeedwp', 'release-agent'));
  });

  test('Should record the resolved repository in the audit log', () => {
    process.env.RELEASE_AGENT_LOG_DIR = logDir;
    process.env.GITHUB_REPOSITORY = 'acme/widgets';
    const gates = new ReleaseGates();
    const logPath = gates.saveAuditLog();
    const record = JSON.parse(fs.readFileSync(logPath, 'utf-8'));
    expect(record.repository).toBe('acme/widgets');
  });

  test('Should honour RELEASE_AGENT_LOG_DIR', () => {
    process.env.RELEASE_AGENT_LOG_DIR = logDir;
    const gates = new ReleaseGates();
    expect(gates.config.logDir).toBe(logDir);
  });

  test('Should ignore a relative XDG_STATE_HOME', () => {
    delete process.env.RELEASE_AGENT_LOG_DIR;
    process.env.XDG_STATE_HOME = 'state';
    const gates = new ReleaseGates();
    expect(gates.config.logDir).toBe(
      path.join(os.homedir(), '.local', 'state', 'lightspeedwp', 'release-agent')
    );
  });

  test('Should refuse a relative RELEASE_AGENT_LOG_DIR', () => {
    process.env.RELEASE_AGENT_LOG_DIR = 'logs';
    expect(() => new ReleaseGates()).toThrow(/must be an absolute path/);
  });

  test('Should keep concurrent audit records', () => {
    process.env.RELEASE_AGENT_LOG_DIR = logDir;
    const gates = new ReleaseGates();
    gates.saveAuditLog();
    gates.saveAuditLog();
    expect(fs.readdirSync(logDir).length).toBe(2);
  });

  test('Should redact a bare GitHub token', () => {
    const gates = new ReleaseGates();
    const token = `ghp_${'a'.repeat(36)}`;
    expect(gates.redactSecrets(`value ${token}`)).not.toContain(token);
  });

  test('Should write the audit log outside the repository', () => {
    process.env.RELEASE_AGENT_LOG_DIR = logDir;
    const gates = new ReleaseGates();
    gates.gate1Preflight();
    const logPath = gates.saveAuditLog();
    expect(path.dirname(logPath)).toBe(logDir);
    expect(logPath.startsWith(process.cwd())).toBe(false);
    expect(JSON.parse(fs.readFileSync(logPath, 'utf8')).repository).toBeTruthy();
  });

  test('Should redact secrets in the audit log', () => {
    process.env.RELEASE_AGENT_LOG_DIR = logDir;
    const gates = new ReleaseGates();
    gates.results.gate1_preflight.details = ['token=abc123secret'];
    const log = JSON.parse(fs.readFileSync(gates.saveAuditLog(), 'utf8'));
    expect(JSON.stringify(log)).not.toMatch(/abc123secret/);
    expect(JSON.stringify(log)).toMatch(/\[REDACTED\]/);
  });
});

// ============================================================================
// All Gates Integration Tests
// ============================================================================

describe('All Gates Integration', () => {
  let binDir;

  beforeEach(() => {
    setupTestRepo();
    binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'all-gates-bin-'));
    process.env.GITHUB_ACTOR = 'ash';
    process.env.INPUT_SCOPE = 'patch';
    process.env.INPUT_REQUIRED_CHECKS = 'Lint';
    fs.mkdirSync('.github', { recursive: true });
    fs.writeFileSync('.github/CODEOWNERS', '* @ash\n');
    execSync('git add .github/CODEOWNERS && git commit -qm "codeowners"');
  });

  afterEach(() => {
    process.chdir(ORIGINAL_CWD);
    delete process.env.INPUT_REQUIRED_CHECKS;
    fs.rmSync(binDir, { recursive: true, force: true });
  });

  test('Should pass all gates for valid patch release', () => {
    const gitleaks = path.join(binDir, 'gitleaks');
    fs.writeFileSync(gitleaks, '#!/bin/sh\nexit 0\n');
    fs.chmodSync(gitleaks, 0o755);
    const gates = new ReleaseGates({
      gitleaksPath: gitleaks,
      reportedChecks: [{ name: 'Lint', conclusion: 'SUCCESS' }],
    });
    const result = gates.runAllGates();
    expect(result).toBe(true);
    expect(gates.getResults().passed).toBe(true);
  });

  test('Should block a minor release without approvals and keep every surface consistent', () => {
    process.env.INPUT_SCOPE = 'minor';
    const gitleaks = path.join(binDir, 'gitleaks');
    fs.writeFileSync(gitleaks, '#!/bin/sh\nexit 0\n');
    fs.chmodSync(gitleaks, 0o755);
    const logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-'));
    const gates = new ReleaseGates({
      gitleaksPath: gitleaks,
      logDir,
      reportedChecks: [{ name: 'Lint', conclusion: 'SUCCESS' }],
    });
    const ok = gates.runAllGates();
    const log = JSON.parse(fs.readFileSync(gates.saveAuditLog(), 'utf8'));
    expect(ok).toBe(false);
    expect(ok).toBe(gates.getResults().passed);
    expect(log.outcome).toBe('FAILED');
    expect(gates.results.gate7_approval.status).toBe('pending');
    fs.rmSync(logDir, { recursive: true, force: true });
  });

  test('Should pass a minor release when approvals are supplied', () => {
    process.env.INPUT_SCOPE = 'minor';
    const gitleaks = path.join(binDir, 'gitleaks');
    fs.writeFileSync(gitleaks, '#!/bin/sh\nexit 0\n');
    fs.chmodSync(gitleaks, 0o755);
    const logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-'));
    const gates = new ReleaseGates({
      gitleaksPath: gitleaks,
      logDir,
      approvals: ['reviewer1'],
      reportedChecks: [{ name: 'Lint', conclusion: 'SUCCESS' }],
    });
    expect(gates.runAllGates()).toBe(true);
    expect(gates.getResults().passed).toBe(true);
    expect(gates.results.gate7_approval.status).toBe('passed');
    fs.rmSync(logDir, { recursive: true, force: true });
  });

  test('Should fail fast on gate1 failure', () => {
    execSync('git checkout -b main');
    const gates = new ReleaseGates();
    const result = gates.runAllGates();
    expect(result).toBe(false);
    expect(gates.failedAt).toBe('gate1');
    // Gates after the failure never ran, so they are skipped, not failed.
    const statuses = Object.fromEntries(gates.summary().map((line) => [line.gate, line.status]));
    expect(statuses.gate3_version).toBe('skipped');
    expect(statuses.gate8_required_checks).toBe('skipped');
  });

  test('Should block when no required checks are named', () => {
    delete process.env.INPUT_REQUIRED_CHECKS;
    const gitleaks = path.join(binDir, 'gitleaks');
    fs.writeFileSync(gitleaks, '#!/bin/sh\nexit 0\n');
    fs.chmodSync(gitleaks, 0o755);
    const gates = new ReleaseGates({ gitleaksPath: gitleaks });
    const result = gates.runAllGates();
    expect(result).toBe(false);
    expect(gates.failedAt).toBe('gate8');
  });

  test('Should fail fast on authorization failure', () => {
    process.env.GITHUB_ACTOR = 'unauthorized';
    const gates = new ReleaseGates();
    const result = gates.runAllGates();
    expect(result).toBe(false);
    expect(gates.failedAt).toBe('gate5');
  });

  test('Should save audit log', () => {
    const logDir = path.join(TMP_DIR, '.test-logs');
    const gates = new ReleaseGates({ logDir });
    gates.runAllGates();
    gates.saveAuditLog();

    const files = fs.readdirSync(logDir);
    expect(files.length).toBeGreaterThan(0);

    const log = JSON.parse(fs.readFileSync(path.join(logDir, files[0]), 'utf-8'));
    expect(log.timestamp).toBeDefined();
    expect(log.actor).toBeDefined();
    expect(log.outcome).toBeDefined();
  });

  test('Should record failed gate in audit log', () => {
    process.env.GITHUB_ACTOR = 'unauthorized';
    const logDir = path.join(TMP_DIR, '.test-logs-fail');
    const gates = new ReleaseGates({ logDir });
    gates.runAllGates();
    gates.saveAuditLog();

    const files = fs.readdirSync(logDir);
    const log = JSON.parse(fs.readFileSync(path.join(logDir, files[0]), 'utf-8'));
    expect(log.outcome).toBe('FAILED');
    expect(log.failedAt).toBe('gate5');
  });
});

// ============================================================================
// Security Tests
// ============================================================================

describe('Security', () => {
  test('Should redact secrets in logs', () => {
    const gates = new ReleaseGates();
    const text = 'token=your-token password=your-password api-key=your-api-key';
    const redacted = gates.redactSecrets(text);
    expect(redacted).toMatch(/\[REDACTED\]/);
    expect(redacted).not.toMatch(/your-token/);
    expect(redacted).not.toMatch(/your-password/);
  });

  test('Should not expose tokens', () => {
    const gates = new ReleaseGates();
    const text = 'GITHUB_TOKEN=your-token';
    const redacted = gates.redactSecrets(text);
    expect(redacted).toMatch(/\[REDACTED\]/);
  });

  test('Should not expose API keys', () => {
    const gates = new ReleaseGates();
    const text = 'api_key=your-api-key';
    const redacted = gates.redactSecrets(text);
    expect(redacted).toMatch(/\[REDACTED\]/);
  });
});

// ============================================================================
// Error Handling Tests
// ============================================================================

describe('Error Handling', () => {
  test('Should provide meaningful error messages', () => {
    setupTestRepo();
    execSync('git checkout -b main');
    const gates = new ReleaseGates();
    gates.gate1Preflight();
    const details = gates.results.gate1_preflight.details.join('\n');
    expect(details).toMatch(/not on develop/i);
    process.chdir(ORIGINAL_CWD);
  });

  test('Should suggest fixes', () => {
    setupTestRepo();
    fs.unlinkSync('VERSION');
    const gates = new ReleaseGates();
    gates.runAllGates();
    const log = gates.getResults();
    expect(log.passed).toBe(false);
    process.chdir(ORIGINAL_CWD);
  });
});

describe('Repository identifier', () => {
  test('Should prefer GITHUB_REPOSITORY from the environment', () => {
    expect(
      ReleaseGates.resolveRepositoryIdentifier({
        cwd: '/tmp/anywhere/.github',
        env: { GITHUB_REPOSITORY: 'acme/widgets' },
        remoteUrl: 'https://github.com/other/repo.git',
      })
    ).toBe('acme/widgets');
  });

  test('Should resolve owner and name from the origin remote', () => {
    expect(
      ReleaseGates.resolveRepositoryIdentifier({
        cwd: '/tmp/anywhere/pr-4449',
        env: {},
        remoteUrl: 'https://github.com/lightspeedwp/.github.git',
      })
    ).toBe('lightspeedwp/.github');
    expect(
      ReleaseGates.resolveRepositoryIdentifier({
        cwd: '/tmp/anywhere/pr-4449',
        env: {},
        remoteUrl: 'git@github.com:acme/widgets.git',
      })
    ).toBe('acme/widgets');
    expect(
      ReleaseGates.resolveRepositoryIdentifier({
        cwd: '/tmp/anywhere/pr-4449',
        env: {},
        remoteUrl: 'https://github.com:443/acme/widgets.git',
      })
    ).toBe('acme/widgets');
  });

  test('Should map a local .github clone without a remote to the canonical identifier', () => {
    expect(
      ReleaseGates.resolveRepositoryIdentifier({
        cwd: '/tmp/anywhere/.github',
        env: {},
        remoteUrl: null,
      })
    ).toBe('lightspeedwp/.github');
  });

  test('Should fall back to the directory name for other local clones', () => {
    expect(
      ReleaseGates.resolveRepositoryIdentifier({
        cwd: '/tmp/anywhere/my-plugin',
        env: {},
        remoteUrl: null,
      })
    ).toBe('my-plugin');
  });
});

// ============================================================================
// Hardened behaviours from review (fail-closed and authorization)
// ============================================================================

describe('Hardened gate behaviours', () => {
  beforeEach(() => {
    setupTestRepo();
  });

  afterEach(() => {
    process.chdir(ORIGINAL_CWD);
  });

  test.each([
    ['**/package.json', 'package.json', true],
    ['**/package.json', 'deep/dir/package.json', true],
    ['/scripts/**', 'scripts/workflows/release/run-release-with-gates.cjs', true],
    ['/agents/**/gates/*.cjs', 'agents/release-agent/gates/release-gates.cjs', true],
    ['*.md', 'docs/CHANGELOG.md', true],
    ['/website/', 'website/src/index.js', true],
    ['/website', 'CHANGELOG.md', false],
    ['/scripts/*', 'scripts/workflows/release/run-release-with-gates.cjs', false],
    ['/scripts/*', 'scripts/foo.cjs', true],
  ])('CODEOWNERS pattern %s matches %s: %s', (pattern, target, expected) => {
    expect(new ReleaseGates().codeownersPatternMatches(pattern, target)).toBe(expected);
  });

  test('Should fail when the release tag exists only on origin', () => {
    const origin = fs.mkdtempSync(path.join(os.tmpdir(), 'release-gates-origin-'));
    try {
      execSync(`git init --bare -q "${origin}"`);
      execSync(`git remote add origin "${origin}"`);
      execSync('git tag -m "remote tag" --no-sign v1.0.1');
      execSync('git push -q origin v1.0.1');
      execSync('git tag -d v1.0.1');
      const gates = new ReleaseGates();
      gates.gate4TagUniqueness();
      expect(gates.results.gate4_tag_unique.passed).toBe(false);
      expect(gates.results.gate4_tag_unique.details.join(' ')).toMatch(/already exists on origin/);
    } finally {
      fs.rmSync(origin, { recursive: true, force: true });
    }
  });

  test('Should pass when origin exists but has no such tag', () => {
    const origin = fs.mkdtempSync(path.join(os.tmpdir(), 'release-gates-origin-'));
    try {
      execSync(`git init --bare -q "${origin}"`);
      execSync(`git remote add origin "${origin}"`);
      const gates = new ReleaseGates();
      gates.gate4TagUniqueness();
      expect(gates.results.gate4_tag_unique.passed).toBe(true);
      expect(gates.results.gate4_tag_unique.details.join(' ')).toMatch(
        /absent locally and on origin/
      );
    } finally {
      fs.rmSync(origin, { recursive: true, force: true });
    }
  });

  test('Should parse INPUT_APPROVALS and count repeated approvals once', () => {
    process.env.INPUT_SCOPE = 'minor';
    process.env.INPUT_APPROVALS = 'Reviewer1, reviewer1;reviewer2';
    const gates = new ReleaseGates();
    gates.gate7ApprovalEnforcement();
    expect(gates.results.gate7_approval.passed).toBe(true);
    expect(gates.results.gate7_approval.details.join(' ')).toMatch(/2 approval/);
  });

  test('Should honour a requiredApprovals override', () => {
    process.env.INPUT_SCOPE = 'patch';
    const gates = new ReleaseGates({ requiredApprovals: { patch: 1, minor: 1, major: 2 } });
    gates.gate7ApprovalEnforcement();
    expect(gates.results.gate7_approval.passed).toBe(false);
    expect(gates.results.gate7_approval.status).toBe('pending');
  });

  test('Should block a required check that is still pending', () => {
    process.env.INPUT_REQUIRED_CHECKS = 'Lint';
    const gates = new ReleaseGates({ reportedChecks: [{ name: 'Lint', state: 'pending' }] });
    gates.gate8RequiredChecks();
    expect(gates.results.gate8_required_checks.passed).toBe(false);
  });

  test('Should normalise lowercase conclusions and accept NEUTRAL', () => {
    process.env.INPUT_REQUIRED_CHECKS = 'Lint,Neutral';
    const gates = new ReleaseGates({
      reportedChecks: [
        { name: 'Lint', conclusion: 'success' },
        { name: 'Neutral', conclusion: 'neutral' },
      ],
    });
    gates.gate8RequiredChecks();
    expect(gates.results.gate8_required_checks.passed).toBe(true);
  });

  test('Should not let a duplicate failure be masked by a later success', () => {
    process.env.INPUT_REQUIRED_CHECKS = 'Lint';
    const gates = new ReleaseGates({
      reportedChecks: [
        { name: 'Lint', conclusion: 'FAILURE' },
        { name: 'Lint', conclusion: 'SUCCESS' },
      ],
    });
    gates.gate8RequiredChecks();
    expect(gates.results.gate8_required_checks.passed).toBe(false);
  });

  test('Should ignore an advisory gate failure in the shared outcome', () => {
    const gates = new ReleaseGates();
    for (const result of Object.values(gates.results)) result.passed = true;
    gates.results.gate2_agentic.passed = false;
    expect(gates.getResults().passed).toBe(true);
    expect(gates.evaluateOutcome()).toEqual({ passed: true, failedAt: null, outcome: 'SUCCESS' });
  });

  test('Should record a throwing gate as failed and stop the run', () => {
    const gates = new ReleaseGates();
    jest.spyOn(gates, 'gate3VersionConsistency').mockImplementation(() => {
      throw new Error('boom');
    });
    expect(gates.runAllGates()).toBe(false);
    expect(gates.results.gate3_version.status).toBe('failed');
    expect(gates.results.gate3_version.details.join(' ')).toMatch(/boom/);
    expect(gates.failedAt).toBe('gate3');
  });
});
