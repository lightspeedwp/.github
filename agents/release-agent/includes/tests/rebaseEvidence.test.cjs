/**
 * Rebase-evidence test for rebasedBaseRevision(): a real temporary repository,
 * because the property under test is exactly how git rewrites commits.
 * Related: agents/release-agent/release.agent.js
 */
const { describe, it, beforeEach, afterEach } = require('node:test');
const { strict: assert } = require('node:assert');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const gitOps = require('../gitOps.cjs');
const release = require('../../release.agent.js');

// Command-scope overrides (GIT_CONFIG_COUNT/KEY_*/VALUE_*, GIT_CONFIG_PARAMETERS) apply to
// every git call, including the verifier's, which inherits process.env: clear them for the
// whole test and put the environment back afterwards (afterEach, so a failing fixture setup
// cannot leak it). Global and system config stay isolated.
function isolateGitConfig() {
  // Clear the WHOLE GIT_* namespace (GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE,
  // GIT_CONFIG*, GIT_TEMPLATE_DIR, GIT_CEILING_DIRECTORIES, GIT_SSH_COMMAND, ...):
  // it applies to every git call, including the verifier's, which inherits
  // process.env, and a list of individual names kept needing one more entry.
  // Global and system config are then pinned to nothing.
  // Allocated first: a failure here must not leave the environment half-changed.
  // One root for both, so a failed second allocation cannot leak the first.
  const emptyRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'git-empty-'));
  let emptyXdg;
  let emptyHome;
  try {
    emptyXdg = path.join(emptyRoot, 'xdg');
    emptyHome = path.join(emptyRoot, 'home');
    fs.mkdirSync(emptyXdg);
    fs.mkdirSync(emptyHome);
  } catch (error) {
    // Nothing is set yet: remove the root and report the setup failure.
    fs.rmSync(emptyRoot, { recursive: true, force: true });
    throw error;
  }
  const saved = {};
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('GIT_')) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
  }
  process.env.GIT_CONFIG_GLOBAL = '/dev/null';
  process.env.GIT_CONFIG_SYSTEM = '/dev/null';
  // Git 2.30 does not read GIT_CONFIG_SYSTEM: NOSYSTEM covers it.
  process.env.GIT_CONFIG_NOSYSTEM = '1';
  // System attributes are not Git config: a forced encoding on fixture files
  // would make `git add` fail before the rebase assertions run.
  const hadAttrs = 'GIT_ATTR_NOSYSTEM' in saved;
  process.env.GIT_ATTR_NOSYSTEM = '1';
  // The default ignore file lives under XDG_CONFIG_HOME/git/ignore: an empty
  // directory keeps a user's patterns from hiding fixture files.
  const savedXdg = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = emptyXdg;
  // Git before 2.32 ignores GIT_CONFIG_GLOBAL: an empty HOME keeps a user's
  // .gitconfig (signing, url rewrites) out of the fixture.
  const savedHome = process.env.HOME;
  process.env.HOME = emptyHome;
  return () => {
    delete process.env.GIT_CONFIG_GLOBAL;
    delete process.env.GIT_CONFIG_SYSTEM;
    // Restored by the saved snapshot below when it was set before.
    delete process.env.GIT_CONFIG_NOSYSTEM;
    // The saved snapshot does not restore keys that were unset before.
    if (!hadAttrs) delete process.env.GIT_ATTR_NOSYSTEM;
    if (savedXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = savedXdg;
    if (savedHome === undefined) delete process.env.HOME;
    else process.env.HOME = savedHome;
    Object.assign(process.env, saved);
    fs.rmSync(emptyRoot, { recursive: true, force: true });
  };
}

const checkouts = [];

function makeRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rebase-evidence-'));
  // Registered before any fixture command: a throw mid-setup still gets it removed.
  checkouts.push(dir);
  try {
    return buildRepo(dir);
  } catch (error) {
    // A runner that skips afterEach when the test throws would leak it.
    fs.rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

function buildRepo(dir) {
  const git = (args, extra = {}) =>
    execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, ...extra },
    }).trim();
  // --template=: the installation's hooks must not run in the fixture.
  git(['init', '-q', '-b', 'main', '--template=']);
  git(['config', 'user.email', 'pr@example.com']);
  git(['config', 'user.name', 'PR']);
  // Ten numbered lines, so a change near the top and one near the bottom share a hunk context.
  fs.writeFileSync(
    path.join(dir, 'a.txt'),
    Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join('\n') + '\n'
  );
  fs.writeFileSync(path.join(dir, 'one.txt'), 'one\n');
  git(['add', '-A']);
  git(['commit', '-qm', 'base']);
  git(['checkout', '-qb', 'pr']);
  fs.writeFileSync(
    path.join(dir, 'a.txt'),
    fs
      .readFileSync(path.join(dir, 'a.txt'), 'utf8')
      .replace('line 5\n', 'line 5 changed by the PR\n')
  );
  git(['add', '-A']);
  git(['commit', '-qm', 'one', '--date', '2026-01-01T00:00:00Z'], {
    GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
    GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
  });
  fs.writeFileSync(path.join(dir, 'two.txt'), 'two\n');
  // A binary edit has no +/- lines: it exercises the payload comparison too.
  fs.writeFileSync(path.join(dir, 'bin.dat'), Buffer.from([0, 1, 2, 255]));
  git(['add', '-A']);
  git(['commit', '-qm', 'two', '--date', '2026-01-02T00:00:00Z'], {
    GIT_AUTHOR_DATE: '2026-01-02T00:00:00Z',
    GIT_COMMITTER_DATE: '2026-01-02T00:00:00Z',
  });
  // The original commits as the GitHub API returns them: oldest first, oids of the PR branch.
  const commits = git(['log', '--reverse', '--format=%H%x00%s%x00%ae%x00%at', '-2', 'pr'])
    .split('\n')
    .map((line) => {
      const [oid, subject, email, at] = line.split('\u0000');
      return {
        oid,
        messageHeadline: subject,
        authors: [{ email }],
        authoredDate: new Date(Number(at) * 1000).toISOString(),
      };
    });
  // The base moves, in the SAME file within the PR hunk's context.
  git(['checkout', '-q', 'main']);
  fs.writeFileSync(
    path.join(dir, 'a.txt'),
    fs.readFileSync(path.join(dir, 'a.txt'), 'utf8').replace('line 7\n', 'line 7 changed on main\n')
  );
  git(['add', '-A']);
  git(['commit', '-qm', 'main moves']);
  const movedBase = git(['rev-parse', 'main']);
  // Replay the PR: same subjects, author and date, same edits, different oids and context.
  git(['checkout', '-q', 'pr']);
  git(['rebase', '-q', 'main']);
  const tip = git(['rev-parse', 'pr']);
  return { dir, git, commits, movedBase, tip };
}

// A PR that lowers VERSION and restores it: its final replayed commit carries a
// version the pre-PR base already had.
function makeVersionRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'introduced-version-'));
  checkouts.push(dir);
  try {
    return buildVersionRepo(dir);
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

function buildVersionRepo(dir) {
  const git = (args, extra = {}) =>
    execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, ...extra },
    }).trim();
  const commit = (message, version) => {
    fs.writeFileSync(path.join(dir, 'VERSION'), version);
    git(['add', '-A']);
    git(['commit', '-qm', message, '--date', '2026-01-01T00:00:00Z'], {
      GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
      GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
    });
  };
  git(['init', '-q', '-b', 'main', '--template=']);
  git(['config', 'user.email', 'pr@example.com']);
  git(['config', 'user.name', 'PR']);
  commit('base', '1.1.0\n');
  git(['checkout', '-qb', 'pr']);
  commit('one', '1.0.0\n');
  commit('two', '1.1.0\n');
  const commits = git(['log', '--reverse', '--format=%H%x00%s%x00%ae%x00%at', '-2', 'pr'])
    .split('\n')
    .map((line) => {
      const [oid, subject, email, at] = line.split('\u0000');
      return {
        oid,
        messageHeadline: subject,
        authors: [{ email }],
        authoredDate: new Date(Number(at) * 1000).toISOString(),
      };
    });
  // Main moves in another file, so the replay rewrites the PR commits.
  git(['checkout', '-q', 'main']);
  fs.writeFileSync(path.join(dir, 'main.txt'), 'main\n');
  git(['add', '-A']);
  git(['commit', '-qm', 'main moves']);
  const originalTip = git(['rev-parse', 'pr']);
  git(['checkout', '-q', 'pr']);
  git(['rebase', '-q', 'main']);
  return { dir, git, commits, originalTip, tip: git(['rev-parse', 'pr']) };
}

describe('introducedVersion', () => {
  let restoreEnv;
  afterEach(() => {
    for (const dir of checkouts.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });
  beforeEach(() => {
    // A thrown test on a runner that then skips afterEach must not make the
    // next test save an isolated environment as its baseline.
    if (restoreEnv) restoreEnv();
    restoreEnv = isolateGitConfig();
  });
  afterEach(() => restoreEnv());

  it('does not credit a rebase whose replayed base already carries the version', () => {
    const { dir, commits, originalTip, tip } = makeVersionRepo();
    try {
      // The rebase rewrote the commits: the replay really differs from the list.
      assert.notEqual(tip, originalTip);
      // The immediate parent is the replayed `one` commit (1.0.0); the pre-PR
      // base already had 1.1.0, so the PR introduced nothing.
      assert.equal(
        release.introducedVersion(gitOps, { number: 1 }, tip, '1.1.0', dir, () => commits),
        false
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps the immediate-parent shortcut for a single-commit merge', () => {
    const { dir, git } = makeVersionRepo();
    try {
      git(['checkout', '-q', 'main']);
      fs.writeFileSync(path.join(dir, 'VERSION'), '1.2.0\n');
      git(['add', '-A']);
      git(['commit', '-qm', 'squashed release']);
      const tip = git(['rev-parse', 'main']);
      // One commit: the parent is the pre-PR base, so its version is decisive.
      assert.equal(
        release.introducedVersion(gitOps, { number: 2 }, tip, '1.2.0', dir, () => [{ oid: tip }]),
        true
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses when the commit list is unavailable and the parent lacks the version', () => {
    const { dir, tip } = makeVersionRepo();
    try {
      // Same history as above, but the list cannot be read: inconclusive, not
      // "introduced" - the answer must not depend on the API read.
      assert.throws(
        () => release.introducedVersion(gitOps, { number: 3 }, tip, '1.1.0', dir, () => null),
        /commit list is unavailable/
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('rebasedBaseRevision', () => {
  let restoreEnv;
  afterEach(() => {
    for (const dir of checkouts.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });
  beforeEach(() => {
    // A thrown test on a runner that then skips afterEach must not make the
    // next test save an isolated environment as its baseline.
    if (restoreEnv) restoreEnv();
    restoreEnv = isolateGitConfig();
  });
  afterEach(() => restoreEnv());

  it('finds the base through a rebase whose context lines moved', () => {
    const { dir, commits, movedBase, tip } = makeRepo();
    try {
      assert.equal(release.rebasedBaseRevision(gitOps, commits, tip, dir), movedBase);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('skips originally empty commits dropped by the replay', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rebase-empty-'));
    checkouts.push(dir);
    const git = (args, extra = {}) =>
      execFileSync('git', args, {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, ...extra },
      }).trim();
    try {
      git(['init', '-q', '-b', 'main', '--template=']);
      git(['config', 'user.email', 'pr@example.com']);
      git(['config', 'user.name', 'PR']);
      fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n');
      git(['add', '-A']);
      git(['commit', '-qm', 'base']);
      git(['checkout', '-qb', 'pr']);
      fs.writeFileSync(path.join(dir, 'a.txt'), 'a2\n');
      git(['add', '-A']);
      git(['commit', '-qm', 'one']);
      git(['commit', '-q', '--allow-empty', '-m', 'empty']);
      fs.writeFileSync(path.join(dir, 'b.txt'), 'b\n');
      git(['add', '-A']);
      git(['commit', '-qm', 'two']);
      const commits = git(['log', '--reverse', '--format=%H%x00%s%x00%ae%x00%at', '-3', 'pr'])
        .split('\n')
        .map((line) => {
          const [oid, subject, email, at] = line.split('\u0000');
          return {
            oid,
            messageHeadline: subject,
            authors: [{ email }],
            authoredDate: new Date(Number(at) * 1000).toISOString(),
          };
        });
      // GitHub's replay drops the empty commit: replay only the real edits,
      // on a branch, so main stays the pre-PR base.
      git(['checkout', '-q', '-b', 'replayed', 'main']);
      git(['cherry-pick', commits[0].oid, commits[2].oid]);
      const tip = git(['rev-parse', 'HEAD']);
      assert.equal(
        release.rebasedBaseRevision(gitOps, commits, tip, dir),
        git(['rev-parse', 'main'])
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects a replay that redistributes the same edits between commits', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rebase-redistribute-'));
    checkouts.push(dir);
    const git = (args, extra = {}) =>
      execFileSync('git', args, {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, ...extra },
      }).trim();
    const date1 = {
      GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
      GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
    };
    const date2 = {
      GIT_AUTHOR_DATE: '2026-01-02T00:00:00Z',
      GIT_COMMITTER_DATE: '2026-01-02T00:00:00Z',
    };
    try {
      git(['init', '-q', '-b', 'main', '--template=']);
      git(['config', 'user.email', 'pr@example.com']);
      git(['config', 'user.name', 'PR']);
      for (const name of ['a.txt', 'b.txt', 'c.txt']) {
        fs.writeFileSync(path.join(dir, name), `base ${name}\n`);
      }
      git(['add', '-A']);
      git(['commit', '-qm', 'base']);
      git(['checkout', '-qb', 'pr']);
      fs.writeFileSync(path.join(dir, 'c.txt'), 'pr c\n');
      git(['add', '-A']);
      git(['commit', '-qm', 'one', '--date', '2026-01-01T00:00:00Z'], date1);
      fs.writeFileSync(path.join(dir, 'a.txt'), 'pr a\n');
      fs.writeFileSync(path.join(dir, 'b.txt'), 'pr b\n');
      git(['add', '-A']);
      git(['commit', '-qm', 'two', '--date', '2026-01-02T00:00:00Z'], date2);
      const commits = git(['log', '--reverse', '--format=%H%x00%s%x00%ae%x00%at', '-2', 'pr'])
        .split('\n')
        .map((line) => {
          const [oid, subject, email, at] = line.split('\u0000');
          return {
            oid,
            messageHeadline: subject,
            authors: [{ email }],
            authoredDate: new Date(Number(at) * 1000).toISOString(),
          };
        });
      // Same metadata at each replay position and the same union of edits,
      // redistributed so that the two flattened patch streams are equal (the
      // verifier reads newest first: a then b+c here, a+b then c there): only
      // the per-commit comparison can reject this replay.
      git(['checkout', '-q', 'main']);
      git(['checkout', '-qb', 'redistributed']);
      fs.writeFileSync(path.join(dir, 'b.txt'), 'pr b\n');
      fs.writeFileSync(path.join(dir, 'c.txt'), 'pr c\n');
      git(['add', '-A']);
      git(['commit', '-qm', 'one', '--date', '2026-01-01T00:00:00Z'], date1);
      fs.writeFileSync(path.join(dir, 'a.txt'), 'pr a\n');
      git(['add', '-A']);
      git(['commit', '-qm', 'two', '--date', '2026-01-02T00:00:00Z'], date2);
      const redistributed = git(['rev-parse', 'redistributed']);
      assert.equal(release.rebasedBaseRevision(gitOps, commits, redistributed, dir), null);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects the chain when the replayed edits differ', () => {
    const { dir, git, commits, tip } = makeRepo();
    try {
      fs.writeFileSync(path.join(dir, 'extra.txt'), 'extra\n');
      git(['add', '-A']);
      git(['commit', '-q', '--amend', '-m', 'two']);
      const amended = git(['rev-parse', 'pr']);
      assert.notEqual(amended, tip);
      assert.equal(release.rebasedBaseRevision(gitOps, commits, amended, dir), null);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects the chain when only a binary edit differs', () => {
    const { dir, git, commits, tip } = makeRepo();
    try {
      // Same text, same metadata, different binary payload: only the binary
      // comparison can see this.
      fs.writeFileSync(path.join(dir, 'bin.dat'), Buffer.from([0, 1, 2, 254]));
      git(['add', '-A']);
      git(['commit', '-q', '--amend', '-m', 'two']);
      const amended = git(['rev-parse', 'pr']);
      assert.notEqual(amended, tip);
      assert.equal(release.rebasedBaseRevision(gitOps, commits, amended, dir), null);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects the chain when only a file mode differs', () => {
    const { dir, git, commits, tip } = makeRepo();
    try {
      // Same text, same metadata, different mode: only the mode records can
      // see this, and a mode flip must not pass as the original edit. The index
      // is staged directly, so a filesystem without executable bits still does.
      // two.txt is in the original patch: the header cannot hide the mode.
      git(['update-index', '--chmod=+x', '--', 'two.txt']);
      assert.match(git(['ls-files', '-s', 'two.txt']), /^100755 /);
      git(['commit', '-q', '--amend', '--no-edit']);
      const amended = git(['rev-parse', 'pr']);
      assert.notEqual(amended, tip);
      assert.equal(release.rebasedBaseRevision(gitOps, commits, amended, dir), null);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reports unreadable evidence instead of treating it as "not a rebase"', () => {
    const { dir, commits, tip } = makeRepo();
    try {
      const missing = commits.map((commit, index) => ({
        ...commit,
        oid: `${'0'.repeat(39)}${index + 1}`,
      }));
      assert.throws(
        () => release.rebasedBaseRevision(gitOps, missing, tip, dir),
        /Cannot verify whether the PR was rebase-merged/
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
