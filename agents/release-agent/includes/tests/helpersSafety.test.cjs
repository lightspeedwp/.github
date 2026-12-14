/**
 * Safety tests for the GitHub and Git helpers: merge defaults, protected branches,
 * annotated tags, release-body limits and error propagation.
 * Author: LightSpeed Team
 * Date: 2026-12-09
 * Related: agents/release-agent/includes/githubOps.cjs, gitOps.cjs
 */
const { describe, it, before, after } = require('node:test');
const { strict: assert } = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
// Resolve once: a relative TMPDIR would make every fixture path relative to
// the test process, not to the git children that run in the fixtures.
const tmpRoot = path.resolve(os.tmpdir());
const cp = require('node:child_process');

const githubOps = require('../githubOps.cjs');
const gitOps = require('../gitOps.cjs');

let tmp;
let ghLog;
const originalPath = process.env.PATH;
const originalGitEnv = {};
const originalXdgConfigHome = process.env.XDG_CONFIG_HOME;
const originalHome = process.env.HOME;

before(() => {
  // Clear the whole GIT_* namespace: an inherited GIT_DIR or GIT_WORK_TREE
  // would redirect the fixture's git commands into the caller's repository.
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('GIT_')) {
      originalGitEnv[key] = process.env[key];
      delete process.env[key];
    }
  }
  process.env.GIT_CONFIG_GLOBAL = os.devNull;
  process.env.GIT_CONFIG_NOSYSTEM = '1';
  // System attributes are not Git config: a forced encoding would make the
  // fixture's `git add` fail before the helper under test runs.
  process.env.GIT_ATTR_NOSYSTEM = '1';
  tmp = fs.mkdtempSync(path.join(tmpRoot, 'helpers-'));
  // The global excludes file is $XDG_CONFIG_HOME/git/ignore (not the Git
  // config): point it into the fixture so a user's ignore patterns cannot
  // hide a staged file.
  process.env.XDG_CONFIG_HOME = path.join(tmp, 'xdg');
  fs.mkdirSync(process.env.XDG_CONFIG_HOME);
  // Git before 2.32 ignores GIT_CONFIG_GLOBAL: an empty HOME keeps a user's
  // .gitconfig (hooks, signing) out of the fixture.
  process.env.HOME = path.join(tmp, 'home');
  fs.mkdirSync(process.env.HOME);
  fs.mkdirSync(path.join(tmp, 'bin'));
  ghLog = path.join(tmp, 'gh.log');
  fs.writeFileSync(
    path.join(tmp, 'bin', 'gh'),
    `#!/bin/sh
echo "$*" >> "$GH_LOG"
case "$1 $2" in
  "pr view") echo "\${GH_HEAD:-release/x}" ;;
  "pr merge") [ -n "$GH_FAIL" ] && { echo "boom from gh" >&2; exit 1; }; echo merged ;;
  "release create") echo "https://github.com/x/y/releases/tag/v1" ;;
  "api "*"/commits") printf '%s\\n' "\${GH_COMMITS_JSON:-[]}" ;;
esac
`,
    { mode: 0o755 }
  );
  process.env.GH_LOG = ghLog;
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${originalPath}`;
  // The stub is first on PATH, but a noexec TMPDIR makes exec fall through to
  // a real gh: fail explicitly instead of testing something else.
  try {
    cp.execFileSync(path.join(tmp, 'bin', 'gh'), ['--version'], {
      stdio: 'ignore',
      env: { ...process.env, GH_LOG: ghLog },
    });
  } catch (error) {
    throw new Error(
      `The gh stub in ${tmp} cannot run (is TMPDIR mounted noexec?): ${error.message}`,
      { cause: error }
    );
  }
});

after(() => {
  process.env.PATH = originalPath;
  delete process.env.GH_LOG;
  delete process.env.GIT_CONFIG_GLOBAL;
  delete process.env.GIT_CONFIG_NOSYSTEM;
  delete process.env.GIT_ATTR_NOSYSTEM;
  if (originalXdgConfigHome === undefined) delete process.env.XDG_CONFIG_HOME;
  else process.env.XDG_CONFIG_HOME = originalXdgConfigHome;
  if (originalHome === undefined) delete process.env.HOME;
  else process.env.HOME = originalHome;
  Object.assign(process.env, originalGitEnv);
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('mergePullRequest', () => {
  it('defaults to a merge commit and keeps the branch', () => {
    fs.rmSync(ghLog, { force: true });
    assert.equal(githubOps.mergePullRequest(1), true);
    assert.equal(fs.readFileSync(ghLog, 'utf8').trim(), 'pr merge 1 --merge');
  });

  it('refuses to delete a protected branch', () => {
    process.env.GH_HEAD = 'develop';
    try {
      assert.throws(
        () => githubOps.mergePullRequest(1, { deleteAfter: true }),
        /Refusing to delete protected branch 'develop'/
      );
    } finally {
      delete process.env.GH_HEAD;
    }
  });

  it('rejects an invalid method', () => {
    assert.throws(
      () => githubOps.mergePullRequest(1, { method: 'fast-forward' }),
      /Invalid merge method/
    );
  });

  it('propagates the gh error', () => {
    process.env.GH_FAIL = '1';
    try {
      assert.throws(() => githubOps.mergePullRequest(1), /boom from gh/);
    } finally {
      delete process.env.GH_FAIL;
    }
  });
});

describe('getPullRequestCommits', () => {
  it('builds the headline with git subject rules', () => {
    // Git whitespace is space, tab and carriage return only: U+00A0, vertical
    // tab and form feed stay content, while trailing spaces and tabs are
    // stripped and the paragraph's lines are joined with one space.
    const savedCommits = process.env.GH_COMMITS_JSON;
    const savedRepo = process.env.GH_REPO;
    const savedHost = process.env.GH_HOST;
    delete process.env.GH_REPO;
    delete process.env.GH_HOST;
    // A fixture-owned checkout: the runner's origin (and SSH config) must not
    // reach the lookup that runs before the gh stub answers.
    const cwd = fs.mkdtempSync(path.join(tmp, 'subject-cwd-'));
    process.env.GH_COMMITS_JSON = JSON.stringify([
      {
        sha: 'a1',
        commit: {
          message: 'feat: keep\u00a0nbsp\v\f  \nsecond line\t\n\nbody text',
          author: { email: 'a@b', date: 'd' },
        },
      },
    ]);
    try {
      const [commit] = githubOps.getPullRequestCommits(5, { cwd });
      assert.equal(commit.messageHeadline, 'feat: keep\u00a0nbsp\v\f second line');
    } finally {
      // The caller's value, not just absence: the test sets and must not eat it.
      if (savedCommits === undefined) delete process.env.GH_COMMITS_JSON;
      else process.env.GH_COMMITS_JSON = savedCommits;
      if (savedRepo === undefined) delete process.env.GH_REPO;
      else process.env.GH_REPO = savedRepo;
      if (savedHost === undefined) delete process.env.GH_HOST;
      else process.env.GH_HOST = savedHost;
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  });
});

describe('createGitHubRelease', () => {
  it('rejects a body over the limit with its length', () => {
    assert.throws(
      () => githubOps.createGitHubRelease({ tag: 'v1', body: 'x'.repeat(125001) }),
      /125001 characters/
    );
  });
});

describe('push', () => {
  it('pushes the branch without following tags', () => {
    const dir = fs.mkdtempSync(path.join(tmp, 'push-'));
    const remote = path.join(dir, 'remote.git');
    const work = path.join(dir, 'work');
    try {
      cp.execFileSync('git', ['init', '-q', '--bare', '--template=', remote]);
      cp.execFileSync('git', ['init', '-q', '-b', 'main', '--template=', work]);
      cp.execFileSync('git', ['config', 'user.email', 'a@b'], { cwd: work });
      cp.execFileSync('git', ['config', 'user.name', 'a'], { cwd: work });
      fs.writeFileSync(path.join(work, 'f'), 'x');
      cp.execFileSync('git', ['add', '-A'], { cwd: work });
      cp.execFileSync('git', ['commit', '-qm', 'x'], { cwd: work });
      cp.execFileSync('git', ['remote', 'add', 'origin', remote], { cwd: work });
      // A tag left in the checkout by a failed Phase 2 must not travel with
      // the branch when the operator's git follows tags.
      cp.execFileSync('git', ['tag', '-a', 'v9.9.9', '-m', 'left'], { cwd: work });
      cp.execFileSync('git', ['config', 'push.followTags', 'true'], { cwd: work });

      gitOps.push('main', 'origin', work);

      const tags = cp
        .execFileSync('git', ['ls-remote', '--tags', remote], { encoding: 'utf8' })
        .trim();
      assert.equal(tags, '');
      const branch = cp.execFileSync('git', ['ls-remote', remote, 'refs/heads/main'], {
        encoding: 'utf8',
      });
      assert.match(branch, /refs\/heads\/main/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('createTag', () => {
  it('creates an annotated tag and reports a duplicate', () => {
    const dir = fs.mkdtempSync(path.join(tmp, 'tag-'));
    try {
      cp.execFileSync('git', ['init', '-q', '--template='], { cwd: dir });
      cp.execFileSync('git', ['config', 'user.email', 'a@b'], { cwd: dir });
      cp.execFileSync('git', ['config', 'user.name', 'a'], { cwd: dir });
      fs.writeFileSync(path.join(dir, 'f'), 'x');
      cp.execFileSync('git', ['add', '-A'], { cwd: dir });
      cp.execFileSync('git', ['commit', '-qm', 'x'], { cwd: dir });

      assert.equal(gitOps.createTag('v9.9.9', '', dir), true);
      assert.equal(
        cp.execFileSync('git', ['cat-file', '-t', 'v9.9.9'], { cwd: dir, encoding: 'utf8' }).trim(),
        'tag',
        'annotated tag object, not a lightweight ref'
      );
      assert.throws(() => gitOps.createTag('v9.9.9', 'again', dir), /already exists/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
