/**
 * @jest-environment node
 */
/**
 * Control-flow tests for scripts/workflows/release/run-release-with-gates.cjs.
 *
 * Runs the real wrapper against a stubbed gates module in a temp tree, so the
 * wrapper's own logic (dry-run, failure reporting, audit write) is exercised
 * without touching the release agent.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const wrapperSource = path.join(__dirname, '..', 'run-release-with-gates.cjs');

function makeFixture({ gatesPass }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-wrapper-'));
  const wrapperDir = path.join(dir, 'scripts', 'workflows', 'release');
  fs.mkdirSync(wrapperDir, { recursive: true });
  fs.copyFileSync(wrapperSource, path.join(wrapperDir, 'run-release-with-gates.cjs'));

  const gatesDir = path.join(dir, 'agents', 'release-agent', 'gates');
  fs.mkdirSync(gatesDir, { recursive: true });
  fs.writeFileSync(
    path.join(gatesDir, 'release-gates.cjs'),
    `module.exports = class {
  constructor() { this.failedAt = ${gatesPass ? 'null' : "'gate1'"}; this.config = {}; }
  readRequiredChecks() { return []; }
  runAllGates() { return ${gatesPass}; }
  saveAuditLog() {
    require('fs').writeFileSync(${JSON.stringify(path.join(dir, 'audit-written'))}, 'yes');
    return 'audit.json';
  }
  summary() {
    return [{
      gate: 'gate1_preflight',
      status: '${gatesPass ? 'passed' : 'failed'}',
      advisory: false,
      details: ['stub detail'],
    }];
  }
};`
  );
  fs.writeFileSync(
    path.join(wrapperDir, 'run-release-agent.cjs'),
    `require('fs').writeFileSync(${JSON.stringify(path.join(dir, 'phase4-called'))}, 'yes');`
  );
  return dir;
}

function runWrapper(dir, env = {}) {
  return spawnSync(
    process.execPath,
    [path.join(dir, 'scripts', 'workflows', 'release', 'run-release-with-gates.cjs')],
    {
      env: { ...process.env, ...env },
      encoding: 'utf8',
      timeout: 60000,
    }
  );
}

test('dry-run exits 0 after the gates pass and does not call Phase 4', () => {
  const dir = makeFixture({ gatesPass: true });
  try {
    const result = runWrapper(dir, { INPUT_DRY_RUN: 'true', INPUT_SCOPE: 'patch' });
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/Dry-run mode/);
    expect(fs.existsSync(path.join(dir, 'phase4-called'))).toBe(false);
    expect(fs.existsSync(path.join(dir, 'audit-written'))).toBe(true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a gate failure exits 1, prints the summary and still writes an audit log', () => {
  const dir = makeFixture({ gatesPass: false });
  try {
    const result = runWrapper(dir, { INPUT_DRY_RUN: 'false', INPUT_SCOPE: 'patch' });
    expect(result.status).toBe(1);
    expect(result.stdout).toMatch(/Release blocked/);
    expect(result.stdout).toMatch(/gate1_preflight/);
    expect(result.stdout).toMatch(/stub detail/);
    expect(fs.existsSync(path.join(dir, 'audit-written'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'phase4-called'))).toBe(false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
