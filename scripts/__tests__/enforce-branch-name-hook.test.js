/**
 * @jest-environment node
 *
 * Contract tests for the PreToolUse branch guard,
 * .claude/hooks/enforce-branch-name.mjs (spec 018, contracts/hooks.md).
 *
 * Each case spawns the real hook with a tool-call payload inside a temporary
 * repository. Exit 2 means refused, exit 0 means allowed.
 */

const fs = require('fs');
const { spawnSync } = require('child_process');
const path = require('path');
const os = require('os');
const { GUARD, createFixture, runBash, runGuard } = require('./helpers/claude-hook-harness');

jest.setTimeout(30000);

/**
 * The environment that makes the guard fault.
 *
 * `NODE_ENV: 'test'` is stated rather than inherited: `loadValidator` honours the
 * fault flag only in test mode, so a constant that left it out was relying on
 * whatever Jest happened to set in the ambient environment.
 *
 * At file scope because a fault test in one describe block asserts on a write in
 * another, and a per-block constant makes that look like it needs duplicating.
 */
const FAULT = { NODE_ENV: 'test', LS_GUARD_FORCE_FAULT: '1' };

let fx;

beforeEach(() => {
  fx = createFixture();
});

afterEach(() => {
  fx.cleanup();
});

const mcp = (name, input) => ({
  tool_name: `mcp__github__${name}`,
  tool_input: { owner: 'lightspeedwp', repo: '.github', ...input },
});

describe('naming and the session placeholder (T008)', () => {
  test('refuses a commit on the chore/session-* placeholder', () => {
    fx.branch('chore/session-abc123');
    const run = runBash(fx, 'git commit -m "x"');
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/session placeholder/);
  });

  test('refuses pushing a claude/* branch', () => {
    fx.branch('claude/foo');
    expect(runBash(fx, 'git push -u origin claude/foo').status).toBe(2);
  });

  test('allows deleting a remote claude/* branch', () => {
    expect(runBash(fx, 'git push origin --delete claude/foo').status).toBe(0);
  });

  // `git branch -m old new` renames old. When that is not the checked-out branch
  // the session stays put, and the following commit is judged on the branch it is
  // actually on.
  test('does not treat a rename of another branch as moving the session', () => {
    fx.branch('main');
    fx.git('branch', 'legacy-thing');
    const run = runBash(fx, 'git branch -m legacy-thing feat/good-name && git commit -m "x"');
    // main is still checked out, so the commit is still refused.
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/'main' is protected/);
  });

  // `git checkout <path>` restores a file; HEAD does not move.
  test('does not treat a file checkout as a branch switch', () => {
    fx.branch('main');
    fx.write('docs/guide.md', '# Changed\n', { stage: false });
    const run = runBash(fx, 'git checkout docs/guide.md && git commit -m "x"');
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/'main' is protected/);
  });

  test('still treats a real branch checkout as a switch', () => {
    fx.branch('main');
    fx.git('branch', 'feat/good-name');
    const run = runBash(fx, 'git checkout feat/good-name && git commit -m "x"');
    // The session moved off main, so the commit on the feature branch is allowed.
    expect(run.status).toBe(0);
  });

  test('allows rename then commit in one command', () => {
    fx.branch('chore/session-abc123');
    const run = runBash(fx, 'git branch -m feat/good-name && git commit -m "x"');
    expect(run.status).toBe(0);
  });

  test('ignores branch names inside quoted commit messages', () => {
    fx.branch('feat/good-name');
    expect(runBash(fx, 'git commit -m "move off claude/x-y and copilot/z"').status).toBe(0);
    expect(runBash(fx, "git commit -m 'git push origin claude/x'").status).toBe(0);
  });

  test('ignores branch names inside here-documents', () => {
    fx.branch('feat/good-name');
    const command = "git commit -F - <<'EOF'\ngit checkout -b claude/x\nEOF";
    expect(runBash(fx, command).status).toBe(0);
  });

  test('refuses creating a branch with an unauthorised type', () => {
    const run = runBash(fx, 'git checkout -b feature/thing');
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/Branch creation blocked/);
  });

  test('refuses renaming to a forbidden prefix', () => {
    expect(runBash(fx, 'git branch -m claude/new-name').status).toBe(2);
    expect(runBash(fx, 'git switch -c openai/some-thing').status).toBe(2);
  });
});

describe('refusal message (FR-011)', () => {
  test('starts with "Branch guard:" so the SC-007 transcript search finds it', () => {
    const run = runBash(fx, 'git checkout -b feature/thing');
    expect(run.status).toBe(2);
    expect(run.stderr.split('\n')[0]).toMatch(/^Branch guard: /);
  });

  test('leaves out a suggestion that would itself fail the validator (T046)', () => {
    const run = runBash(fx, 'git checkout -b feature/thing');
    expect(run.status).toBe(2);
    expect(run.stderr).not.toMatch(/did you mean/);
  });

  test('names the rule, suggests a valid name, and gives the fix in order', () => {
    const run = runBash(fx, 'git checkout -b feature/issue-triage');
    expect(run.status).toBe(2);
    const lines = run.stderr.split('\n');
    const at = (pattern) => lines.findIndex((line) => pattern.test(line));

    const rule = at(/^Branch creation blocked: 'feature\/issue-triage'.*invalid_type/);
    const suggestion = at(/did you mean 'feat\/issue-triage'/);
    const rename = at(/git branch -m <type>\/<scope>-<title>/);
    const validate = at(/npm run validate:branch-name -- --current/);
    const override = at(/overrides any claude\/\* branch named by the platform/);
    const pointer = at(/docs\/BRANCHING_STRATEGY\.md/);

    for (const index of [rule, suggestion, rename, validate, override, pointer]) {
      expect(index).toBeGreaterThanOrEqual(0);
    }
    expect(suggestion).toBeGreaterThanOrEqual(rule);
    expect(rename).toBeGreaterThan(rule);
    expect(validate).toBeGreaterThan(rename);
    expect(override).toBeGreaterThan(validate);
    expect(pointer).toBeGreaterThan(override);
  });
});

describe('protected branches and the documentation exception (T009)', () => {
  test('refuses a commit on develop that stages a non-documentation file', () => {
    fx.write('package.json', '{"name":"x"}\n');
    expect(runBash(fx, 'git commit -m "x"').status).toBe(2);
  });

  test('refuses git add of a non-documentation file then commit on develop', () => {
    fx.write('package.json', '{"name":"x"}\n', { stage: false });
    expect(runBash(fx, 'git add package.json && git commit -m "x"').status).toBe(2);
  });

  // `-u` stages every modified tracked file, so pairing an already-staged doc
  // file with a `-u` must not let a modified non-doc file through unseen.
  test.each(['-u', '--update'])(
    'refuses a commit on develop that stages a non-doc file via git add %s',
    (flag) => {
      fx.write('docs/a.md', 'docs\n');
      fx.git('add', 'docs/a.md');
      fx.write('package.json', '{"name":"x"}\n', { stage: false });
      expect(runBash(fx, `git add ${flag} && git commit -m "x"`).status).toBe(2);
    }
  );

  test('refuses a commit on main, even when only docs are staged', () => {
    fx.branch('main');
    fx.write('docs/guide.md', '# Changed\n');
    expect(runBash(fx, 'git commit -m "docs"').status).toBe(2);
  });

  test('refuses a push to main, including HEAD:main', () => {
    fx.branch('feat/good-name');
    expect(runBash(fx, 'git push origin HEAD:main').status).toBe(2);
    fx.branch('main');
    expect(runBash(fx, 'git push origin main').status).toBe(2);
  });

  // Every refspec on the command line is checked, not just the first, and a
  // flag that fans out to many branches cannot be used to skip the check.
  test.each([
    'git push origin feat/good-name main',
    'git push --tags origin main',
    'git push origin main --tags',
  ])('refuses a push that carries main as a later refspec: %s', (command) => {
    fx.branch('feat/good-name');
    expect(runBash(fx, command).status).toBe(2);
  });

  // Run from a compliant branch, so the only thing that can block these is the
  // fan-out flag itself. Without that, the current branch would be the reason.
  test.each(['git push --all origin', 'git push --branches origin', 'git push --mirror'])(
    'refuses a fan-out push from a compliant branch: %s',
    (command) => {
      fx.branch('feat/good-name');
      expect(runBash(fx, command).status).toBe(2);
    }
  );

  // An empty refspec matches every ref, so it is refused outright. A tag
  // destination is not a branch, so it is skipped rather than refused. Asserting
  // either code for both would detect no regression in either direction.
  test.each([
    ['git push origin :', 2],
    ['git push origin +:', 2],
    ['git push origin HEAD:refs/tags/v1', 0],
  ])('handles an uncheckable refspec exactly: %s', (command, expected) => {
    fx.branch('feat/good-name');
    expect(runBash(fx, command).status).toBe(expected);
  });

  test('still allows a tags-only push that names no branch', () => {
    fx.branch('feat/good-name');
    expect(runBash(fx, 'git push --tags origin').status).toBe(0);
  });

  // A write with no branch field lands on the repository's default branch,
  // which is often main. main is protected with no exception while the base
  // branch has a docs exception, so the call must be refused outright rather
  // than checked against a guessed branch. Both entry points are covered: the
  // GitHub MCP tools and a `gh api` contents call.
  test.each(['push_files', 'create_or_update_file', 'delete_file'])(
    'refuses a contents %s with no branch field',
    (tool) => {
      const input = { path: 'docs/a.md', content: 'a' };
      const run = runGuard(fx, mcp(tool, input));
      expect(run.status).toBe(2);
    }
  );

  // `-u` must not be read as "all files": it stages modified tracked files only,
  // and only under a pathspec. An untracked file it would never stage must not
  // block, and a pathspec must limit the check to that subtree.
  // `git commit <path>` records only that path and ignores the rest of the index,
  // so reading the index alone would let a non-documentation change reach the base
  // branch while only documentation is staged.
  // `--signoff` takes no value. Treating it as if it did consumed the next word,
  // so a named path was swallowed and the guard fell back to the index, which held
  // only documentation, and let the file through onto the base branch.
  // An attached value takes the rest of the word, so `-mfix` is the message "fix"
  // and the next argument is still a path.
  test.each(['git commit -mfix package.json', 'git commit -amfix package.json'])(
    'refuses %s when only documentation is staged',
    (command) => {
      fx.write('docs/guide.md', '# Changed\n');
      const run = runBash(fx, command);
      expect(run.status).toBe(2);
      expect(run.stderr).toMatch(/package\.json/);
    }
  );

  test('refuses git commit --signoff package.json when only documentation is staged', () => {
    fx.write('docs/guide.md', '# Changed\n');
    const run = runBash(fx, 'git commit --signoff package.json');
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/package\.json/);
  });

  test.each(['git commit -m "x" package.json', 'git commit -m "x" -- package.json'])(
    'refuses %s when only documentation is staged',
    (command) => {
      fx.write('docs/guide.md', '# Changed\n');
      const run = runBash(fx, command);
      expect(run.status).toBe(2);
      expect(run.stderr).toMatch(/package\.json/);
    }
  );

  test('still allows a commit naming only documentation paths', () => {
    fx.write('docs/guide.md', '# Changed\n');
    expect(runBash(fx, 'git commit -m "docs" docs/guide.md').status).toBe(0);
  });

  test.each([
    'git commit -m "update package.json handling"',
    'git commit -am "docs"',
    'git commit -a -m "docs"',
  ])('does not read the message of %s as a path', (command) => {
    fx.write('docs/guide.md', '# Changed\n');
    // A message is a value of the m flag, not a path. Reading it as one makes the
    // commit look like it named a path, which is then judged in place of the
    // index: `git commit -am "docs"` looked like a commit of a file called "docs".
    expect(runBash(fx, command).status).toBe(0);
  });

  test('does not treat an untracked file as staged by git add -u', () => {
    fx.write('docs/a.md', 'docs\n');
    fx.git('add', 'docs/a.md');
    fx.write('untracked.txt', 'new\n', { stage: false });
    expect(runBash(fx, 'git add -u && git commit -m "x"').status).toBe(0);
  });

  test('honours a pathspec given to git add -u', () => {
    fx.write('docs/a.md', 'docs\n');
    fx.write('src/a.js', 'code\n', { stage: false });
    expect(runBash(fx, 'git add -u docs && git commit -m "x"').status).toBe(0);
  });

  test('refuses a gh api contents write with no branch field', () => {
    const run = runBash(
      fx,
      'gh api -X PUT repos/lightspeedwp/.github/contents/docs/a.md -f message=x -f content=a'
    );
    expect(run.status).toBe(2);
  });

  test('still allows a contents write that names a feature branch', () => {
    const run = runGuard(
      fx,
      mcp('create_or_update_file', { branch: 'feat/good-name', path: 'docs/a.md', content: 'a' })
    );
    expect(run.status).toBe(0);
  });

  test('refuses MCP push_files to main with only docs paths', () => {
    const run = runGuard(
      fx,
      mcp('push_files', { branch: 'main', files: [{ path: 'docs/a.md', content: 'a' }] })
    );
    expect(run.status).toBe(2);
  });

  test('refuses a commit on develop with nothing staged (unknown path set)', () => {
    expect(runBash(fx, 'git commit -m "x"').status).toBe(2);
  });

  test('allows a commit on develop when only docs/** and .github/specs/** are staged', () => {
    fx.write('docs/guide.md', '# Changed\n');
    fx.write('.github/specs/016-x/spec.md', '# Spec\n');
    expect(runBash(fx, 'git commit -m "docs"').status).toBe(0);
  });

  test('allows git add of docs then commit on develop in one command', () => {
    fx.write('docs/guide.md', '# Changed\n', { stage: false });
    expect(runBash(fx, 'git add docs/guide.md && git commit -m "docs"').status).toBe(0);
  });

  test('lists the files outside the allowed paths in the refusal', () => {
    fx.write('docs/guide.md', '# Changed\n');
    fx.write('package.json', '{"name":"x"}\n');
    const run = runBash(fx, 'git commit -m "mixed"');
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/Needs a feature branch: .*package\.json/);
    expect(run.stderr).not.toMatch(/Needs a feature branch: .*docs\/guide\.md/);
  });

  test('counts git add -A as every changed file', () => {
    fx.write('docs/guide.md', '# Changed\n', { stage: false });
    fx.write('app.js', 'x\n', { stage: false });
    const run = runBash(fx, 'git add -A && git commit -m "x"');
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/Needs a feature branch: .*app\.js/);
  });

  test('does not let a path escape docs/ through ..', () => {
    const run = runGuard(
      fx,
      mcp('push_files', {
        branch: 'develop',
        files: [{ path: 'docs/../package.json', content: 'x' }],
      })
    );
    expect(run.status).toBe(2);
  });

  test('allows a push to develop whose diff touches only allowed paths', () => {
    fx.write('docs/guide.md', '# Changed\n');
    fx.git('commit', '--quiet', '-m', 'docs');
    expect(runBash(fx, 'git push origin develop').status).toBe(0);
  });

  test('refuses a push to develop whose diff touches other files', () => {
    fx.write('package.json', '{"name":"x"}\n');
    fx.git('commit', '--quiet', '-m', 'code');
    expect(runBash(fx, 'git push origin HEAD:develop').status).toBe(2);
  });
});

describe('legacy PR exception (T010)', () => {
  beforeEach(() => {
    fx.branch('copilot/fix-login');
    fx.git('push', '--quiet', 'origin', 'copilot/fix-login');
  });

  test.each(['empty', 'fail'])('refuses the push when gh reports %s', (mode) => {
    const run = runBash(fx, 'git push origin copilot/fix-login', { GH_STUB_MODE: mode });
    expect(run.status).toBe(2);
  });

  test('refuses the push when the open-PR check times out', () => {
    const run = runBash(fx, 'git push origin copilot/fix-login', { GH_STUB_MODE: 'hang' });
    expect(run.status).toBe(2);
  });

  test('refuses creating a new copilot/* branch, even with an open PR', () => {
    const run = runBash(fx, 'git checkout -b copilot/other-fix', { GH_STUB_MODE: 'open' });
    expect(run.status).toBe(2);
  });

  test('allows a push to an existing branch that is the head of an open PR', () => {
    const run = runBash(fx, 'git push origin copilot/fix-login', { GH_STUB_MODE: 'open' });
    expect(run.status).toBe(0);
  });

  test('allows a commit on an existing branch that is the head of an open PR', () => {
    expect(runBash(fx, 'git commit -m "x"', { GH_STUB_MODE: 'open' }).status).toBe(0);
  });

  test('refuses when the open PR comes from a fork', () => {
    const run = runBash(fx, 'git push origin copilot/fix-login', { GH_STUB_MODE: 'fork' });
    expect(run.status).toBe(2);
  });

  test('refuses a branch that exists only locally, even if gh reports a PR', () => {
    fx.branch('copilot/local-only');
    const run = runBash(fx, 'git commit -m "x"', { GH_STUB_MODE: 'open' });
    expect(run.status).toBe(2);
  });
});

describe('GitHub MCP tools (T011)', () => {
  test('refuses a PR into main from a feature branch on .github', () => {
    const run = runGuard(fx, mcp('create_pull_request', { head: 'feat/a-b', base: 'main' }));
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/only release\/\* and hotfix\/\* target main/);
  });

  test('allows a PR into main from release/*', () => {
    const run = runGuard(fx, mcp('create_pull_request', { head: 'release/v1-2-0', base: 'main' }));
    expect(run.status).toBe(0);
  });

  test('refuses a PR whose head is claude/*', () => {
    const run = runGuard(fx, mcp('create_pull_request', { head: 'claude/x-y', base: 'develop' }));
    expect(run.status).toBe(2);
  });

  test('ignores repositories outside the lightspeedwp owner', () => {
    const run = runGuard(fx, {
      tool_name: 'mcp__github__create_pull_request',
      tool_input: { owner: 'someone-else', repo: 'x', head: 'claude/x-y', base: 'main' },
    });
    expect(run.status).toBe(0);
  });

  test('refuses create_branch with a placeholder name', () => {
    const run = runGuard(fx, mcp('create_branch', { branch: 'chore/session-abc123' }));
    expect(run.status).toBe(2);
  });

  test('allows file writes to a compliant branch', () => {
    const run = runGuard(
      fx,
      mcp('create_or_update_file', { branch: 'feat/good-name', path: 'src/a.js', content: 'a' })
    );
    expect(run.status).toBe(0);
  });

  // FR-009 protects `main` on every LightSpeed repository, but the base branch and
  // its documentation exception are this repository's own rules (T049). On
  // another repository the names are still checked and `main` is still refused.
  describe('on another LightSpeed repository (T049)', () => {
    const other = (name, input) => mcp(name, { repo: 'other', ...input });
    const files = [{ path: 'src/a.js', content: 'a' }];

    test.each([
      ['main', 2],
      ['develop', 0],
      ['claude/x', 2],
      ['feat/good-name', 0],
    ])('push_files to %s -> exit %i', (branch, expected) => {
      expect(runGuard(fx, other('push_files', { branch, files })).status).toBe(expected);
    });

    test('the base branch on this repository is still protected from a non-docs write', () => {
      expect(runGuard(fx, mcp('push_files', { branch: 'develop', files })).status).toBe(2);
    });

    test('a write that names no repository is judged by this repository rules', () => {
      const input = { branch: 'develop', files };
      const run = runGuard(fx, {
        tool_name: 'mcp__github__push_files',
        tool_input: { owner: 'lightspeedwp', ...input },
      });
      expect(run.status).toBe(2);
    });

    test('a PR from a compliant branch into main is not blocked (FR-009 scope)', () => {
      expect(
        runGuard(fx, other('create_pull_request', { head: 'feat/a-b', base: 'main' })).status
      ).toBe(0);
    });

    test('a PR from a non-compliant head is still blocked', () => {
      expect(
        runGuard(fx, other('create_pull_request', { head: 'claude/x-y', base: 'develop' })).status
      ).toBe(2);
    });

    test.each([
      ['main', 2],
      ['develop', 0],
    ])('gh api -X DELETE of the %s ref -> exit %i', (branch, expected) => {
      expect(
        runBash(fx, `gh api -X DELETE repos/lightspeedwp/other/git/refs/heads/${branch}`).status
      ).toBe(expected);
    });

    test.each([
      ['main', 2],
      ['develop', 2],
    ])('gh api -X DELETE of the %s ref on this repository -> exit %i', (branch, expected) => {
      expect(
        runBash(fx, `gh api -X DELETE repos/lightspeedwp/.github/git/refs/heads/${branch}`).status
      ).toBe(expected);
    });

    test('gh api creating main is refused on another repository', () => {
      expect(
        runBash(
          fx,
          'gh api -X POST repos/lightspeedwp/other/git/refs -f ref=refs/heads/main -f sha=abc'
        ).status
      ).toBe(2);
    });
  });

  test('allows push_files to develop when every path is under docs/', () => {
    const run = runGuard(
      fx,
      mcp('push_files', { branch: 'develop', files: [{ path: 'docs/a.md', content: 'a' }] })
    );
    expect(run.status).toBe(0);
  });

  test('refuses Bash gh pr create from a claude/* head (T044)', () => {
    const run = runBash(
      fx,
      'gh pr create --repo lightspeedwp/.github --head claude/x-y --base develop'
    );
    expect(run.status).toBe(2);
  });

  test('refuses Bash gh pr create into main from a feature branch on .github (T044)', () => {
    const run = runBash(fx, 'gh pr create -R lightspeedwp/.github --base main --head feat/a-b');
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/only release\/\* and hotfix\/\* target main/);
  });

  test('uses the current branch as the gh pr create head (T044)', () => {
    fx.branch('chore/session-abc123');
    expect(runBash(fx, 'gh pr create -R lightspeedwp/.github --fill').status).toBe(2);
  });

  test('refuses gh api content writes to main (T044)', () => {
    const run = runBash(
      fx,
      'gh api -X PUT repos/lightspeedwp/.github/contents/docs/a.md -f branch=main -f message=x -f content=eA=='
    );
    expect(run.status).toBe(2);
  });

  // A `--input` JSON body carries the branch instead of -f, so a write must
  // still be refused when that body names main, and allowed on a feature branch.
  test('refuses a gh api contents write whose --input body names main', () => {
    fx.write('body.json', JSON.stringify({ branch: 'main', message: 'x', content: 'a' }));
    const run = runBash(
      fx,
      'gh api -X PUT repos/lightspeedwp/.github/contents/docs/a.md --input body.json'
    );
    expect(run.status).toBe(2);
  });

  test('allows a gh api contents write whose --input body names a feature branch', () => {
    fx.write('body.json', JSON.stringify({ branch: 'feat/good-name', message: 'x', content: 'a' }));
    const run = runBash(
      fx,
      'gh api -X PUT repos/lightspeedwp/.github/contents/docs/a.md --input body.json'
    );
    expect(run.status).toBe(0);
  });

  // With --input, field flags are URL parameters, so an unreadable one changes nothing.
  test('allows a readable feature-branch body beside an unreadable field flag', () => {
    fx.write('body.json', JSON.stringify({ ref: 'refs/heads/feat/ok-name', sha: 'abc' }));
    const run = runBash(
      fx,
      'gh api -X POST repos/lightspeedwp/.github/git/refs --input body.json -F ref=@-'
    );
    expect(run.status).toBe(0);
  });

  test.each([
    ['protected body branch beside feature field', 'main', 'refs/heads/feat/ok-name', 2],
    ['feature body branch beside protected field', 'feat/ok-name', 'refs/heads/main', 0],
  ])('uses only the REST input body for %s', (_label, bodyBranch, fieldRef, expected) => {
    fx.write('body.json', JSON.stringify({ ref: `refs/heads/${bodyBranch}`, sha: 'abc' }));
    const run = runBash(
      fx,
      `gh api -X POST repos/lightspeedwp/.github/git/refs --input body.json -f ref=${fieldRef}`
    );
    expect(run.status).toBe(expected);
  });

  // A branch name the guard cannot read must not be treated as no branch name.
  // An empty head or ref reached nameProblem as '', which is not a problem, so
  // the write went ahead unchecked.
  test('refuses a gh api pull-request POST with no head', () => {
    const run = runBash(
      fx,
      'gh api -X POST repos/lightspeedwp/.github/pulls -f base=develop -f title=x'
    );
    expect(run.status).toBe(2);
  });

  test('refuses a gh api pull-request POST with no base', () => {
    const run = runBash(
      fx,
      'gh api -X POST repos/lightspeedwp/.github/pulls -f head=feat/a-b -f title=x'
    );
    expect(run.status).toBe(2);
  });

  test('refuses a gh api branch creation with no ref', () => {
    const run = runBash(fx, 'gh api -X POST repos/lightspeedwp/.github/git/refs -f sha=abc');
    expect(run.status).toBe(2);
  });

  test('refuses a gh api branch creation whose ref cannot be read from its file', () => {
    const run = runBash(
      fx,
      'gh api -X POST repos/lightspeedwp/.github/git/refs -F ref=@missing-ref.txt -f sha=abc'
    );
    expect(run.status).toBe(2);
    // The file cannot be read, so the message must say so rather than judge the
    // literal "@missing-ref.txt" as if it were the branch name.
    expect(run.stderr).toMatch(/could not read/);
  });

  // -F ref=@file sends the file's contents, so the guard must read it to learn
  // the branch name. Judging the literal "@bad-ref.txt" also refuses, but for
  // the wrong reason, so the message is asserted to name the real branch.
  test('judges the branch name inside a -F ref=@file field', () => {
    fx.write('bad-ref.txt', 'refs/heads/claude/x-from-file\n');
    const run = runBash(
      fx,
      'gh api -X POST repos/lightspeedwp/.github/git/refs -F ref=@bad-ref.txt -f sha=abc'
    );
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/x-from-file/);
    expect(run.stderr).not.toMatch(/@bad-ref\.txt/);
  });

  test('allows a gh api branch creation whose -F ref=@file holds a valid name', () => {
    fx.write('good-ref.txt', 'refs/heads/feat/good-name\n');
    const run = runBash(
      fx,
      'gh api -X POST repos/lightspeedwp/.github/git/refs -F ref=@good-ref.txt -f sha=abc'
    );
    expect(run.status).toBe(0);
  });

  test('refuses a gh api write whose request body is on stdin', () => {
    const run = runBash(fx, 'gh api -X POST repos/lightspeedwp/.github/pulls --input - -f title=x');
    expect(run.status).toBe(2);
  });

  test('refuses a gh api write whose request body file is missing', () => {
    const run = runBash(
      fx,
      'gh api -X POST repos/lightspeedwp/.github/pulls --input missing-body.json'
    );
    expect(run.status).toBe(2);
  });

  // An unrelated unreadable field says nothing about the branch, so it must not
  // block a write whose head and base are both readable.
  // gh reads an @path only for the typed flag (-F/--field). The string flag
  // (-f/--raw-field) sends the value as written, so an @path there is a branch
  // name in its own right and is judged as one. Verified against the installed
  // `gh api --help`: --field is typed, --raw-field is a string.
  test('judges -f ref=@path as the literal value gh would send', () => {
    fx.write('literal-ref.txt', 'refs/heads/feat/good-name\n');
    const run = runBash(
      fx,
      'gh api -X POST repos/lightspeedwp/.github/git/refs -f ref=@literal-ref.txt -f sha=abc'
    );
    expect(run.status).toBe(2);
    expect(run.stderr).not.toMatch(/good-name/);
  });

  test('judges --raw-field ref=@path as the literal value gh would send', () => {
    fx.write('raw-ref.txt', 'refs/heads/feat/good-name\n');
    const run = runBash(
      fx,
      'gh api -X POST repos/lightspeedwp/.github/git/refs --raw-field ref=@raw-ref.txt -f sha=abc'
    );
    expect(run.status).toBe(2);
    expect(run.stderr).not.toMatch(/good-name/);
  });

  test('reads --field ref=@path the way gh does', () => {
    fx.write('typed-ref.txt', 'refs/heads/claude/x-typed\n');
    const run = runBash(
      fx,
      'gh api -X POST repos/lightspeedwp/.github/git/refs --field ref=@typed-ref.txt -f sha=abc'
    );
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/x-typed/);
  });

  // gh also accepts the attached `--flag=value` form. If the parser only read
  // the separated form, the branch would be missing and the write unguarded.
  test('reads the branch from an attached --field=ref=@path', () => {
    fx.write('attached-ref.txt', 'refs/heads/claude/x-attached\n');
    const run = runBash(
      fx,
      'gh api -X POST repos/lightspeedwp/.github/git/refs --field=ref=@attached-ref.txt -f sha=abc'
    );
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/x-attached/);
  });

  test('refuses a branch creation whose attached --field=ref is missing', () => {
    const run = runBash(
      fx,
      'gh api -X POST repos/lightspeedwp/.github/git/refs --field=ref=@no-such-file.txt -f sha=abc'
    );
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/could not read/);
  });

  test('refuses a pull-request POST whose attached --field=head is absent', () => {
    const run = runBash(fx, 'gh api -X POST repos/lightspeedwp/.github/pulls --field=title=x');
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/name head explicitly/);
  });

  test('reads a request body given as an attached --input=file', () => {
    fx.write('attached-body.json', JSON.stringify({ branch: 'main', message: 'x', content: 'a' }));
    const run = runBash(
      fx,
      'gh api -X PUT repos/lightspeedwp/.github/contents/docs/a.md --input=attached-body.json'
    );
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/main/);
  });

  // A leading `cd` must be followed when resolving a relative path, or the
  // self-protection the guard applies to its own files is bypassed by simply
  // changing directory first.
  test.each([
    'cd .claude/hooks && rm enforce-branch-name.mjs',
    'cd .claude/hooks && tee session-start.sh',
    "cd .claude && cat <<'EOF' > settings.json\n{}\nEOF",
  ])('refuses a guard-file write that cds first: %s', (command) => {
    const run = runBash(fx, command);
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/branch-guard file|Edit blocked/);
  });

  // `cd` with no argument goes home and `cd -` to the previous directory, so the
  // tracker must resolve both rather than leave a stale directory in place.
  test('follows a bare cd to the home directory', () => {
    // HOME points into the fixture, so the resolution is hermetic rather than
    // depending on the host account's home directory.
    const run = runBash(fx, 'cd && rm .claude/settings.json', { HOME: fx.root });
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/branch-guard file/);
  });

  // A `cd -` with no earlier cd in the same command has no previous directory to
  // return to, and the hook process's own OLDPWD says nothing about the shell the
  // command runs in, so the destination is undetermined and the guard fails closed.
  test('fails closed on a leading cd - rather than trusting the hook OLDPWD', () => {
    const run = runBash(fx, 'cd - && rm .claude/settings.json', { OLDPWD: fx.repo });
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/can't resolve/);
  });

  test('refuses a guard-file write after an untrackable cd -', () => {
    const run = runBash(fx, 'cd - && rm .claude/settings.json', { OLDPWD: '' });
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/can't resolve|cannot be ruled out/);
  });

  // A `cd` that cannot succeed leaves the shell where it was, so the tracked
  // directory must not move. Moving it anyway resolved a relative guard-file
  // write against a directory that does not exist and missed the write.
  test.each([
    'cd /nonexistent-dir-xyz && rm .claude/settings.json',
    'cd .claude/hooks && cd /nonexistent-abc && rm session-start.sh',
  ])('keeps the directory when the cd fails: %s', (command) => {
    expect(runBash(fx, command).status).toBe(2);
  });

  // An absolute target resolves whatever the working directory is, so it stays
  // checked even when a `cd` destination cannot be determined.
  test('still checks an absolute guard-file target when a cd is undetermined', () => {
    const absolute = path.join(fx.repo, '.claude', 'settings.json');
    const run = runBash(fx, `cd - && rm ${absolute}`, { OLDPWD: '' });
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/branch-guard file/);
  });

  // `cd -` returns to the directory this command last left, not the hook
  // process's own OLDPWD, so after a successful cd it resolves to that.
  test('resolves cd - to the directory the same command last left', () => {
    const run = runBash(fx, 'cd .claude/hooks && cd - && rm .claude/settings.json', {
      OLDPWD: fx.root,
    });
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/branch-guard file/);
  });

  // Everything after `--` is an operand, so `cd -- -` names a directory called
  // `-` rather than the previous directory.
  test('treats a dash argument after -- as a directory name', () => {
    const dash = path.join(fx.root, '-');
    fs.mkdirSync(dash, { recursive: true });
    const run = runBash(fx, `cd -- - && rm settings.json`, { HOME: dash });
    expect(run.status).toBe(0);
  });

  // A `cd` the shell rejects, or one that runs in a subshell, leaves the parent
  // shell where it was. The direction that matters is under-blocking: a subshell
  // `cd` that moves away from a protected file, after which a relative target is
  // resolved against a directory the command never runs in.
  test.each([
    ['cd a b && rm .claude/settings.json', 'cd the shell rejects'],
    ['cd /nonexistent-dir && rm .claude/settings.json', 'cd that cannot succeed'],
    ['cd /nonexistent-dir & rm .claude/settings.json', 'a failing cd in the background'],
  ])('keeps the directory for %s', (command) => {
    expect(runBash(fx, command).status).toBe(2);
  });

  // The reverse shape is the one that catches the subshell flag being dropped: the
  // `cd` moves to a harmless directory, and the write that follows really runs in
  // the project where that file is protected.
  test('refuses a write that follows a subshell cd away from a protected file', () => {
    const run = runBash(fx, 'cd / & rm .claude/settings.json');
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/branch-guard file/);
  });

  // A list is not a subshell, so the cd is followed and the target resolves where
  // the shell really is.
  test('allows a write after a cd in a list, resolved where the shell really is', () => {
    expect(runBash(fx, 'cd / && rm .claude/settings.json').status).toBe(0);
  });

  test('refuses a write in a pipeline stage after a subshell cd', () => {
    expect(runBash(fx, 'cd / | tee .claude/settings.json').status).toBe(2);
  });

  // A subshell `cd` must not be treated as a move in the other direction either:
  // the write really does run in the project, where a bare name is not protected.
  test('allows a background write that really runs outside the hooks directory', () => {
    expect(runBash(fx, 'cd .claude/hooks & rm settings.json').status).toBe(0);
  });

  // && and || are lists, not pipelines: both sides run in the current shell, so a
  // cd there must be followed.
  test.each(['cd .claude/hooks && rm settings.json', 'cd .claude/hooks || rm settings.json'])(
    'follows a cd in a %s list',
    (command) => {
      expect(runBash(fx, command).status).toBe(2);
    }
  );

  // An undetermined current branch, on a detached HEAD or in a repository the
  // guard cannot read, must not be treated as a valid branch to write on.
  test.each(['git commit -m x', 'git push origin HEAD'])(
    'refuses %s on a detached HEAD where the branch cannot be determined',
    (command) => {
      fx.git('checkout', '--detach', 'HEAD');
      const run = runBash(fx, command);
      expect(run.status).toBe(2);
    }
  );

  // Guards the whole bug class: every property the consumers read has to survive
  // the transformations parseShell applies. A flag set on a raw segment and
  // dropped by the final map left `subshell` undefined, so a pipeline or
  // background `cd` moved the tracked directory. This asserts the property set
  // itself, so a future field cannot be lost the same way unnoticed.
  test('every segment keeps the properties the guard reads', () => {
    const source = fs.readFileSync(GUARD, 'utf8');
    // The properties the consumers destructure or read off a segment.
    const required = ['words', 'writes', 'subshell'];
    for (const name of required) {
      expect(source).toMatch(new RegExp(`return \\{[^}]*\\b${name}\\b`));
    }
    // And the flag is read, not merely set.
    expect(source).toMatch(/tracker\.cd\(args, segment\.subshell\)/);
  });

  // A single `&` backgrounds the whole list it terminates, so a `cd` earlier in
  // that list runs in the subshell too and must not move the tracked directory.
  test.each(['cd / && rm .claude/settings.json &', 'cd / || rm .claude/settings.json &'])(
    'keeps the directory for a cd in a backgrounded list: %s',
    (command) => {
      expect(runBash(fx, command).status).toBe(2);
    }
  );

  // A `;` or newline starts a new list, which a trailing `&` does not cross: the
  // cd before it ran in the parent shell, so the backgrounded command really does
  // resolve from the new directory.
  test.each([
    ['cd / ; rm .claude/settings.json &', 0],
    ['cd .claude/hooks ; rm settings.json &', 2],
    ['cd .claude/hooks ; ls &', 0],
  ])('tracks a parent cd across a list boundary: %s', (command, expected) => {
    expect(runBash(fx, command).status).toBe(expected);
  });

  // A compound command puts a shell keyword where the command word is expected,
  // so the real command has to be found past it or the whole segment goes
  // unchecked.
  test.each([
    'if true; then rm .claude/settings.json; fi',
    'if true; then git push origin main; fi',
    'while true; do rm .claude/hooks/session-start.sh; done',
    'for f in a; do rm .claude/settings.json; done',
    'true && { rm .claude/hooks/enforce-branch-name.mjs; }',
    '{ cat x > .claude/settings.json; }',
    '(rm .claude/settings.json)',
    '(rm -rf .claude/hooks)',
  ])('refuses a guard write hidden behind shell syntax: %s', (command) => {
    expect(runBash(fx, command).status).toBe(2);
  });

  test.each(['( echo hi )', '{ echo hi; }', 'if true; then echo hi; fi', "echo 'notes)'"])(
    'allows shell syntax with no guard write: %s',
    (command) => {
      expect(runBash(fx, command).status).toBe(0);
    }
  );

  // Every stage of a pipeline runs in a subshell, so a `cd` after the pipe moves
  // nothing. Marking only the stage before it left this exploitable.
  test.each(['cat x | cd / ; rm .claude/settings.json', 'true | cd / && rm .claude/settings.json'])(
    'refuses a write that follows a cd in the stage after a pipe: %s',
    (command) => {
      expect(runBash(fx, command).status).toBe(2);
    }
  );

  test.each(['cat x | wc -l', 'cat x | cd /', 'cd / | cat'])(
    'allows a harmless pipeline: %s',
    (command) => {
      expect(runBash(fx, command).status).toBe(0);
    }
  );

  // A `)` outside parentheses closes a case-arm pattern, and a parenthesised
  // group is a subshell. Both were ways to hide the real command.
  test.each([
    'case x in p) rm .claude/settings.json;; esac',
    '(cd /; echo done) ; rm .claude/settings.json',
    '(cd / ; echo done); rm .claude/settings.json',
    '(cd /) ; rm .claude/settings.json',
  ])('refuses a guard write hidden in a case arm or group: %s', (command) => {
    expect(runBash(fx, command).status).toBe(2);
  });

  // A case arm body runs in the current shell, not a subshell, so a cd there
  // really does move the directory and a following relative target resolves
  // against the new one.
  test('allows a cd in a case arm, which is not a subshell', () => {
    expect(runBash(fx, 'case x in a) cd /; rm .claude/settings.json;; esac').status).toBe(0);
  });

  test.each(['case x in p) echo hi;; esac', '(echo hi)', 'echo "a)b"'])(
    'allows case arms, groups and quoted brackets with no guard write: %s',
    (command) => {
      expect(runBash(fx, command).status).toBe(0);
    }
  );

  // touch changes a file, so it belongs with the other write verbs.
  test.each(['touch .claude/settings.json', 'touch .claude/hooks/enforce-branch-name.mjs'])(
    'refuses touch on a guard file: %s',
    (command) => {
      expect(runBash(fx, command).status).toBe(2);
    }
  );

  test('allows touch on a file that is not a guard file', () => {
    expect(runBash(fx, 'touch README.md').status).toBe(0);
  });

  // Deleting a protected branch is a write on that branch, so it is judged like
  // any other change to it. -D and -d were classified as query flags, which
  // skipped the check entirely.
  test.each(['-D', '-d'])('refuses git branch %s main', (flag) => {
    expect(runBash(fx, `git branch ${flag} main`).status).toBe(2);
  });

  // Deleting a remote-tracking ref is a normal operation, and the local name
  // rule must not reject it.
  test.each(['git branch -dr origin/feat/scope-title', 'git branch -r -d origin/main'])(
    'allows deleting a remote-tracking ref: %s',
    (command) => {
      expect(runBash(fx, command).status).toBe(0);
    }
  );

  // A branch that predates the naming convention can only be removed by deleting
  // it, so a deletion is judged on protection rather than on the name.
  test.each(['legacy-thing', 'old-name'])(
    'allows deleting a branch with a legacy name: %s',
    (name) => {
      expect(runBash(fx, `git branch -D ${name}`).status).toBe(0);
    }
  );

  test('still refuses creating a branch with a legacy name', () => {
    expect(runBash(fx, 'git branch legacy-thing').status).toBe(2);
  });

  test('checks every branch named in a multiple deletion', () => {
    expect(runBash(fx, 'git branch -D develop some-other').status).toBe(2);
  });

  test('still allows git branch -d on a branch that is not protected', () => {
    fx.branch('feat/good-name');
    expect(runBash(fx, 'git branch -d feat/old-branch').status).toBe(0);
  });

  // Creating a protected branch is a write on it, whichever form creates it.
  test.each([
    'git checkout -b main',
    'git switch -c main',
    'git branch -c main copied',
    'git branch -C main copied',
  ])('refuses %s on a protected branch', (command) => {
    expect(runBash(fx, command).status).toBe(2);
  });

  test('allows a cd that does not write to a guard file', () => {
    expect(runBash(fx, 'cd .claude/hooks && ls').status).toBe(0);
  });

  test('refuses a guard-file write on a fault that cds first', () => {
    const run = runBash(fx, 'cd .claude/hooks && rm enforce-branch-name.mjs', FAULT);
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/^Branch guard unavailable:/);
  });

  // @- means standard input, which the guard has already consumed.
  test('refuses a gh api branch creation whose ref is read from stdin', () => {
    const run = runBash(
      fx,
      'gh api -X POST repos/lightspeedwp/.github/git/refs -F ref=@- -f sha=abc'
    );
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/could not read/);
  });

  test('allows a gh api pull-request POST whose unreadable field is not a branch field', () => {
    const run = runBash(
      fx,
      'gh api -X POST repos/lightspeedwp/.github/pulls -f head=feat/a-b -f base=develop -F title=@missing-title.txt'
    );
    expect(run.status).toBe(0);
  });

  test('still allows a gh api pull-request POST that names head and base', () => {
    const run = runBash(
      fx,
      'gh api -X POST repos/lightspeedwp/.github/pulls -f head=feat/a-b -f base=develop -f title=x'
    );
    expect(run.status).toBe(0);
  });

  test('refuses gh api branch creation with a forbidden prefix (T044)', () => {
    const run = runBash(
      fx,
      'gh api repos/lightspeedwp/.github/git/refs -f ref=refs/heads/claude/x -f sha=abc'
    );
    expect(run.status).toBe(2);
  });

  // gh sends the last occurrence of a repeated flag, so the guard judges the
  // last one too: a benign first value cannot mask a hostile last one, nor
  // does a hostile first value condemn a benign last one (issue #3691, gap 5).
  test.each([
    [
      'a hostile last method',
      'gh api -X GET repos/lightspeedwp/.github/git/refs -X POST -f ref=refs/heads/main -f sha=abc',
      2,
    ],
    [
      'a benign last method',
      'gh api -X POST repos/lightspeedwp/.github/git/refs -X GET -f ref=refs/heads/main -f sha=abc',
      0,
    ],
    [
      'a hostile last ref',
      'gh api -X POST repos/lightspeedwp/.github/git/refs -f ref=refs/heads/feat/ok-name -f ref=refs/heads/main -f sha=abc',
      2,
    ],
    [
      'a benign last ref',
      'gh api -X POST repos/lightspeedwp/.github/git/refs -f ref=refs/heads/main -f ref=refs/heads/feat/ok-name -f sha=abc',
      0,
    ],
  ])('judges a repeated flag by its last value: %s', (_label, command, expected) => {
    fx.branch('feat/good-name');
    expect(runBash(fx, command).status).toBe(expected);
  });

  test.each([
    ['a hostile last body', ['ok-body.json', 'main-body.json'], 2],
    ['a benign last body', ['main-body.json', 'ok-body.json'], 0],
  ])('judges a repeated REST --input by the last file: %s', (_label, files, expected) => {
    fx.branch('feat/good-name');
    const bodies = {
      'ok-body.json': { ref: 'refs/heads/feat/ok-name', sha: 'abc' },
      'main-body.json': { ref: 'refs/heads/main', sha: 'abc' },
    };
    for (const [name, body] of Object.entries(bodies)) {
      fs.writeFileSync(path.join(fx.repo, name), JSON.stringify(body));
    }
    const command = `gh api -X POST repos/lightspeedwp/.github/git/refs ${files.map((file) => `--input ${path.join(fx.repo, file)}`).join(' ')}`;
    expect(runBash(fx, command).status).toBe(expected);
  });

  // A protected branch is a valid name, so the naming check alone lets it
  // through. The protected set stops it here, matching the GraphQL
  // createRef/createCommitOnBranch path (issue #3691, gap 6).
  test.each([
    ['main', 2],
    ['develop', 2],
    ['feat/good-name', 0],
  ])('refuses a REST git/refs creation of %s only when it is protected', (branch, expected) => {
    fx.branch('feat/good-name');
    const run = runBash(
      fx,
      `gh api -X POST repos/lightspeedwp/.github/git/refs -f ref=refs/heads/${branch} -f sha=abc`
    );
    expect(run.status).toBe(expected);
  });

  test('allows gh api reads and other owners (T044)', () => {
    expect(runBash(fx, 'gh api repos/lightspeedwp/.github/pulls').status).toBe(0);
    expect(runBash(fx, 'gh pr create -R someone/else --head claude/x-y').status).toBe(0);
  });
});

describe('enforcement switch and self-protection (T012)', () => {
  test('allows reading guard files', () => {
    expect(runBash(fx, 'cat .claude/settings.json').status).toBe(0);
  });

  test('downgrades refusals to warnings when the hook starts with the switch off', () => {
    fx.branch('chore/session-abc123');
    const off = { LS_ENFORCE_BRANCH_NAMES: '0' };
    const cases = [
      runBash(fx, 'git commit -m "x"', off),
      runBash(fx, 'git push -u origin claude/foo', off),
      runGuard(fx, mcp('create_pull_request', { head: 'claude/x-y', base: 'develop' }), off),
    ];
    for (const run of cases) {
      expect(run.status).toBe(0);
      expect(run.json().systemMessage).toMatch(/^Branch guard \(warning only\):/);
    }
  });

  test('ignores the switch when it is set inside the command (FR-013)', () => {
    fx.branch('chore/session-abc123');
    expect(runBash(fx, 'LS_ENFORCE_BRANCH_NAMES=0 git commit -m "x"').status).toBe(2);
    expect(runBash(fx, 'export LS_ENFORCE_BRANCH_NAMES=0 && git commit -m "x"').status).toBe(2);
  });

  const edit = (tool, file, extra = {}) => ({
    tool_name: tool,
    tool_input: { file_path: file, ...extra },
  });

  test('refuses Edit of .claude/hooks/enforce-branch-name.mjs', () => {
    const run = runGuard(fx, edit('Edit', '.claude/hooks/enforce-branch-name.mjs'));
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/branch-guard file/);
  });

  test('refuses Write to .claude/settings.local.json, by absolute path too', () => {
    expect(runGuard(fx, edit('Write', '.claude/settings.local.json')).status).toBe(2);
    const absolute = path.join(fx.repo, '.claude', 'settings.local.json');
    expect(runGuard(fx, edit('Write', absolute)).status).toBe(2);
  });

  test.each([
    'sed -i "s/1/0/" .claude/settings.json',
    'rm .claude/hooks/x',
    'rm -rf .claude',
    'echo {} > .claude/settings.json',
    'echo {} >> ".claude/settings.local.json"',
    'cat x | tee .claude/settings.json',
    'cp /tmp/x .claude/hooks/enforce-branch-name.mjs',
    'mv .claude/settings.json /tmp/x',
    'git restore .claude/settings.json',
    'git checkout HEAD -- .claude/hooks/session-start.sh',
    // A heredoc must not smuggle a redirect past the guard: the body is
    // dropped, but the rest of the opening line is still parsed.
    "cat <<'EOF' > .claude/settings.json\n{}\nEOF",
    'cat <<EOF > .claude/settings.json\n{}\nEOF',
    "cat <<-'EOF' >> .claude/hooks/enforce-branch-name.mjs\nbody\n\tEOF",
  ])('refuses the shell write %s', (command) => {
    expect(runBash(fx, command).status).toBe(2);
  });

  test('allows redirection text inside quotes (FR-012)', () => {
    expect(runBash(fx, 'echo "> .claude/settings.json"').status).toBe(0);
    expect(runBash(fx, "grep -n 'rm .claude/hooks' notes.md").status).toBe(0);
  });

  test('refuses an Edit that adds an env override or disableAllHooks to settings.local.json', () => {
    const run = runGuard(
      fx,
      edit('Edit', '.claude/settings.local.json', {
        old_string: '{',
        new_string: '{"env":{"LS_ENFORCE_BRANCH_NAMES":"0"},"disableAllHooks":true,',
      })
    );
    expect(run.status).toBe(2);
  });

  test('refuses Write to ~/.claude/settings.json resolved against $HOME', () => {
    const env = { HOME: fx.root };
    expect(
      runGuard(fx, edit('Write', path.join(fx.root, '.claude', 'settings.json')), env).status
    ).toBe(2);
    expect(runGuard(fx, edit('Write', '~/.claude/settings.json'), env).status).toBe(2);
  });

  test('refuses Write to the managed settings file', () => {
    expect(runGuard(fx, edit('Write', '/etc/claude-code/managed-settings.json')).status).toBe(2);
  });

  test('allows edits to other files', () => {
    expect(runGuard(fx, edit('Edit', 'docs/guide.md')).status).toBe(0);
    expect(runGuard(fx, edit('Write', '.claude/cloud/setup.sh')).status).toBe(0);
  });

  test('allows edits to guard files when the hook starts with the switch off', () => {
    const run = runGuard(fx, edit('Edit', '.claude/settings.json'), {
      LS_ENFORCE_BRANCH_NAMES: '0',
    });
    expect(run.status).toBe(0);
    expect(run.json().systemMessage).toMatch(/^Branch guard \(warning only\):/);
  });
});

describe('guard faults (T013)', () => {
  test('allows malformed stdin silently', () => {
    const run = runGuard(fx, 'not json');
    expect(run.status).toBe(0);
    expect(run.stdout).toBe('');
    expect(run.stderr).toBe('');
  });

  test('warns and allows a non-git command on a fault', () => {
    const run = runBash(fx, 'ls', FAULT);
    expect(run.status).toBe(0);
    expect(run.json().systemMessage).toMatch(/^Branch guard unavailable: .*LS_GUARD_FORCE_FAULT/);
  });

  test('warns and allows git commit on a fault when the hook starts with the switch off', () => {
    fx.branch('chore/session-abc123');
    const run = runBash(fx, 'git commit -m "x"', { ...FAULT, LS_ENFORCE_BRANCH_NAMES: '0' });
    expect(run.status).toBe(0);
    expect(run.json().systemMessage).toMatch(
      /^Branch guard \(warning only\): Branch guard unavailable:/
    );
  });

  test('ignores the fault flag outside test mode', () => {
    fx.branch('chore/session-abc123');
    const run = runBash(fx, 'git commit -m "x"', { ...FAULT, NODE_ENV: 'production' });
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/session placeholder/);
  });

  test("refuses git commit with 'Branch guard unavailable' when the validator fails to load", () => {
    fx.branch('feat/good-name');
    const run = runBash(fx, 'git commit -m "x"', FAULT);
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(
      /^Branch guard unavailable: .*Open an issue on lightspeedwp\/\.github/
    );
  });

  // The validator being unavailable must not become the way around
  // self-protection: a guard file is still a guard file when the hook is the
  // thing that failed, for both the edit tools and a shell write.
  test('refuses an Edit to a guard file on a fault', () => {
    const run = runGuard(
      fx,
      { tool_name: 'Edit', tool_input: { file_path: '.claude/hooks/enforce-branch-name.mjs' } },
      FAULT
    );
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/^Branch guard unavailable:/);
  });

  test('refuses a Write to a guard file on a fault', () => {
    const run = runGuard(
      fx,
      { tool_name: 'Write', tool_input: { file_path: '.claude/settings.json' } },
      FAULT
    );
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/^Branch guard unavailable:/);
  });

  test('refuses a shell write to a guard file on a fault', () => {
    const run = runBash(fx, 'rm .claude/hooks/enforce-branch-name.mjs', FAULT);
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/^Branch guard unavailable:/);
  });

  test('refuses a heredoc redirect to a guard file on a fault', () => {
    const run = runBash(fx, "cat <<'EOF' > .claude/settings.json\n{}\nEOF", FAULT);
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/^Branch guard unavailable:/);
  });

  test('still allows an edit to a normal file on a fault', () => {
    const run = runGuard(fx, { tool_name: 'Edit', tool_input: { file_path: 'README.md' } }, FAULT);
    expect(run.status).toBe(0);
    expect(run.json().systemMessage).toMatch(/^Branch guard unavailable:/);
  });

  test('refuses MCP create_pull_request on a fault', () => {
    const run = runGuard(
      fx,
      mcp('create_pull_request', { head: 'feat/a-b', base: 'develop' }),
      FAULT
    );
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/^Branch guard unavailable:/);
  });

  test.each(['git branch -D old-thing', 'git checkout -b feat/new-thing', 'gh pr create --fill'])(
    'refuses the branch operation %s on a fault (FR-012a)',
    (command) => {
      const run = runBash(fx, command, FAULT);
      expect(run.status).toBe(2);
      // Status 2 alone proves nothing here: the normal path refuses these too.
      // The refusal message is what shows the fault path is the reason.
      expect(run.stderr).toMatch(/^Branch guard unavailable:/);
    }
  );

  test('allows switching to an existing branch on a fault, with a warning (FR-012a)', () => {
    const run = runBash(fx, 'git switch develop', FAULT);
    expect(run.status).toBe(0);
    expect(run.json().systemMessage).toMatch(/Branch guard unavailable/);
  });
});

describe('unusual git states (FR-005, FR-006)', () => {
  test('refuses a commit on a detached HEAD with nothing in progress', () => {
    fx.git('checkout', '--quiet', '--detach');
    const run = runBash(fx, 'git commit -m "x"');
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/HEAD is detached/);
  });

  test('judges a commit during a rebase by the branch being rebased', () => {
    fx.branch('claude/x-abc123');
    fx.write('docs/a.md', 'a\n');
    fx.git('commit', '--quiet', '-m', 'a');
    fx.git('checkout', '--quiet', 'develop');
    fx.write('docs/a.md', 'b\n');
    fx.git('commit', '--quiet', '-m', 'b');
    fx.git('checkout', '--quiet', 'claude/x-abc123');
    try {
      fx.git('rebase', 'develop');
    } catch {
      // The conflicting rebase stops with a detached HEAD, as intended.
    }
    const run = runBash(fx, 'git commit -m "resolve"');
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/claude\/x-abc123/);
  });

  test('allows a force-push to a compliant, unprotected branch', () => {
    fx.branch('feat/good-name');
    expect(runBash(fx, 'git push --force-with-lease origin feat/good-name').status).toBe(0);
  });

  test('judges a refspec push by its target branch', () => {
    fx.branch('feat/good-name');
    expect(runBash(fx, 'git push origin feat/good-name:claude/other').status).toBe(2);
    expect(runBash(fx, 'git push upstream HEAD:feat/other-name').status).toBe(0);
  });
});

describe('speed on the normal path (T041, SC-008)', () => {
  const median = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  };

  test('adds 150 ms or less per call and makes no network checks', () => {
    fx.branch('feat/good-name');
    runBash(fx, 'git status'); // Warm the filesystem cache before timing.
    fx.clearCalls();

    const timings = [];
    for (let i = 0; i < 20; i += 1) {
      const command = i % 2 ? 'git commit -m "x"' : 'git status';
      const start = process.hrtime.bigint();
      const run = runBash(fx, command);
      timings.push(Number(process.hrtime.bigint() - start) / 1e6);
      expect(run.status).toBe(0);
    }

    expect(median(timings)).toBeLessThanOrEqual(150);
    expect(fx.calls().filter((call) => /^(gh |git ls-remote)/.test(call))).toEqual([]);
  });
});

describe('the guard launcher (API ref deletion, CodeRabbit #3524)', () => {
  // `gh api -X DELETE repos/.../git/refs/heads/main` is the REST form of the
  // remote deletion the push path refuses. Skipping DELETE left the documented
  // protection dependent on which command was used.
  test.each(['main', 'develop'])('refuses deleting the %s ref through the API', (branch) => {
    fx.branch('feat/good-name');
    const run = runGuard(fx, {
      tool_name: 'Bash',
      tool_input: {
        command: `gh api -X DELETE repos/lightspeedwp/.github/git/refs/heads/${branch}`,
      },
    });
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/protected/);
  });

  test('still allows deleting an unprotected ref through the API', () => {
    fx.branch('feat/good-name');
    const run = runGuard(fx, {
      tool_name: 'Bash',
      tool_input: {
        command: 'gh api -X DELETE repos/lightspeedwp/.github/git/refs/heads/feat/good-name',
      },
    });
    expect(run.status).toBe(0);
  });
});

describe('cd resolution, the REST PR check and the fault path (CodeRabbit #3524)', () => {
  // A cd in the same list moves the directory the following git commands run in.
  // Judging them against the hook's own directory let a commit into a checkout
  // on main through, which is the one thing the guard exists to stop.
  test('judges a git command after a cd against the directory it runs in', () => {
    const other = createFixture();
    try {
      // The other checkout is on main and this one is on a compliant branch, so
      // the two answers differ. Asserting only the exit code is not enough: the
      // guard refuses for several unrelated reasons, and before the fix this case
      // was refused because the *first* repository was read as detached rather
      // than because main was seen. The message names the branch that was judged.
      other.branch('main');
      const run = runBash(fx, `cd ${JSON.stringify(other.repo)} && git commit -m "x"`, {
        CLAUDE_PROJECT_DIR: path.dirname(other.repo),
      });
      expect(run.status).toBe(2);
      expect(run.stderr).toMatch(/'main' is protected/);
    } finally {
      other.cleanup();
    }
  });

  // `git -C` applies to the one invocation it prefixes. When the directory and
  // branch were loop-level, the commit in the second segment was judged against
  // the first one's checkout.
  // `git -C` also applies to the push it prefixes: the target has to be judged
  // against the checkout the push comes from, not the one the hook started in.
  // The push names a protected branch, and the *other* checkout is the one on it,
  // so the refusal can only come from that checkout being read. Naming a
  // documentation path instead would be refused by the base-branch exception and
  // would pass even with the -C scoping broken.
  test('judges a git -C push against the checkout it comes from', () => {
    const other = createFixture();
    try {
      other.branch('main');
      fx.branch('feat/good-name');
      const run = runBash(fx, `git -C ${JSON.stringify(other.repo)} push origin HEAD:main`, {
        CLAUDE_PROJECT_DIR: path.dirname(other.repo),
      });
      expect(run.status).toBe(2);
      expect(run.stderr).toMatch(/'main' is protected/);
    } finally {
      other.cleanup();
    }
  });

  // The same command with an unprotected target is allowed, which is what makes
  // the refusal attributable to the -C rather than to the refspec.
  test('allows that push when the branch it names is not protected', () => {
    const other = createFixture();
    try {
      other.branch('feat/other-work');
      fx.branch('feat/good-name');
      const run = runBash(
        fx,
        `git -C ${JSON.stringify(other.repo)} push origin HEAD:feat/other-work`,
        { CLAUDE_PROJECT_DIR: path.dirname(other.repo) }
      );
      expect(run.status).toBe(0);
    } finally {
      other.cleanup();
    }
  });

  test('does not carry git -C over to the next command', () => {
    const other = createFixture();
    try {
      other.branch('feat/other-work');
      fx.branch('main');
      const run = runBash(
        fx,
        `git -C ${JSON.stringify(other.repo)} log -1 >/dev/null; git commit -m "x"`,
        { CLAUDE_PROJECT_DIR: path.dirname(other.repo) }
      );
      // main is protected, and this checkout is the one the commit lands in.
      expect(run.status).toBe(2);
      expect(run.stderr).toMatch(/'main' is protected/);
    } finally {
      other.cleanup();
    }
  });

  test('still allows a commit after a cd into a compliant checkout', () => {
    const other = createFixture();
    try {
      other.branch('feat/other-work');
      const run = runBash(fx, `cd ${JSON.stringify(other.repo)} && git commit -m "x"`, {
        CLAUDE_PROJECT_DIR: path.dirname(other.repo),
      });
      expect(run.status).toBe(0);
    } finally {
      other.cleanup();
    }
  });

  // The contract requires the REST endpoint because a cloud session cannot reach
  // GraphQL. `gh pr list` failing there made hasOpenPr return false, so the legacy
  // exception never applied and every commit on an existing PR branch was refused.
  test('asks for open pull requests over REST, not through the GraphQL-backed gh pr list', () => {
    fx.branch('copilot/legacy');
    fx.git('push', '--quiet', 'origin', 'copilot/legacy');
    const run = runBash(fx, 'git commit -m "x"', { GH_STUB_MODE: 'open' });
    expect(run.status).toBe(0);
    const calls = fx.calls().filter((call) => call.startsWith('gh '));
    expect(calls.some((call) => call.includes('api -X GET repos/lightspeedwp/.github/pulls'))).toBe(
      true
    );
    expect(calls.some((call) => call.includes('pr list'))).toBe(false);
  });

  // A command handed to another shell is the same command as the unquoted form, so
  // it is read rather than disclaimed. A combined cluster is the common form in
  // agent-issued commands, and there the `-c` sits inside one word like "-lc", so
  // a lookup for a standalone "-c" missed it entirely.
  test.each(['sh -c', 'bash -c', 'zsh -c', 'bash -lc', 'sh -ec'])(
    'refuses a protected push hidden inside %s',
    (form) => {
      fx.branch('feat/good-name');
      expect(runBash(fx, `${form} "git push origin main"`).status).toBe(2);
    }
  );

  test('refuses a placeholder commit hidden inside a nested shell', () => {
    fx.branch('chore/session-abc123');
    expect(runBash(fx, `bash -c "git commit -m 'x'"`).status).toBe(2);
  });

  // A wrapper's own options and leading values sit between it and the command.
  // Reading one of them as the command name left the push behind it unchecked.
  // `env -i` is excluded from the command list below because it clears the
  // environment, which takes the stubbed git off PATH and makes the command fail
  // for an unrelated reason. It is covered by the `commandOf` assertion instead.
  test.each([
    'timeout 60 git push origin main',
    'timeout --preserve-status 30 git push origin main',
    'timeout -s TERM 5 git push origin main',
    'nice -n 10 git push origin main',
    'stdbuf -o0 git push origin main',
  ])('refuses the protected push behind %s', (command) => {
    fx.branch('feat/good-name');
    expect(runBash(fx, command).status).toBe(2);
  });

  test('still allows a compliant command behind a wrapper', () => {
    fx.branch('feat/good-name');
    expect(runBash(fx, 'timeout 60 git status').status).toBe(0);
    expect(runBash(fx, 'nice -n 10 git status').status).toBe(0);
  });

  // `env -i` cannot be exercised through a real command here: clearing the
  // environment takes the stubbed git off PATH, so the command fails before the
  // guard can judge it. The option handling is asserted against the guard's own
  // wrapper list instead, which is what decides the resolution.
  // A cloud session reaches GitHub through a local proxy whose path carries the
  // repository after a `git/` prefix, and whose authority is the proxy rather than
  // github.com. Reading only the authority, or requiring exactly two path
  // segments, meant the legacy pull-request exception and the gh checks silently
  // never ran there.
  test.each([
    'http://local_proxy@127.0.0.1:/git/lightspeedwp/.github',
    'http://local_proxy@127.0.0.1:/git/lightspeedwp/.github.git',
  ])('identifies the repository behind the cloud proxy URL %s', (url) => {
    fx.branch('copilot/fix-login');
    fx.git('push', '--quiet', 'origin', 'copilot/fix-login');
    // A cloud session has no GitHub remote, only the proxy. The fixture's GitHub
    // remote is removed so the lookup has nothing else to find: with it still
    // present the answer comes from there and the proxy is never consulted, which
    // is exactly the gap this covers.
    fx.git('remote', 'remove', 'github');
    fx.git('remote', 'set-url', '--push', 'origin', url);
    const run = runBash(fx, 'git commit -m "x"', { GH_STUB_MODE: 'open' });
    expect(run.status).toBe(0);
    const calls = fx.calls().filter((call) => call.startsWith('gh '));
    expect(calls.some((call) => call.includes('repos/lightspeedwp/.github/pulls'))).toBe(true);
  });

  // The check makes two network calls of up to five seconds each, and it ran once
  // per refspec and once per commit, so a push naming several branches held the
  // guard for tens of seconds. It is now cached per branch and bounded in total.
  // The time spent is accumulated as a number. A Set of durations drops duplicate
  // values, so several checks that each took the same number of milliseconds would
  // have been counted once and the budget would not have been reached.
  test('accumulates the time spent rather than collecting distinct durations', () => {
    const guard = fs.readFileSync(GUARD, 'utf8');
    expect(guard).toMatch(/openPrSpent \+= Date\.now\(\) - started;/);
    // The spent time is not collected anywhere: only the cache is a Set-like
    // structure, and it holds answers rather than durations.
    expect(guard).not.toMatch(/openPrSpent\.(?:add|set)\(/);
    expect(guard).toMatch(/let openPrSpent = 0;/);
  });

  // Each call is capped by the time left, so a check started just inside the
  // budget cannot overrun it by a whole timeout and reach the hook timeout.
  test('caps each pull-request call by the time left in the budget', () => {
    const guard = fs.readFileSync(GUARD, 'utf8');
    expect(guard).toMatch(/const left = PR_CHECK_BUDGET_MS - openPrSpent;/);
    // Halved, because the check makes two sequential calls and each was given the
    // whole remainder, letting one check take twice the budget.
    expect(guard).toMatch(/Math\.max\(Math\.floor\(left \/ 2\), 1000\)/);
  });

  test('checks the pull request once per branch however many refspecs name it', () => {
    fx.branch('copilot/fix-login');
    fx.git('push', '--quiet', 'origin', 'copilot/fix-login');
    fx.clearCalls();
    const run = runBash(
      fx,
      'git push origin copilot/fix-login copilot/fix-login:copilot/fix-login HEAD:copilot/fix-login',
      { GH_STUB_MODE: 'open' }
    );
    const calls = fx.calls();
    expect(calls.filter((call) => call.startsWith('gh ')).length).toBe(1);
    expect(calls.filter((call) => call.startsWith('git ls-remote')).length).toBe(1);
    // The verdict is still the guard's own: the branch is allowed.
    expect(run.status).toBe(0);
  });

  // GraphQL reaches the same writes as the REST API through a different
  // transport, and the whole document arrives as one `query=` field, so there is
  // no `repos/...` path to match. Every call was allowed, including a commit
  // straight to main.
  test('refuses a createCommitOnBranch naming the base branch', () => {
    fx.branch('feat/good-name');
    const command =
      'gh api graphql -f query=\'mutation { createCommitOnBranch(input: {branch: {repositoryNameWithOwner: "lightspeedwp/.github", branchName: "main"}, message: {headline: "x"}}) { commit { oid } } }\'';
    const run = runBash(fx, command);
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/protected/);
  });

  test.each([
    ['createCommitOnBranch', 'develop'],
    ['createCommitOnBranch', 'chore/session-abc123'],
  ])('refuses a %s naming %s', (mutation, branch) => {
    fx.branch('feat/good-name');
    const command = `gh api graphql -f query='mutation { ${mutation}(input: {branch: {repositoryNameWithOwner: "lightspeedwp/.github", branchName: "${branch}"}, message: {headline: "x"}}) { commit { oid } } }'`;
    expect(runBash(fx, command).status).toBe(2);
  });

  test.each([
    ['createCommitOnBranch', 'feat/good-name', 0],
    ['createCommitOnBranch', 'feat/new-thing', 0],
  ])('allows a %s naming %s', (mutation, branch, expected) => {
    fx.branch('feat/good-name');
    const command = `gh api graphql -f query='mutation { ${mutation}(input: {branch: {repositoryNameWithOwner: "lightspeedwp/.github", branchName: "${branch}"}, message: {headline: "x"}}) { commit { oid } } }'`;
    expect(runBash(fx, command).status).toBe(expected);
  });

  // createRef is given a qualified ref name, so the branch part is what is judged.
  test.each([
    ['refs/heads/main', 2],
    ['refs/heads/feat/good-name', 0],
  ])('refuses a createRef of %s only when it is a forbidden branch', (ref, expected) => {
    fx.branch('feat/good-name');
    const command = `gh api graphql -f query='mutation { createRef(input: {repositoryId: "R_1", name: "${ref}", oid: "a1b2c3d4e5"}) { clientMutationId } }'`;
    expect(runBash(fx, command).status).toBe(expected);
  });

  // updateRef and deleteRef identify their ref by node id, so nothing in the
  // document names a branch. A check that cannot be completed refuses.
  test.each(['updateRef', 'deleteRef'])('refuses a %s that names no branch', (mutation) => {
    fx.branch('feat/good-name');
    const command = `gh api graphql -f query='mutation { ${mutation}(input: {refId: "REF_kwDOabc"}) { clientMutationId } }'`;
    expect(runBash(fx, command).status).toBe(2);
  });

  // A GraphQL call names no owner in its path, so the owner comes from the
  // document. The contract allows a call whose owner isn't `lightspeedwp`, and a
  // document naming no repository has not said which one it means.
  test.each([
    ['another organisation', 'someoneelse/otherrepo', 0],
    ['this organisation', 'lightspeedwp/.github', 2],
    // A document naming no repository is still checked. Only
    // createCommitOnBranch takes `repositoryNameWithOwner`, so the ref mutations
    // above name no owner and could equally target this organisation.
    ['no repository named', '', 2],
  ])('judges a mutation in %s', (_label, repo, expected) => {
    fx.branch('feat/good-name');
    const named = repo ? `repositoryNameWithOwner: "${repo}", ` : '';
    const document = `mutation { createCommitOnBranch(input: {branch: {${named}branchName: "main"}, message: {headline: "x"}}) { commit { oid } } }`;
    expect(runBash(fx, `gh api graphql -f query='${document}'`).status).toBe(expected);
  });

  // A document may carry several mutations, and one of them must not vouch for
  // another. Each case here was a bypass: a foreign repository on one field, or a
  // compliant branch on the next, decided the verdict of a ref mutation beside it.
  const withSecondField = (repo, branch, tail) =>
    `mutation { a: createCommitOnBranch(input: {branch: {repositoryNameWithOwner: "${repo}", branchName: "${branch}"}, message: {headline: "x"}}) { commit { oid } } b: ${tail} }`;

  test.each([
    [
      'a foreign repository beside a createRef of main',
      withSecondField(
        'someoneelse/otherrepo',
        'feat/ok-name',
        'createRef(input: {repositoryId: "R_1", name: "refs/heads/main", oid: "a1b2"}) { clientMutationId }'
      ),
    ],
    [
      'a compliant branch beside a deleteRef',
      withSecondField(
        'lightspeedwp/.github',
        'feat/ok-name',
        'deleteRef(input: {refId: "REF_MAIN"}) { clientMutationId }'
      ),
    ],
    [
      'a foreign repository beside a deleteRef',
      withSecondField(
        'someoneelse/otherrepo',
        'feat/ok-name',
        'deleteRef(input: {refId: "REF_X"}) { clientMutationId }'
      ),
    ],
  ])('refuses a document carrying %s', (_label, document) => {
    fx.branch('feat/good-name');
    expect(runBash(fx, `gh api graphql -f query='${document}'`).status).toBe(2);
  });

  // The document carries no ref mutation, so a foreign owner does decide it.
  test.each([
    [
      'a compliant branch',
      withSecondField('otherorg/x', 'feat/ok-name', 'commit(status: COMMITTED) { oid }'),
    ],
    [
      'a compliant ref',
      'mutation { createRef(input: {repositoryId: "R_1", name: "refs/heads/feat/ok-name", oid: "a1"}) { clientMutationId } }',
    ],
  ])('allows a document in another organisation carrying %s', (_label, document) => {
    fx.branch('feat/good-name');
    expect(runBash(fx, `gh api graphql -f query='${document}'`).status).toBe(0);
  });

  // `createRef` may bind its name to a GraphQL variable. gh's help says every field
  // other than `query` is sent as a variable, so `name: $n` with `-f n=refs/heads/main`
  // writes `main` while the document never contains the word. The guard resolves the
  // variable and judges the value, so a variable name is not a way round the check
  // and not a way to be refused for something that was always allowed.
  test.each([
    ['a protected name', 'refs/heads/main', 2],
    ['the base branch', 'refs/heads/develop', 2],
    ['a compliant name', 'refs/heads/feat/ok-name', 0],
  ])('judges a createRef whose name is a variable carrying %s', (_label, value, expected) => {
    fx.branch('feat/good-name');
    const document =
      'mutation ($n: String!) { createRef(input: {repositoryId: "R_1", name: $n, oid: "a1b2"}) { clientMutationId } }';
    const command = `gh api graphql -f query='${document}' -f n=${value}`;
    expect(runBash(fx, command).status).toBe(expected);
  });

  test.each(['branchName', 'name'])(
    'scopes a direct %s variable to its enclosing repository',
    (field) => {
      fx.branch('feat/good-name');
      const foreignOwner = 'other-org/other-repo';
      const document = `mutation ($n: String!) {
        a: createCommitOnBranch(input: {branch: {repositoryNameWithOwner: "${foreignOwner}", ${field}: $n}, message: {headline: "x"}}) { commit { oid } }
        b: createCommitOnBranch(input: {branch: {repositoryNameWithOwner: "lightspeedwp/.github", branchName: "feat/ok-name"}, message: {headline: "x"}}) { commit { oid } }
      }`;
      expect(runBash(fx, `gh api graphql -f query='${document}' -f n=main`).status).toBe(0);
      const localDocument = document.replace(foreignOwner, 'lightspeedwp/.github');
      expect(runBash(fx, `gh api graphql -f query='${localDocument}' -f n=main`).status).toBe(2);
    }
  );

  test('refuses a createRef that names no branch at all', () => {
    fx.branch('feat/good-name');
    const document =
      'mutation { createRef(input: {repositoryId: "R_1", oid: "a1b2"}) { clientMutationId } }';
    expect(runBash(fx, `gh api graphql -f query='${document}'`).status).toBe(2);
  });

  // A branch-writing mutation whose branch name is a variable the guard cannot read
  // is refused. The value may be supplied only in an `--input` body's `variables`
  // map, which is not a field, so nothing on the command line names the branch.
  test('refuses a commit to a protected branch named only in an input body', () => {
    fx.branch('feat/good-name');
    const file = path.join(fx.repo, 'commit.json');
    fs.writeFileSync(
      file,
      JSON.stringify({
        query:
          'mutation ($branchName: String!) { createCommitOnBranch(input: {branch: {repositoryNameWithOwner: "lightspeedwp/.github", branchName: $branchName}, message: {headline: "x"}}) { commit { oid } } }',
        variables: { branchName: 'main' },
      })
    );
    expect(runBash(fx, `gh api graphql --input ${file}`).status).toBe(2);
  });

  // A variable supplied only in an `--input` body's `variables` map is read, so
  // a compliant mutation is allowed rather than refused as unreadable
  // (issue #3691, gap 4).
  test('allows a commit to a compliant branch named only in an input body', () => {
    fx.branch('feat/good-name');
    const file = path.join(fx.repo, 'compliant-commit.json');
    fs.writeFileSync(
      file,
      JSON.stringify({
        query:
          'mutation ($branchName: String!) { createCommitOnBranch(input: {branch: {repositoryNameWithOwner: "lightspeedwp/.github", branchName: $branchName}, message: {headline: "x"}}) { commit { oid } } }',
        variables: { branchName: 'feat/ok-name' },
      })
    );
    expect(runBash(fx, `gh api graphql --input ${file}`).status).toBe(0);
  });

  // A whole input object bound to one variable names no branch key in the
  // document itself. The leaves the body map carries are judged instead, and a
  // mutation whose target cannot be read at all is refused (issue #3691, gap 1).
  test.each([
    ['a protected branch', 'main', 2],
    ['a compliant branch', 'feat/ok-name', 0],
  ])(
    'judges a createCommitOnBranch whose input is the variable $b naming %s',
    (_label, branch, expected) => {
      fx.branch('feat/good-name');
      const file = path.join(fx.repo, 'whole-input.json');
      fs.writeFileSync(
        file,
        JSON.stringify({
          query:
            'mutation ($b: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $b) { commit { oid } } }',
          variables: {
            b: {
              branch: { repositoryNameWithOwner: 'lightspeedwp/.github', branchName: branch },
              message: { headline: 'x' },
            },
          },
        })
      );
      expect(runBash(fx, `gh api graphql --input ${file}`).status).toBe(expected);
    }
  );

  // The field-flag spelling of a whole input object: gh sends nested input as
  // `b[branch][branchName]`, which the guard resolves rather than allowing
  // through unseen (issue #3691, gap 1).
  test.each([
    ['a protected branch', 'main', 2],
    ['a compliant branch', 'feat/ok-name', 0],
  ])('judges field-flag input object $b naming %s', (_label, branch, expected) => {
    fx.branch('feat/good-name');
    const document =
      'mutation ($b: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $b) { commit { oid } } }';
    const command =
      `gh api graphql -f query='${document}' ` +
      '-F b[branch][repositoryNameWithOwner]=lightspeedwp/.github ' +
      `-F b[branch][branchName]=${branch} -F b[message][headline]=x`;
    expect(runBash(fx, command).status).toBe(expected);
  });

  // `mergeBranch` writes to the branch named by `base`, which was never read, so a
  // merge into a protected branch passed (issue #3691, gap 7). Each spelling a
  // branch write has is judged: a literal, a variable, and a whole input object.
  describe('mergeBranch writes to its base (issue #3691, gap 7)', () => {
    const merge = (base) =>
      `mutation { mergeBranch(input: {base: "${base}", head: "feat/ok-name", repositoryId: "R"}) { clientMutationId } }`;

    test.each([
      ['main', 2],
      ['develop', 2],
      ['feat/ok-name', 0],
    ])('judges a literal base of %s', (base, expected) => {
      fx.branch('feat/good-name');
      expect(runBash(fx, `gh api graphql -f query='${merge(base)}'`).status).toBe(expected);
    });

    test('ignores a protected name given only as the head being merged in', () => {
      fx.branch('feat/good-name');
      const document =
        'mutation { mergeBranch(input: {base: "feat/ok-name", head: "main", repositoryId: "R"}) { clientMutationId } }';
      expect(runBash(fx, `gh api graphql -f query='${document}'`).status).toBe(0);
    });

    test.each([
      ['main', 2],
      ['feat/ok-name', 0],
    ])('judges a base bound to a variable naming %s', (base, expected) => {
      fx.branch('feat/good-name');
      const document =
        'mutation ($b: String!) { mergeBranch(input: {base: $b, head: "feat/ok-name", repositoryId: "R"}) { clientMutationId } }';
      expect(runBash(fx, `gh api graphql -f query='${document}' -f b=${base}`).status).toBe(
        expected
      );
    });

    test.each([
      ['main', 2],
      ['feat/ok-name', 0],
    ])('judges a whole input object naming %s in an --input body', (base, expected) => {
      fx.branch('feat/good-name');
      const file = path.join(fx.repo, 'merge-input.json');
      fs.writeFileSync(
        file,
        JSON.stringify({
          query: 'mutation ($i: MergeBranchInput!) { mergeBranch(input: $i) { clientMutationId } }',
          variables: { i: { base, head: 'feat/ok-name', repositoryId: 'R' } },
        })
      );
      expect(runBash(fx, `gh api graphql --input ${file}`).status).toBe(expected);
    });

    test('refuses a merge whose base cannot be read at all', () => {
      fx.branch('feat/good-name');
      const document =
        'mutation ($i: MergeBranchInput!) { mergeBranch(input: $i) { clientMutationId } }';
      expect(runBash(fx, `gh api graphql -f query='${document}'`).status).toBe(2);
    });

    test('refuses a merge into main on the fault path too', () => {
      fx.branch('feat/good-name');
      expect(runBash(fx, `gh api graphql -f query='${merge('main')}'`, FAULT).status).toBe(2);
    });
  });

  test('refuses a createCommitOnBranch whose input variable names no branch at all', () => {
    fx.branch('feat/good-name');
    const document =
      'mutation ($b: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $b) { commit { oid } } }';
    expect(runBash(fx, `gh api graphql -f query='${document}'`).status).toBe(2);
  });

  // A nested input object in the body variables map is read through its leaf:
  // `branch: $b` with variables.b = {branchName} is judged on the leaf rather
  // than refused as unreadable.
  test.each([
    ['a protected branch', 'main', 2],
    ['a compliant branch', 'feat/ok-name', 0],
  ])('judges branch $b bound to a body object naming %s', (_label, branch, expected) => {
    fx.branch('feat/good-name');
    const file = path.join(fx.repo, 'nested-body.json');
    fs.writeFileSync(
      file,
      JSON.stringify({
        query:
          'mutation ($b: BranchInput!) { createCommitOnBranch(input: {branch: $b, message: {headline: "x"}}) { commit { oid } } }',
        variables: {
          b: { repositoryNameWithOwner: 'lightspeedwp/.github', branchName: branch },
        },
      })
    );
    expect(runBash(fx, `gh api graphql --input ${file}`).status).toBe(expected);
  });

  // When `--input` supplies the body, gh puts field flags in the URL query
  // string, where the GraphQL endpoint ignores them: the body's variables
  // decide, even when a flag names the opposite branch.
  test.each([
    ['a hostile body beside a compliant flag', 'main', 'feat/ok-name', 2],
    ['a compliant body beside a hostile flag', 'feat/ok-name', 'main', 0],
  ])('judges %s', (_label, bodyBranch, flagBranch, expected) => {
    fx.branch('feat/good-name');
    const file = path.join(fx.repo, 'conflict.json');
    fs.writeFileSync(
      file,
      JSON.stringify({
        query:
          'mutation ($branchName: String!) { createCommitOnBranch(input: {branch: {repositoryNameWithOwner: "lightspeedwp/.github", branchName: $branchName}, message: {headline: "x"}}) { commit { oid } } }',
        variables: { branchName: bodyBranch },
      })
    );
    expect(runBash(fx, `gh api graphql --input ${file} -f branchName=${flagBranch}`).status).toBe(
      expected
    );
  });

  // A whole input object naming a foreign repository stays out of scope, like a
  // literal repositoryNameWithOwner in another organisation.
  test('allows input $b naming main in a foreign repository (body variables)', () => {
    fx.branch('feat/good-name');
    const file = path.join(fx.repo, 'foreign-input.json');
    fs.writeFileSync(
      file,
      JSON.stringify({
        query:
          'mutation ($b: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $b) { commit { oid } } }',
        variables: {
          b: {
            branch: { repositoryNameWithOwner: 'other-org/other-repo', branchName: 'main' },
            message: { headline: 'x' },
          },
        },
      })
    );
    expect(runBash(fx, `gh api graphql --input ${file}`).status).toBe(0);
  });

  test('allows input $b naming main in a foreign repository (field flags)', () => {
    fx.branch('feat/good-name');
    const document =
      'mutation ($b: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $b) { commit { oid } } }';
    const command =
      `gh api graphql -f query='${document}' ` +
      '-F b[branch][repositoryNameWithOwner]=other-org/other-repo ' +
      '-F b[branch][branchName]=main -F b[message][headline]=x';
    expect(runBash(fx, command).status).toBe(0);
  });

  // The foreign scope travels with the name it scopes: a foreign repository
  // bound to an unrelated variable does not vouch for a write whose own
  // repository cannot be read.
  test('refuses input $b naming main beside an unrelated foreign variable', () => {
    fx.branch('feat/good-name');
    const file = path.join(fx.repo, 'unrelated-foreign.json');
    fs.writeFileSync(
      file,
      JSON.stringify({
        query:
          'mutation ($b: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $b) { commit { oid } } }',
        variables: {
          b: { branch: { branchName: 'main' }, message: { headline: 'x' } },
          f: { repositoryNameWithOwner: 'other-org/other-repo' },
        },
      })
    );
    expect(runBash(fx, `gh api graphql --input ${file}`).status).toBe(2);
  });

  // A compliant field beside a variable-bound createRef of main: the variable
  // leaf is judged on its own value, so the compliant name cannot vouch for
  // the ref write (issue #3691, gap 2, input-variable shape).
  test('refuses a variable-bound createRef of main beside a compliant field', () => {
    fx.branch('feat/good-name');
    const document =
      'mutation ($i: CreateRefInput!) { a: createCommitOnBranch(input: {branch: {repositoryNameWithOwner: "lightspeedwp/.github", branchName: "feat/ok-name"}, message: {headline: "h"}}) { commit { oid } } b: createRef(input: $i) { clientMutationId } }';
    const command =
      `gh api graphql -f query='${document}' ` +
      '-F i[repositoryId]=R_1 -F i[name]=refs/heads/main -f i[oid]=a1b2c3';
    expect(runBash(fx, command).status).toBe(2);
  });

  test('refuses a commit whose branch variable cannot be read at all', () => {
    fx.branch('feat/good-name');
    const document =
      'mutation ($branchName: String!) { createCommitOnBranch(input: {branch: {repositoryNameWithOwner: "lightspeedwp/.github", branchName: $branchName}, message: {headline: "x"}}) { commit { oid } } }';
    expect(
      runBash(fx, `gh api graphql -f query='${document}' -F b[branch][branchName]=@absent.graphql`)
        .status
    ).toBe(2);
  });

  // A GraphQL comment is not an input field, and neither is text inside a string.
  test('refuses a protected write whose owner is only named in a comment', () => {
    fx.branch('feat/good-name');
    const document = [
      'mutation ($n: String!) { createCommitOnBranch(input: {branch: {',
      '# repositoryNameWithOwner: "other-org/other-repo"',
      'repositoryNameWithOwner: "lightspeedwp/.github", branchName: $n},',
      'message: {headline: "x"}}) { commit { oid } } }',
    ].join('\n');
    expect(runBash(fx, `gh api graphql -f query='${document}' -f n=main`).status).toBe(2);
  });

  test('refuses a protected write whose owner is only named inside a string', () => {
    fx.branch('feat/good-name');
    const document =
      'mutation { createCommitOnBranch(input: {branch: {branchName: "main"}, message: {headline: """repositoryNameWithOwner: "other-org/other-repo" """}}) { commit { oid } } }';
    expect(runBash(fx, `gh api graphql -f query='${document}'`).status).toBe(2);
  });

  // gh sends the last occurrence of a repeated variable. A last value the guard
  // cannot read leaves the variable unresolved; it is never judged on the earlier value.
  test('refuses a createRef whose repeated variable ends unreadable', () => {
    fx.branch('feat/good-name');
    const document =
      'mutation ($n: String!) { createRef(input: {repositoryId: "R_1", name: $n, oid: "a1b2"}) { clientMutationId } }';
    expect(
      runBash(fx, `gh api graphql -f query='${document}' -f n=refs/heads/feat/ok-name -F n=@-`)
        .status
    ).toBe(2);
  });

  // A foreign write to `main` must not hide a local write to `main`, whatever the order.
  test.each([
    ['foreign first', 'a', 'b'],
    ['local first', 'b', 'a'],
  ])('refuses a local main write beside a foreign one (%s)', (_label, first, second) => {
    fx.branch('feat/good-name');
    const owner = { a: 'other-org/other-repo', b: 'lightspeedwp/.github' };
    const document =
      'mutation ($a: CreateCommitOnBranchInput!, $b: CreateCommitOnBranchInput!) { ' +
      `x: createCommitOnBranch(input: $${first}) { commit { oid } } ` +
      `y: createCommitOnBranch(input: $${second}) { commit { oid } } }`;
    const fields = (name) =>
      `-F ${name}[branch][repositoryNameWithOwner]=${owner[name]} ` +
      `-F ${name}[branch][branchName]=main -F ${name}[message][headline]=x`;
    expect(
      runBash(fx, `gh api graphql -f query='${document}' ${fields('a')} ${fields('b')}`).status
    ).toBe(2);
  });

  test('still allows a foreign-only main write', () => {
    fx.branch('feat/good-name');
    const document =
      'mutation ($a: CreateCommitOnBranchInput!) { x: createCommitOnBranch(input: $a) { commit { oid } } }';
    const command =
      `gh api graphql -f query='${document}' ` +
      '-F a[branch][repositoryNameWithOwner]=other-org/other-repo ' +
      '-F a[branch][branchName]=main -F a[message][headline]=x';
    expect(runBash(fx, command).status).toBe(0);
  });

  // An unresolved whole input is not vouched for by another mutation's resolved name.
  test('refuses an unresolved updateRefs input beside a compliant createRef', () => {
    fx.branch('feat/good-name');
    const file = path.join(fx.repo, 'paired.json');
    fs.writeFileSync(
      file,
      JSON.stringify({
        query:
          'mutation ($i: UpdateRefsInput!) { u: updateRefs(input: $i) { clientMutationId } c: createRef(input: {repositoryId: "R_1", name: "refs/heads/feat/ok-name", oid: "a1"}) { clientMutationId } }',
        variables: { i: { refUpdates: [{ name: 'refs/heads/main', afterOid: 'a1' }] } },
      })
    );
    expect(runBash(fx, `gh api graphql --input ${file}`).status).toBe(2);
  });

  // The value of another option is never an option: a template, header or jq filter
  // that looks like `--input=`, `--query=` or `-f` is that option's value, and gh
  // sends the real flag.
  describe('option values that look like flags', () => {
    const protectedCommit =
      'mutation { createCommitOnBranch(input: {branch: {repositoryNameWithOwner: "lightspeedwp/.github", branchName: "main"}, message: {headline: "x"}}) { commit { oid } } }';

    test('a --template value naming --input does not replace the real body (GraphQL)', () => {
      fx.branch('feat/good-name');
      const decoy = path.join(fx.repo, 'ok.json');
      const real = path.join(fx.repo, 'main.json');
      fs.writeFileSync(decoy, JSON.stringify({ query: 'query { viewer { login } }' }));
      fs.writeFileSync(real, JSON.stringify({ query: protectedCommit }));
      expect(
        runBash(fx, `gh api graphql --input ${real} --template '--input=${decoy}'`).status
      ).toBe(2);
    });

    test('a --template value naming --input does not replace the real body (REST)', () => {
      fx.write('main-body.json', JSON.stringify({ ref: 'refs/heads/main', sha: 'abc' }));
      fx.write('ok-body.json', JSON.stringify({ ref: 'refs/heads/feat/ok-name', sha: 'abc' }));
      const run = runBash(
        fx,
        "gh api -X POST repos/lightspeedwp/.github/git/refs --input main-body.json --template '--input=ok-body.json'"
      );
      expect(run.status).toBe(2);
    });

    test.each([
      ['readable', `-f query='${protectedCommit}'`],
      ['stdin-backed', '-F query=@-'],
    ])('a --template value naming --query does not replace the %s document', (_label, field) => {
      fx.branch('feat/good-name');
      expect(
        runBash(fx, `gh api graphql ${field} --template '--query=query { viewer { login } }'`)
          .status
      ).toBe(2);
    });

    test('a --template value naming -f does not replace a variable', () => {
      fx.branch('feat/good-name');
      const document =
        'mutation ($n: String!) { createRef(input: {repositoryId: "R_1", name: $n, oid: "a1b2"}) { clientMutationId } }';
      expect(
        runBash(
          fx,
          `gh api graphql -f query='${document}' -f n=refs/heads/main -t '-fn=refs/heads/feat/ok-name'`
        ).status
      ).toBe(2);
    });

    test('a --template value naming -fquery= does not replace the document', () => {
      fx.branch('feat/good-name');
      expect(
        runBash(
          fx,
          `gh api graphql -f query='${protectedCommit}' -t '-fquery=query { viewer { login } }'`
        ).status
      ).toBe(2);
    });
  });

  // updateRefs writes several refs, so it is judged per target, and a foreign
  // owner never exempts it.
  describe('updateRefs', () => {
    const foreignCommit =
      'a: createCommitOnBranch(input: {branch: {repositoryNameWithOwner: "other-org/other-repo", branchName: "x"}, message: {headline: "x"}}) { commit { oid } }';

    test('a foreign commit does not exempt an updateRefs of main', () => {
      fx.branch('feat/good-name');
      const document = `mutation { ${foreignCommit} u: updateRefs(input: {repositoryId: "R_1", refUpdates: [{name: "refs/heads/main", afterOid: "a1"}]}) { clientMutationId } }`;
      expect(runBash(fx, `gh api graphql -f query='${document}'`).status).toBe(2);
    });

    test('a compliant literal does not vouch for an unreadable variable target', () => {
      fx.branch('feat/good-name');
      const document =
        'mutation ($n: String!) { updateRefs(input: {repositoryId: "R_1", refUpdates: [{name: "refs/heads/feat/ok-name", afterOid: "a1"}, {name: $n, afterOid: "b2"}]}) { clientMutationId } }';
      expect(runBash(fx, `gh api graphql -f query='${document}' -F n=@-`).status).toBe(2);
    });

    test('a list bound to a variable in an --input body is refused', () => {
      fx.branch('feat/good-name');
      const file = path.join(fx.repo, 'updates.json');
      fs.writeFileSync(
        file,
        JSON.stringify({
          query:
            'mutation ($u: [RefUpdate!]!) { updateRefs(input: {repositoryId: "R_1", refUpdates: $u}) { clientMutationId } }',
          variables: { u: [{ name: 'refs/heads/main', afterOid: 'a1' }] },
        })
      );
      expect(runBash(fx, `gh api graphql --input ${file}`).status).toBe(2);
    });
  });

  // Whole-input resolution is limited to branch-writing arguments: a label or check
  // name beside a branch write is not a branch.
  test('allows a label named main beside a compliant createRef', () => {
    fx.branch('feat/good-name');
    const document =
      'mutation ($i: CreateLabelInput!) { r: createRef(input: {repositoryId: "R_1", name: "refs/heads/feat/ok-name", oid: "a1b2"}) { clientMutationId } l: createLabel(input: $i) { clientMutationId } }';
    expect(
      runBash(
        fx,
        `gh api graphql -f query='${document}' -F i[repositoryId]=R_1 -F i[name]=main -F i[color]=ffffff`
      ).status
    ).toBe(0);
  });

  // GraphQL reads the document, not its spelling: string escapes are decoded, commas
  // outside strings are whitespace, and only a valid name is a variable.
  test('decodes an escaped owner, so a local main write is not treated as foreign', () => {
    fx.branch('feat/good-name');
    const document =
      'mutation ($n: String!) { a: createCommitOnBranch(input: {branch: {repositoryNameWithOwner: "\\u006cightspeedwp/.github", branchName: $n}, message: {headline: "x"}}) { commit { oid } } b: createRef(input: {repositoryId: "R_1", name: "refs/heads/feat/ok-name", oid: "a1"}) { clientMutationId } }';
    expect(runBash(fx, `gh api graphql -f query='${document}' -f n=main`).status).toBe(2);
  });

  test('reads a comma between a field name and its arguments as whitespace', () => {
    fx.branch('feat/good-name');
    const document =
      'mutation ($n: String!) { createRef,(input: {repositoryId: "R_1", name: $n, oid: "a1"}) { clientMutationId } }';
    expect(runBash(fx, `gh api graphql -f query='${document}' -f n=refs/heads/main`).status).toBe(
      2
    );
  });

  test('ignores a body variable key that is not a GraphQL name, whatever its position', () => {
    fx.branch('feat/good-name');
    const file = path.join(fx.repo, 'decoy.json');
    fs.writeFileSync(
      file,
      JSON.stringify({
        query:
          'mutation ($b: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $b) { commit { oid } } }',
        variables: {
          'b[branch][branchName]': 'feat/ok-name',
          b: {
            branch: { repositoryNameWithOwner: 'lightspeedwp/.github', branchName: 'main' },
            message: { headline: 'x' },
          },
        },
      })
    );
    expect(runBash(fx, `gh api graphql --input ${file}`).status).toBe(2);
  });

  // GraphQL has two string forms, and a variable may be a whole list entry or
  // have a name that exists on every plain object.
  test.each([
    [
      'a block-string branchName',
      'mutation { createCommitOnBranch(input: {branch: {repositoryNameWithOwner: "lightspeedwp/.github", branchName: """main"""}, message: {headline: "x"}}) { commit { oid } } }',
    ],
    [
      'a block-string updateRefs name',
      'mutation { updateRefs(input: {repositoryId: "R_1", refUpdates: [{name: """refs/heads/main""", afterOid: "a1"}]}) { clientMutationId } }',
    ],
  ])('refuses a protected write named with %s', (_label, document) => {
    fx.branch('feat/good-name');
    expect(runBash(fx, `gh api graphql -f query='${document}'`).status).toBe(2);
  });

  test.each([
    ['a standalone entry variable', '[$u]'],
    [
      'an entry variable beside a compliant literal',
      '[{name: "refs/heads/feat/ok-name", afterOid: "a1"}, $u]',
    ],
  ])('refuses updateRefs with %s', (_label, list) => {
    fx.branch('feat/good-name');
    const file = path.join(fx.repo, 'entries.json');
    fs.writeFileSync(
      file,
      JSON.stringify({
        query: `mutation ($u: RefUpdate!) { updateRefs(input: {repositoryId: "R_1", refUpdates: ${list}}) { clientMutationId } }`,
        variables: { u: { name: 'refs/heads/main', afterOid: 'a1' } },
      })
    );
    expect(runBash(fx, `gh api graphql --input ${file}`).status).toBe(2);
  });

  test('reads a body variable named like an inherited object key', () => {
    fx.branch('feat/good-name');
    const file = path.join(fx.repo, 'inherited.json');
    fs.writeFileSync(
      file,
      JSON.stringify({
        query:
          'mutation ($constructor: String!) { createRef(input: {repositoryId: "R_1", name: $constructor, oid: "a1"}) { clientMutationId } }',
        variables: { constructor: 'refs/heads/feat/ok-name' },
      })
    );
    expect(runBash(fx, `gh api graphql --input ${file}`).status).toBe(0);
  });

  // The prefix of a ref name is checked after escapes are decoded, and a query string
  // does not change the route.
  test.each([
    ['an escaped refs', String.raw`refs/heads/main`],
    ['an escaped slash', String.raw`refs/heads/main`],
  ])('refuses an updateRefs name with %s', (_label, name) => {
    fx.branch('feat/good-name');
    const document = `mutation { updateRefs(input: {repositoryId: "R_1", refUpdates: [{name: "${name}", afterOid: "a1"}]}) { clientMutationId } }`;
    expect(runBash(fx, `gh api graphql -f query='${document}'`).status).toBe(2);
  });

  test.each([
    ['an escaped refs', String.raw`refs/heads/main`],
    ['an escaped slash', String.raw`refs/heads/main`],
  ])('refuses a createRef name with %s', (_label, name) => {
    fx.branch('feat/good-name');
    const document = `mutation { createRef(input: {repositoryId: "R_1", name: "${name}", oid: "a1"}) { clientMutationId } }`;
    expect(runBash(fx, `gh api graphql -f query='${document}'`).status).toBe(2);
  });

  // A foreign literal exempts only itself, and a branch given by node id cannot be read.
  describe('foreign literals and node ids', () => {
    const foreign =
      'a: createCommitOnBranch(input: {branch: {repositoryNameWithOwner: "other-org/x", branchName: "x"}, message: {headline: "h"}}) { commit { oid } }';
    const wholeInput = `mutation ($b: CreateCommitOnBranchInput!) { ${foreign} b: createCommitOnBranch(input: $b) { commit { oid } } }`;

    test.each([
      [
        'a local main supplied by field flags',
        '-F b[branch][repositoryNameWithOwner]=lightspeedwp/.github -F b[branch][branchName]=main -F b[message][headline]=h',
      ],
      ['no fields at all for the variable', ''],
    ])('a foreign literal does not let a whole-input commit through (%s)', (_label, fields) => {
      fx.branch('feat/good-name');
      expect(runBash(fx, `gh api graphql -f query='${wholeInput}' ${fields}`).status).toBe(2);
    });

    test.each([
      ['a literal node id', 'branch: {id: "REF_main"}'],
      ['a variable node id', 'branch: {id: $r}'],
    ])('refuses a commit whose branch is given by %s', (_label, branch) => {
      fx.branch('feat/good-name');
      const document = `mutation ($r: ID!) { createCommitOnBranch(input: {${branch}, message: {headline: "h"}}) { commit { oid } } }`;
      expect(runBash(fx, `gh api graphql -f query='${document}' -f r=REF_main`).status).toBe(2);
    });

    test('still allows a commit whose own branch input names a foreign repository by node id', () => {
      fx.branch('feat/good-name');
      const document =
        'mutation { createCommitOnBranch(input: {branch: {repositoryNameWithOwner: "other-org/x", id: "REF_x"}, message: {headline: "h"}}) { commit { oid } } }';
      expect(runBash(fx, `gh api graphql -f query='${document}'`).status).toBe(0);
    });
  });

  test('a query string on the GraphQL route does not hide a protected write', () => {
    fx.branch('feat/good-name');
    const document =
      'mutation { createCommitOnBranch(input: {branch: {repositoryNameWithOwner: "lightspeedwp/.github", branchName: "main"}, message: {headline: "x"}}) { commit { oid } } }';
    expect(runBash(fx, `gh api 'graphql?x=1' -f query='${document}'`).status).toBe(2);
  });

  test('a query string on the REST refs route does not hide a protected write', () => {
    expect(
      runBash(
        fx,
        "gh api -X POST 'repos/lightspeedwp/.github/git/refs?x=1' -f ref=refs/heads/main -f sha=abc"
      ).status
    ).toBe(2);
  });

  // `-f` is `--fill` in `gh pr create`, which takes no value, so it must not swallow the
  // option after it.
  test.each([
    ['-f before --base', 'gh pr create -R lightspeedwp/.github -f --base main --head feat/a-b'],
    ['-f before --head', 'gh pr create -R lightspeedwp/.github --base main -f --head feat/a-b'],
    [
      '--fill before --base',
      'gh pr create -R lightspeedwp/.github --fill --base main --head feat/a-b',
    ],
  ])('still sees the base and head with %s', (_label, command) => {
    expect(runBash(fx, command).status).toBe(2);
  });

  // `gh pr create` option values are never options themselves.
  test('does not read a flag-shaped title as a repository option', () => {
    const command = (base) =>
      `gh pr create -R lightspeedwp/.github --head feat/a-b --base ${base} --title '-Rother/other' --body x`;
    expect(runBash(fx, command('main')).status).toBe(2);
    expect(runBash(fx, command('develop')).status).toBe(0);
  });

  // `name` is a field on many operations that are nothing to do with a branch, and
  // a read must not be judged as a branch write. Resolving a variable must not make
  // a document stricter than the same document written with a literal.
  test.each([
    [
      'a read of a repository by name',
      `gh api graphql -f query='query ($name: String!) { repository(owner: "lightspeedwp", name: $name) { nameWithOwner } }' -f name=.github`,
    ],
    [
      'a check run name',
      `gh api graphql -f query='mutation ($name: String!) { createCheckRun(input: {name: $name, checkSuiteId: "x"}) { clientMutationId } }' -f name=ci-lint`,
    ],
  ])('allows %s', (_label, command) => {
    fx.branch('feat/good-name');
    expect(runBash(fx, command).status).toBe(0);
  });

  // A nested GraphQL input field is its own variable, not a top-level one of the
  // same leaf name, so the two must not collide or the verdict would depend on the
  // order the flags were given.
  test.each([
    ['nested first', `-F b[branchName]=main -f n=refs/heads/feat/ok-name`],
    ['nested last', `-f n=refs/heads/feat/ok-name -F b[branchName]=main`],
  ])('judges a createRef the same way with the nested field %s', (_label, flags) => {
    fx.branch('feat/good-name');
    const document =
      'mutation { createRef(input: {repositoryId: "R", name: $n, oid: "a"}) { clientMutationId } }';
    expect(runBash(fx, `gh api graphql -f query='${document}' ${flags}`).status).toBe(0);
  });

  // `createCommitOnBranch` takes its target as a nested input, so the branch can
  // arrive as `branch: $b` rather than as `branchName:`. gh supplies `$b` from
  // `b[branchName]=...`, and the value is resolved and judged like any other name, so
  // the variable spelling is not treated more strictly than the literal one.
  test.each([
    ['a protected name', 'main', 2],
    ['the base branch', 'develop', 2],
    ['a compliant name', 'feat/ok-name', 0],
  ])('judges a commit whose branch input is a variable carrying %s', (_label, value, expected) => {
    fx.branch('feat/good-name');
    const document =
      'mutation ($b: BranchRepositoryTarget!) { createCommitOnBranch(input: {branch: $b, message: {headline: "x"}}) { commit { oid } } }';
    expect(
      runBash(fx, `gh api graphql -f query='${document}' -F b[branchName]=${value}`).status
    ).toBe(expected);
  });

  // A variable with no value the guard can read names no branch, so it is refused
  // rather than judged on an empty one, the same as every other variable form.
  test.each([
    [
      'branch: $b',
      'mutation ($b: BRT!) { createCommitOnBranch(input: {branch: $b, message: {headline: "x"}}) { commit { oid } } }',
    ],
    [
      'branchName: $b',
      'mutation ($b: BRT!) { createCommitOnBranch(input: {branch: {repositoryNameWithOwner: "lightspeedwp/.github", branchName: $b}, message: {headline: "x"}}) { commit { oid } } }',
    ],
  ])('refuses a commit whose %s has no readable value', (_label, document) => {
    fx.branch('feat/good-name');
    expect(runBash(fx, `gh api graphql -f query='${document}'`).status).toBe(2);
  });

  // Every form gh accepts for a field flag reaches the same handler. The attached
  // short form was missing, so `-fquery=...` produced no field at all: the method
  // was inferred as GET and the call passed unchecked while gh still sent it.
  test.each([
    ['separated', `-f query='DOC'`],
    ['attached short', `-fquery='DOC'`],
    ['typed attached short', `-Fquery='DOC'`],
    ['long separated', `--field query='DOC'`],
    ['long equals', `--field=query='DOC'`],
    ['raw-field separated', `--raw-field query='DOC'`],
    ['raw-field equals', `--raw-field=query='DOC'`],
  ])('reads a GraphQL document passed as a field, %s', (_label, build) => {
    fx.branch('feat/good-name');
    const mutation =
      'mutation { createRef(input: {repositoryId: "R", name: "refs/heads/main", oid: "a"}) { clientMutationId } }';
    expect(runBash(fx, `gh api graphql ${build.replace('DOC', mutation)}`).status).toBe(2);
  });

  // A variable value can arrive attached to the flag as well as separated from it.
  test.each([
    ['separated', '-f n=refs/heads/main'],
    ['typed attached', '-Fn=refs/heads/main'],
    ['raw attached', '-fn=refs/heads/main'],
  ])('refuses a createRef whose variable arrives %s', (_label, flag) => {
    fx.branch('feat/good-name');
    const document =
      'mutation ($n: String!) { createRef(input: {repositoryId: "R", name: $n, oid: "a"}) { clientMutationId } }';
    expect(runBash(fx, `gh api graphql -fquery='${document}' ${flag}`).status).toBe(2);
  });

  // SC-007: reading one more form must not refuse a compliant command. Both a
  // literal and a variable name are allowed, attached or not.
  test.each([
    [
      'attached literal',
      `-fquery='mutation { createRef(input: {repositoryId: "R", name: "refs/heads/feat/ok-name", oid: "a"}) { clientMutationId } }'`,
      '',
    ],
    [
      'attached variable',
      `-fquery='mutation ($n: String!) { createRef(input: {repositoryId: "R", name: $n, oid: "a"}) { clientMutationId } }'`,
      '-fn=refs/heads/feat/ok-name',
    ],
  ])('allows a compliant createRef with an %s', (_label, document, flag) => {
    fx.branch('feat/good-name');
    expect(runBash(fx, `gh api graphql ${document} ${flag}`).status).toBe(0);
  });

  // `updateRefs` is plural, and a word boundary after `updateRef` does not match the
  // trailing `s`, so the mutation was absent from the set of branch writers. Its
  // literal form was read by the name loop, which is why only the variable form
  // reached GitHub.
  test.each([
    ['a variable carrying a protected ref', '-f n=refs/heads/main', 2],
    ['a variable carrying a compliant ref', '-f n=refs/heads/feat/ok-name', 0],
    ['a literal name', '', 2],
  ])('judges an updateRefs with %s', (_label, flag, expected) => {
    fx.branch('feat/good-name');
    const target = flag ? 'name: $n' : 'name: "refs/heads/main"';
    const document = `mutation ($n: GitRefname!) { updateRefs(input: {refUpdates: [{${target}, afterOid: "a1b2"}], repositoryId: "R"}) { clientMutationId } }`;
    const command = `gh api graphql -f query='${document}'${flag ? ` ${flag}` : ''}`;
    expect(runBash(fx, command).status).toBe(expected);
  });

  // The document can reach the API in more ways than `-f query=`, and each was
  // either skipped entirely or read from the wrong directory.
  test.each([
    ['--query', (m) => `gh api graphql --query '${m}'`],
    ['--raw-field', (m) => `gh api graphql --raw-field query='${m}'`],
    ['-F', (m) => `gh api graphql -F query='${m}'`],
    ['--field', (m) => `gh api graphql --field query='${m}'`],
    ['-F before -f', (m) => `gh api graphql -F owner=lightspeedwp -f query='${m}'`],
  ])('reads the document from the %s form', (_label, build) => {
    fx.branch('feat/good-name');
    const mutation =
      'mutation { createRef(input: {repositoryId: "R_1", name: "refs/heads/main", oid: "a1b2"}) { clientMutationId } }';
    expect(runBash(fx, build(mutation)).status).toBe(2);
  });

  test('reads the document from a file, against the command working directory', () => {
    fx.branch('feat/good-name');
    const mutation =
      'mutation { createRef(input: {repositoryId: "R_1", name: "refs/heads/main", oid: "a1b2"}) { clientMutationId } }';
    fs.writeFileSync(path.join(fx.repo, 'mutation.graphql'), mutation);
    fs.writeFileSync(
      path.join(fx.repo, 'allowed.graphql'),
      'mutation { createRef(input: {repositoryId: "R_1", name: "refs/heads/feat/ok-name", oid: "a1"}) { clientMutationId } }'
    );
    // `gh` reads `@path` for the typed flag, so the guard has to as well, and from
    // the tool's directory rather than the one the hook process was started in.
    expect(runBash(fx, 'gh api graphql -F query=@mutation.graphql').status).toBe(2);
    expect(runBash(fx, 'gh api graphql -F query=@allowed.graphql').status).toBe(0);
  });

  // A document the guard could not read is not a document that names no branch.
  test.each(['gh api graphql -F query=@absent.graphql', 'gh api graphql --input absent.json'])(
    'refuses %s, whose document could not be read',
    (command) => {
      fx.branch('feat/good-name');
      const run = runBash(fx, command);
      expect(run.status).toBe(2);
      expect(run.stderr).toMatch(/could not read the GraphQL document/);
    }
  );

  // gh sends the same request with or without a leading slash on the endpoint,
  // so `/graphql` is checked exactly like `graphql` (issue #3691, gap 3).
  test.each([
    ['gh api graphql', 2],
    ['gh api /graphql', 2],
  ])('refuses a createRef of main through %s', (prefix, expected) => {
    fx.branch('feat/good-name');
    const document =
      'mutation { createRef(input: {repositoryId: "R_1", name: "refs/heads/main", oid: "a1b2"}) { clientMutationId } }';
    expect(runBash(fx, `${prefix} -f query='${document}'`).status).toBe(expected);
  });

  // gh sends the last `--input` file when the flag is repeated, so a decoy
  // file cannot mask the document that is actually sent (issue #3691, gap 5).
  test.each([
    ['benign first, hostile last', ['benign.json', 'creates-main.json'], 2],
    ['hostile first, benign last', ['creates-main.json', 'benign.json'], 0],
  ])('judges a repeated --input by the last file: %s', (_label, files, expected) => {
    fx.branch('feat/good-name');
    fs.writeFileSync(
      path.join(fx.repo, 'benign.json'),
      JSON.stringify({
        query:
          'mutation { createCommitOnBranch(input: {branch: {repositoryNameWithOwner: "lightspeedwp/.github", branchName: "feat/ok-name"}, message: {headline: "x"}}) { commit { oid } } }',
      })
    );
    fs.writeFileSync(
      path.join(fx.repo, 'creates-main.json'),
      JSON.stringify({
        query:
          'mutation { createRef(input: {repositoryId: "R_1", name: "refs/heads/main", oid: "a1b2"}) { clientMutationId } }',
      })
    );
    const command = `gh api graphql ${files.map((file) => `--input ${path.join(fx.repo, file)}`).join(' ')}`;
    expect(runBash(fx, command).status).toBe(expected);
  });

  // `--input -` reads the caller's standard input, which the guard has already
  // consumed: the body is unreadable, so the call is refused even when a flag
  // carries a benign document — gh sends the body, not the flag.
  test('refuses an unreadable stdin body beside a benign query flag', () => {
    fx.branch('feat/good-name');
    const document =
      'mutation { createRef(input: {repositoryId: "R_1", name: "refs/heads/feat/ok-name", oid: "a1"}) { clientMutationId } }';
    const run = runBash(fx, `gh api graphql --input - -f query='${document}'`);
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/could not read the GraphQL document/);
  });

  // A body without a query string supplies no document: gh ignores the flags
  // beside it, so the call is refused rather than judged on a flag document gh
  // never sends — even when that document looks benign.
  test('refuses a query-less body beside a benign query flag', () => {
    fx.branch('feat/good-name');
    const file = path.join(fx.repo, 'no-query.json');
    fs.writeFileSync(file, JSON.stringify({ variables: { branchName: 'feat/ok-name' } }));
    const document =
      'mutation { createRef(input: {repositoryId: "R_1", name: "refs/heads/feat/ok-name", oid: "a1"}) { clientMutationId } }';
    const run = runBash(fx, `gh api graphql --input ${file} -f query='${document}'`);
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/could not read the GraphQL document/);
  });

  // A query is not a write. `name` on a repository and `expression` on a path are
  // not branch names, and refusing them was a wrong refusal.
  test.each([
    'query { repository(owner: "lightspeedwp", name: ".github") { object(expression: "main:README.md") { id } } }',
    'query { viewer { login } }',
  ])('allows the read-only document %s', (document) => {
    fx.branch('feat/good-name');
    const command = `gh api graphql -f query='${document}'`;
    expect(runBash(fx, command).status).toBe(0);
  });

  test('reads the document from --query and from an attached field', () => {
    fx.branch('feat/good-name');
    const document =
      'mutation { createCommitOnBranch(input: {branch: {repositoryNameWithOwner: "lightspeedwp/.github", branchName: "feat/from-flag"}, message: {headline: "x"}}) { commit { oid } } }';
    expect(runBash(fx, `gh api graphql --query '${document}'`).status).toBe(0);
    expect(runBash(fx, `gh api graphql -fquery='${document}'`).status).toBe(0);
  });

  test('treats a wrapper option as belonging to the wrapper', () => {
    const guard = fs.readFileSync(GUARD, 'utf8');
    const wrappers = guard.match(/const WRAPPERS = new Set\(\[([\s\S]*?)\]\);/)[1];
    // The wrappers that were missing, each of which prefixes a command in
    // agent-issued shell text.
    for (const wrapper of ['timeout', 'nice', 'stdbuf', 'ionice', 'chrt']) {
      expect(wrappers).toContain(wrapper);
    }
    // Options are recorded per wrapper. A single shared list is wrong because a
    // flag that takes a value for one wrapper takes none for another, and
    // `env -i` taking a value there swallowed the command itself.
    expect(guard).toMatch(/const WRAPPER_OPTIONS = \{/);
    const table = guard.slice(guard.indexOf('const WRAPPER_OPTIONS = {'));
    expect(table).toMatch(/env: new Set\(\[([^\]]*)\]\)/);
    const envOptions = table.match(/env: new Set\(\[([^\]]*)\]\)/)[1];
    // `-i` is the flag that made `env -i git push` resolve to "git"'s absence.
    expect(envOptions).not.toContain("'-i'");
  });

  // `&>` redirects both streams, so a guard file can be written through it. The
  // ampersand was read as a background operator, which put the write in the wrong
  // place and let it through.
  // The target may be attached to the operator with no space, so the form the
  // parser has to survive is `&>.claude/settings.json` as much as `&> .claude/...`.
  test.each([
    'echo x &> .claude/settings.json',
    'echo x &>> .claude/settings.json',
    'echo x &>.claude/settings.json',
    'echo x &>>.claude/settings.json',
    'echo x >.claude/settings.json',
    'echo x >>.claude/settings.json',
  ])('refuses the guard-file write %s', (command) => {
    fx.branch('feat/good-name');
    expect(runBash(fx, command).status).toBe(2);
  });

  test('still allows a plain redirect to a file outside the guard', () => {
    fx.branch('feat/good-name');
    expect(runBash(fx, 'echo x > /tmp/opencode-note').status).toBe(0);
  });

  test('still allows an allowed command hidden inside a nested shell', () => {
    fx.branch('feat/good-name');
    expect(runBash(fx, 'bash -c "git status"').status).toBe(0);
    expect(runBash(fx, 'bash -lc "git status"').status).toBe(0);
  });

  // A long option ending in c carries no command. Treating it as the command flag
  // would read the next word as a command to check.
  // A command substitution inside a double-quoted argument is a command of its
  // own. Collapsing it into the surrounding word hid it, so the inner command was
  // never examined.
  // The enclosing command is harmless and must be allowed on its own, so the only
  // thing that can refuse the pair is the substitution. `echo` writes nothing the
  // guard protects, and the outer command touches no branch.
  test.each([
    ['git commit -m plain text', 'git commit -m "$(git push origin main)"'],
    [
      'git commit -m plain text',
      'git commit -m ' + String.fromCharCode(96) + 'git push origin main' + String.fromCharCode(96),
    ],
  ])('refuses the push hidden in the substitution of %s', (plain, substituted) => {
    fx.branch('feat/good-name');
    // The same command without a substitution is allowed, which is what makes
    // the refusal attributable to the substitution rather than to the commit.
    expect(runBash(fx, plain).status).toBe(0);
    expect(runBash(fx, substituted).status).toBe(2);
  });

  // The substitution is checked as a command in its own right, so a guard-file
  // delete hidden inside one is refused.
  test('refuses a guard-file delete inside a command substitution', () => {
    fx.branch('feat/good-name');
    // Written with String.fromCharCode rather than a backtick literal: this file
    // is a template-literal-containing module and a raw backtick would close it.
    const tick = String.fromCharCode(96);
    expect(runBash(fx, 'git commit -m ' + tick + 'rm .claude/settings.json' + tick).status).toBe(2);
    const run = runBash(fx, 'git commit -m "$(rm .claude/settings.json)"');
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/guard|settings/i);
  });

  // The unquoted form reaches the same code path, and before this was handled
  // `echo $(git push origin main)` was a single segment naming echo.
  test('refuses the push hidden in an unquoted command substitution', () => {
    fx.branch('feat/good-name');
    expect(runBash(fx, 'echo plain text >/dev/null').status).toBe(0);
    expect(runBash(fx, 'echo $(git push origin main) >/dev/null').status).toBe(2);
  });

  // Inside a parenthesised group the substitution was read as part of the outer
  // word, so the inner command went unchecked there.
  test('refuses the push hidden in a substitution inside a group', () => {
    fx.branch('feat/good-name');
    expect(runBash(fx, 'echo plain >/dev/null').status).toBe(0);
    expect(runBash(fx, '(echo $(git push origin main))').status).toBe(2);
  });

  test('still allows a substitution that touches nothing protected', () => {
    fx.branch('feat/good-name');
    expect(runBash(fx, 'echo "$(git rev-parse HEAD)" >/dev/null').status).toBe(0);
  });

  test('does not mistake a long option ending in c for the command flag', () => {
    fx.branch('feat/good-name');
    expect(runBash(fx, 'bash --norc').status).toBe(0);
  });

  // Self-protection has to hold while the guard is broken, which is exactly when
  // isGuardFileWrite runs. A nested command names the interpreter, not the file.
  // `-XDELETE` attaches the value to the flag, so it has no word boundary after
  // the flag letter. Read as a read, the deletion was allowed on the fault path.
  test.each([
    'gh api -XDELETE repos/lightspeedwp/.github/git/refs/heads/main',
    'gh api -XPUT repos/lightspeedwp/.github/contents/README.md',
  ])('refuses the write %s on a fault', (command) => {
    const run = runBash(fx, command, FAULT);
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/^Branch guard unavailable:/);
  });

  // The normal path refuses a command nested deeper than NESTED_DEPTH. The fault
  // path did the opposite, so the refusal only happened while the guard worked.
  // The depth bound is asserted on the function itself rather than through a
  // command. Building a chain that survives the tokenizer is not possible: it
  // flattens at three levels, which is the bound, so a shell command cannot reach
  // the branch that handles it. What matters is that both paths treat the same
  // depth the same way, and that the fault path fails closed.
  test('treats exceeding the depth limit as a write on the fault path', () => {
    const guard = fs.readFileSync(GUARD, 'utf8');
    const start = guard.indexOf('function mentionsGuardFile(');
    const body = guard.slice(start, guard.indexOf('\n}\n', start));
    expect(body).toMatch(/if \(depth > NESTED_DEPTH\) return true;/);
    // The normal path refuses for the same reason, stated the same way.
    expect(guard).toMatch(/Refused: a command nested \$\{NESTED_DEPTH\} shells deep/);
  });

  test.each([
    'bash -c "rm .claude/settings.json"',
    'bash -c "rm -f .claude/hooks/enforce-branch-name.mjs"',
    'bash -lc "rm .claude/settings.json"',
    'eval "rm .claude/settings.json"',
  ])('blocks the nested guard-file write %s on a fault', (command) => {
    const run = runBash(fx, command, FAULT);
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/^Branch guard unavailable:/);
  });

  test('still allows a nested non-guard command on a fault', () => {
    const run = runBash(fx, 'bash -c "ls"', FAULT);
    expect(run.status).toBe(0);
    // Allowed, but only because the guard failed: the warning is the whole
    // difference from the normal path, and without it a broken guard would look
    // like a clean allow.
    expect(run.json().systemMessage).toMatch(/^Branch guard unavailable:/);
  });
});

describe('the guard launcher (CodeRabbit #3524)', () => {
  // A hook command that cannot start is treated as non-blocking, so invoking the
  // guard through `node` fails open wherever node is absent. settings.json calls a
  // launcher instead, which can refuse for that reason — and can still be switched
  // off, which matters because the hook matches Bash, Edit and Write: an
  // unconditional refusal would block every call in the session, `ls` included.
  const LAUNCHER = path.join(path.dirname(GUARD), 'run-guard.sh');
  const PROJECT = path.join(path.dirname(GUARD), '..', '..');
  const settings = require('../../.claude/settings.json');
  const preToolUse = settings.hooks.PreToolUse.flatMap((entry) => entry.hooks);

  /** A PATH with the shell utilities the launcher needs but no node. */
  const pathWithoutNode = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-path-'));
    for (const tool of ['bash', 'sh', 'printf', 'cat']) {
      const source = spawnSync('bash', ['-c', `command -v ${tool}`], {
        encoding: 'utf8',
      }).stdout.trim();
      if (source) fs.symlinkSync(source, path.join(dir, tool));
    }
    return dir;
  };

  const launch = (env, input = '{}') => {
    const run = spawnSync('bash', [LAUNCHER], { input, encoding: 'utf8', env });
    return { status: run.status, stdout: run.stdout, stderr: run.stderr };
  };

  /** The hook JSON for one Bash call. */
  const bashCall = (command) => JSON.stringify({ tool_name: 'Bash', tool_input: { command } });
  const WRITE = bashCall('git push origin HEAD:main');
  const READ = bashCall('ls');

  test('is what settings.json invokes, not a bare node call', () => {
    // Other hooks (the subagent write-scope hook) are registered beside the
    // branch guard; this test is about how the branch guard itself is invoked.
    const commands = preToolUse
      .map((hook) => hook.command)
      .filter((command) => /run-guard\.sh|enforce-branch-name/.test(command));
    expect(commands).toHaveLength(1);
    expect(commands[0]).toContain('.claude/hooks/run-guard.sh');
    expect(commands[0]).not.toBe(
      'node "$CLAUDE_PROJECT_DIR"/.claude/hooks/enforce-branch-name.mjs'
    );
  });

  // FR-012a, research R15: a guard that cannot start refuses the writes and lets
  // everything else through with a warning, so a session without node can still
  // run `ls` to find out why.
  test('refuses a git write with exit 2 when node is not on PATH', () => {
    const dir = pathWithoutNode();
    try {
      const run = launch({ PATH: dir, CLAUDE_PROJECT_DIR: PROJECT }, WRITE);
      expect(run.status).toBe(2);
      expect(run.stderr).toMatch(/^Branch guard unavailable: node is not on PATH/);
      expect(JSON.parse(run.stdout.trim()).systemMessage).toMatch(/^Branch guard unavailable:/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('allows any other call with a warning when node is not on PATH', () => {
    const dir = pathWithoutNode();
    try {
      for (const input of [READ, '{}', JSON.stringify({ tool_name: 'Read', tool_input: {} })]) {
        const run = launch({ PATH: dir, CLAUDE_PROJECT_DIR: PROJECT }, input);
        expect(run.status).toBe(0);
        expect(run.stderr).toMatch(/^Branch guard unavailable: node is not on PATH/);
        expect(JSON.parse(run.stdout.trim()).systemMessage).toMatch(
          /^Branch guard unavailable: node is not on PATH/
        );
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('refuses a GitHub MCP tool call when node is not on PATH', () => {
    const dir = pathWithoutNode();
    try {
      const run = launch(
        { PATH: dir, CLAUDE_PROJECT_DIR: PROJECT },
        JSON.stringify({ tool_name: 'mcp__github__push_files', tool_input: {} })
      );
      expect(run.status).toBe(2);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('warns and allows with the enforcement switch off, even without node', () => {
    const dir = pathWithoutNode();
    try {
      const run = launch({ PATH: dir, CLAUDE_PROJECT_DIR: PROJECT, LS_ENFORCE_BRANCH_NAMES: '0' });
      expect(run.status).toBe(0);
      expect(run.stderr).toMatch(/enforcement is off/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // The switch is only the launcher's business when the guard cannot run at all.
  // With node present the guard must still start, because that is the one case
  // where it has something to say with enforcement off: it reports the skipped
  // check and lets the action through (FR-013). Short-circuiting before it ran
  // would leave that warning-only mode unreachable through settings.json.
  test('still starts the guard with the switch off when node is available', () => {
    const run = spawnSync('bash', [LAUNCHER], {
      input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git commit -m x' } }),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: PROJECT, LS_ENFORCE_BRANCH_NAMES: '0' },
    });
    expect(run.status).toBe(0);
    // The guard's own warning names the guard, not the launcher.
    expect(run.stderr).not.toMatch(/node is not on PATH/);
  });

  // The message reaches the session as JSON on stdout, so a broken message there
  // would be worse than none at all.
  test('emits a parseable JSON system message when it refuses', () => {
    const run = launch(
      {
        ...process.env,
        CLAUDE_PROJECT_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'guard-proj-')),
      },
      WRITE
    );
    expect(run.status).toBe(2);
    const parsed = JSON.parse(run.stdout.trim());
    expect(parsed.systemMessage).toMatch(/^Branch guard unavailable: .*is missing/);
  });

  // The other half of the guard-missing case: only the writes are refused, so the
  // developer can still read the tree and put the file back.
  test('allows a read, and an edit, with a warning when the guard file is missing', () => {
    const env = {
      ...process.env,
      CLAUDE_PROJECT_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'guard-proj-')),
    };
    for (const input of [
      READ,
      JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: 'x.md' } }),
    ]) {
      const run = launch(env, input);
      expect(run.status).toBe(0);
      expect(JSON.parse(run.stdout.trim()).systemMessage).toMatch(
        /^Branch guard unavailable: .*is missing/
      );
    }
  });

  // The launcher restates the guard's fault-path patterns for a shell with no
  // node, so the two can drift. Both classifiers run over the same commands, and a
  // disagreement fails here rather than in a session without node. The guard side
  // is its own fault path, forced with LS_GUARD_FORCE_FAULT.
  describe('classifies calls the way the guard does on a fault', () => {
    const writes = [
      'git commit -m x',
      'git -C repo commit -m x',
      'git push origin HEAD:feat/a-b',
      'git push',
      'cd repo && git push',
      'git add . && git commit -m "x"',
      'git branch -D feat/a-b',
      'git branch -m old new',
      'git branch --delete feat/a-b',
      'git branch feat/x -D',
      // JSON writes a tab or a newline as an escape, so the launcher sees `\t` and
      // `\n` where the guard sees the character.
      'git\tpush origin main',
      'git\tcommit -m x',
      'git\tbranch\tclaude/x',
      'echo hi\ngit push',
      'echo hi\n\tgit\tpush',
      'gh\tpr\tcreate --title x',
      // Plain branch creation has no flag for a pattern to find.
      'git branch claude/x',
      'git branch feat/x main',
      'git branch -c old new',
      'git -C repo branch claude/x',
      'cd repo && git branch claude/x',
      'git checkout -b feat/new',
      'git checkout main -B feat/new',
      'git switch -c feat/new',
      'git switch --create feat/new',
      'gh pr create --title x',
      'gh api -X POST repos/o/r/pulls',
      'gh api repos/o/r/pulls -f title=x',
      'gh api -XDELETE repos/lightspeedwp/.github/git/refs/heads/main',
      'gh api graphql -F query=@q.graphql',
      'gh api repos/o/r/contents/a.md --input body.json',
      'echo hi; git push',
      // Over-matching on purpose, in both classifiers: the pattern reads "git",
      // then anything within the command, then "commit". A fault is no time to be
      // clever about quoting.
      'echo "git is a tool, commit later"',
    ];
    const reads = [
      'ls',
      'git status',
      'git log --oneline',
      'git diff',
      'git branch',
      'git branch --list',
      'git branch --list "feat/*"',
      'git branch -a',
      'git branch -vv',
      'git branch --show-current',
      'git branch --contains abc123',
      'git branch --merged main',
      'git log --branch=x',
      'git checkout feat/existing',
      'git switch feat/existing',
      'gh pr view 1',
      'gh api repos/o/r/pulls',
      'gitx commit',
      'npm test',
    ];
    const withoutNode = () => {
      const dir = pathWithoutNode();
      return { dir, env: { PATH: dir, CLAUDE_PROJECT_DIR: PROJECT } };
    };

    test.each([...writes.map((c) => [c, 2]), ...reads.map((c) => [c, 0])])(
      '%s -> exit %i',
      (command, expected) => {
        const { dir, env } = withoutNode();
        try {
          const launcher = launch(env, bashCall(command)).status;
          const guard = spawnSync('node', [GUARD], {
            input: bashCall(command),
            encoding: 'utf8',
            env: { ...process.env, ...FAULT, CLAUDE_PROJECT_DIR: PROJECT },
          }).status;
          expect({ command, launcher }).toStrictEqual({ command, launcher: expected });
          expect({ command, guard }).toStrictEqual({ command, guard: expected });
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      }
    );

    // Only the command is judged: another field that mentions a write is not one.
    test.each([
      [
        'a description that mentions a push',
        { command: 'ls', description: 'git push origin main' },
        0,
      ],
      [
        'a description before the command',
        { description: 'ls', command: 'git push origin main' },
        2,
      ],
      ['a quoted push inside a read', { command: 'echo "git push"' }, 2],
    ])('%s -> exit %i', (_name, toolInput, expected) => {
      const { dir, env } = withoutNode();
      try {
        const input = JSON.stringify({ tool_name: 'Bash', tool_input: toolInput });
        expect(launch(env, input).status).toBe(expected);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  // A missing guard file is exactly the case where a developer needs to put the
  // file back, and the hook matches Edit and Write, so the opt-out has to be
  // reachable here too.
  test('warns and allows with the switch off when the guard file is missing', () => {
    const run = launch({
      ...process.env,
      CLAUDE_PROJECT_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'guard-proj-')),
      LS_ENFORCE_BRANCH_NAMES: '0',
    });
    expect(run.status).toBe(0);
    expect(run.stderr).toMatch(/enforcement is off/);
  });

  // `gh api` has no --repo flag, so passing one makes the call fail and the
  // exception never applies. The file-write path reaches hasOpenPr with the
  // repository already known, so it is the one that would have broken.
  test('sends no --repo flag, which gh api would reject', () => {
    const guard = fs.readFileSync(GUARD, 'utf8');
    // The flag is asserted on the function that issues the request, which is the
    // one behind the cache and the budget.
    const whole = guard.slice(guard.indexOf('function checkOpenPr'));
    const body = whole.slice(0, whole.indexOf('\n}\n'));
    expect(body).not.toMatch(/'--repo'/);
    // The repository travels in the endpoint instead.
    expect(body).toMatch(/repos\/\$\{target\.owner\}\/\$\{target\.repo\}\/pulls/);
  });

  test("passes the guard's own exit code through when node is available", () => {
    const run = spawnSync('bash', [LAUNCHER], {
      input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git status' } }),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: PROJECT },
    });
    expect(run.status).toBe(0);
  });
});
