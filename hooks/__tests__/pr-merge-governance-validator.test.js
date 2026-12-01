/**
 * The merge-governance hook must emit valid JSON and fail closed when PR data
 * cannot be fetched. A stub `gh` on PATH keeps the test hermetic.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const repoRoot = path.resolve(__dirname, '../..');
const hook = path.join(repoRoot, 'hooks/pr-merge-governance-validator.sh');

function runHook({ ghBody, ghFails = false } = {}) {
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-governance-'));
  try {
    const bin = path.join(tree, 'bin');
    fs.mkdirSync(bin, { recursive: true });
    const stub = path.join(bin, 'gh');
    const payload = ghBody === undefined ? '{}' : JSON.stringify(ghBody);
    fs.writeFileSync(
      stub,
      '#!/bin/bash\nif [ "$GH_FAIL" = "1" ]; then exit 1; fi\nprintf "%s" "$GH_PAYLOAD"\n'
    );
    fs.chmodSync(stub, 0o755);
    const input = JSON.stringify({ tool_input: { command: 'gh pr merge 4146 --squash' } });
    // The hook calls `git rev-parse --show-toplevel`; give it a real git root.
    spawnSync('git', ['init', '-q'], { cwd: tree });
    const result = spawnSync('bash', [hook], {
      cwd: tree,
      input,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        GH_FAIL: ghFails ? '1' : '0',
        GH_PAYLOAD: payload,
      },
    });
    return { status: result.status, output: result.stdout + result.stderr };
  } finally {
    fs.rmSync(tree, { recursive: true, force: true });
  }
}

describe('pr-merge-governance-validator', () => {
  it('fails closed with valid JSON when PR data cannot be fetched', () => {
    const { status, output } = runHook({ ghFails: true });
    expect(status).toBe(0);
    const decision = JSON.parse(output);
    expect(decision.continue).toBe(false);
    expect(decision.stopReason).toMatch(/could not fetch/);
  });

  it('emits valid JSON for a blocked merge with special characters', () => {
    const { output } = runHook({
      ghBody: { body: '## Summary\n\nNo linked issues', headRefName: 'fix/weird"name\\test' },
    });
    const decision = JSON.parse(output);
    expect(decision.continue).toBe(false);
    expect(decision.stopReason).toContain('PR merge blocked');
  });

  it('emits parseable JSON containing newlines and quotes from the reasons', () => {
    const { output } = runHook({
      ghBody: { body: 'plain body with "quotes"', headRefName: 'fix/topic' },
    });
    const decision = JSON.parse(output);
    expect(decision.continue).toBe(false);
    expect(decision.systemMessage).toContain('Fix the PR by:');
  });

  it('does not request the unsupported template JSON field', () => {
    expect(fs.readFileSync(hook, 'utf8')).not.toContain('body,headRefName,template');
  });
});
