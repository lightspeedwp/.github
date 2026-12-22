#!/usr/bin/env node

/**
 * Phase 5A Release Agent Integration — Wraps Phase 4 with Safety Gates
 *
 * Flow:
 *   1. Import ReleaseGates class
 *   2. Run all safety gates
 *   3. If gates pass, call Phase 4 run-release-agent.cjs
 *   4. If gates fail, provide actionable error message
 *
 * Design: AUGMENT approach (no Phase 4 changes)
 */

const path = require('path');
const { execFileSync } = require('child_process');

let ReleaseGates;
try {
  ReleaseGates = require('../../../agents/release-agent/gates/release-gates.cjs');
} catch (err) {
  // Never fall through to Phase 4 without the gates: a missing module is a
  // configuration error, so the release stops instead of running unprotected.
  console.error(`❌ ReleaseGates module could not be loaded: ${err.message}`);
  process.exit(1);
}

function log(message, level = 'INFO') {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] ${level}: ${message}`);
}

function callPhase4() {
  log('Calling Phase 4 release agent (run-release-agent.cjs)');
  const phase4Script = path.join(__dirname, 'run-release-agent.cjs');
  try {
    execFileSync(process.execPath, [phase4Script], {
      stdio: 'inherit',
      encoding: 'utf-8',
      env: process.env,
    });
    log('✅ Phase 4 release agent completed successfully');
    return true;
  } catch (err) {
    log(`❌ Phase 4 release agent failed: ${err.message}`, 'ERROR');
    throw err;
  }
}

/**
 * Check runs for this commit, so Gate 8 verifies real CI results instead of
 * trusting names alone. INPUT_REPORTED_CHECKS (JSON) wins for local runs;
 * otherwise GitHub Actions supplies the repository and SHA. Without data the
 * gate fails closed with "unverified".
 * @returns {Array<{name: string, conclusion: string|null, status: string}>}
 */
function fetchReportedChecks() {
  if (process.env.INPUT_REPORTED_CHECKS) {
    try {
      const parsed = JSON.parse(process.env.INPUT_REPORTED_CHECKS);
      if (!Array.isArray(parsed)) {
        log('INPUT_REPORTED_CHECKS must be a JSON array of checks', 'WARN');
        return [];
      }
      return parsed;
    } catch (err) {
      log(`INPUT_REPORTED_CHECKS is not valid JSON: ${err.message}`, 'WARN');
      return [];
    }
  }
  const repo = process.env.GITHUB_REPOSITORY;
  const sha = process.env.GITHUB_SHA;
  if (!repo || !sha) return [];
  try {
    // --paginate covers repositories with more than one page of check runs;
    // @tsv keeps each page line-parseable.
    const raw = execFileSync(
      'gh',
      [
        'api',
        `repos/${repo}/commits/${sha}/check-runs?per_page=100&filter=latest`,
        '--paginate',
        '--jq',
        '.check_runs[] | [.name, (.conclusion // .status // ""), .status] | @tsv',
      ],
      { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 }
    );
    return raw
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [name, conclusion, status] = line.split('\t');
        return { name, conclusion: conclusion || null, status };
      });
  } catch (err) {
    log(`Could not read check runs for ${sha}: ${String(err.message).split('\n')[0]}`, 'WARN');
    return [];
  }
}

async function runWithGates() {
  const dryRun = process.env.INPUT_DRY_RUN === 'true';
  const scope = process.env.INPUT_SCOPE || 'patch';

  log(`🚀 Starting Phase 5A Release Agent with Safety Gates`);
  log(`   Scope: ${scope}, Dry-run: ${dryRun}`);

  const gates = new ReleaseGates({
    verbose: process.env.VERBOSE === 'true',
  });
  // Gate 8 verifies the named checks against real check runs when available.
  if (gates.readRequiredChecks().length > 0 && (gates.config.reportedChecks || []).length === 0) {
    gates.config.reportedChecks = fetchReportedChecks();
  }

  log('Running safety gates validation...');
  let allGatesPassed;
  try {
    allGatesPassed = gates.runAllGates();
  } finally {
    // The audit record is written even when a gate throws; a write failure
    // must not mask the gate error.
    try {
      gates.saveAuditLog();
    } catch (err) {
      log(`Audit log could not be written: ${err.message}`, 'WARN');
    }
  }

  if (!allGatesPassed) {
    log('❌ Release blocked: Safety gates failed', 'ERROR');
    log('');
    log('Gate Status Summary:', 'INFO');
    for (const line of gates.summary()) {
      const status = line.status.toUpperCase();
      console.log(`  ${status}${line.advisory ? ' (advisory)' : ''} — ${line.gate}`);
      line.details.forEach((detail) => console.log(`       ${detail}`));
    }

    log('');
    log('Suggestions:', 'INFO');
    if (gates.failedAt === 'gate1') {
      log('  1. Ensure you are on the develop branch');
      log('  2. Commit any uncommitted changes');
      log('  3. Verify VERSION and CHANGELOG.md files exist');
    } else if (gates.failedAt === 'gate7') {
      log('  1. Supply the required approvals (INPUT_APPROVALS for minor/major)');
    }

    log('');
    log('Break-glass:', 'INFO');
    log('  A direct Phase 4 run bypasses these gates and must be recorded in the release issue:');
    log(`  npm run release -- --scope=${scope}`, 'CODE');

    process.exit(1);
  }

  log('✅ All safety gates passed!');

  if (dryRun) {
    log('ℹ️  Dry-run mode: Exiting without calling Phase 4');
    log('📋 To proceed with actual release, run without --dry-run flag');
    process.exit(0);
  }

  log('');
  log('Proceeding to Phase 4 release workflow...');
  log('');

  try {
    callPhase4();
    process.exit(0);
  } catch {
    process.exit(1);
  }
}

(async () => {
  try {
    await runWithGates();
  } catch (err) {
    log(`Unexpected error: ${err.message}`, 'ERROR');
    log(err.stack, 'ERROR');
    process.exit(1);
  }
})();
