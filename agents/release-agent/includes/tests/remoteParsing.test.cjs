/**
 * remoteParts(): remote URL forms, especially scp-style without a user name.
 * A real temporary repository, because the function reads `git remote get-url`.
 */
const { describe, it, before, after } = require('node:test');
const { strict: assert } = require('node:assert');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
// Resolve once: a relative TMPDIR would make every fixture path relative to
// the test process, not to the git children that run in the fixtures.
const tmpRoot = path.resolve(os.tmpdir());

const gh = require('../githubOps.cjs');

// The stub is first on PATH, but a noexec TMPDIR makes exec fall through to a
// real gh: fail explicitly instead of testing something else.
const assertStubRuns = (bin, name = 'gh', args = ['--version']) => {
  try {
    execFileSync(path.join(bin, name), args, { stdio: 'ignore' });
  } catch (error) {
    throw new Error(
      `The ${name} stub in ${bin} cannot run (is TMPDIR mounted noexec?): ${error.message}`,
      { cause: error }
    );
  }
};

describe('remoteParts', () => {
  let dir;
  let homeDir;
  let xdgDir;
  let savedHome;
  let savedXdg;
  const saved = {};
  before(() => {
    // The whole GIT_* namespace is cleared so an inherited GIT_DIR cannot
    // redirect the fixture (see rebaseEvidence.test.cjs).
    for (const key of Object.keys(process.env)) {
      if (key.startsWith('GIT_')) {
        saved[key] = process.env[key];
        delete process.env[key];
      }
    }
    process.env.GIT_CONFIG_GLOBAL = '/dev/null';
    process.env.GIT_CONFIG_NOSYSTEM = '1';
    // Git before 2.32 ignores GIT_CONFIG_GLOBAL: an empty HOME (and
    // XDG_CONFIG_HOME for the default ignore file) keeps a user's
    // url.*.insteadOf rule from rewriting the fixture remote.
    savedHome = process.env.HOME;
    savedXdg = process.env.XDG_CONFIG_HOME;
    homeDir = fs.mkdtempSync(path.join(tmpRoot, 'home-empty-'));
    xdgDir = fs.mkdtempSync(path.join(tmpRoot, 'xdg-empty-'));
    process.env.HOME = homeDir;
    process.env.XDG_CONFIG_HOME = xdgDir;
    dir = fs.mkdtempSync(path.join(tmpRoot, 'remote-parts-'));
    execFileSync('git', ['init', '-q', '--template=', dir], { env: process.env });
    execFileSync('git', ['-C', dir, 'remote', 'add', 'origin', 'https://github.com/o/r.git'], {
      env: process.env,
    });
  });
  after(() => {
    delete process.env.GIT_CONFIG_GLOBAL;
    delete process.env.GIT_CONFIG_NOSYSTEM;
    if (savedHome === undefined) delete process.env.HOME;
    else process.env.HOME = savedHome;
    if (savedXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = savedXdg;
    Object.assign(process.env, saved);
    for (const leftover of [dir, homeDir, xdgDir]) {
      if (leftover) fs.rmSync(leftover, { recursive: true, force: true });
    }
  });
  const parse = (url) => {
    execFileSync('git', ['-C', dir, 'remote', 'set-url', 'origin', url], { env: process.env });
    return gh.remoteParts('origin', dir);
  };

  it('hides GIT_DIR from gh, as from git lookups', () => {
    const bin = fs.mkdtempSync(path.join(tmpRoot, 'gh-bin-'));
    const savedPath = process.env.PATH;
    const savedGitDir = process.env.GIT_DIR;
    try {
      fs.writeFileSync(
        path.join(bin, 'gh'),
        '#!/bin/sh\nprintf "https://%sgithub.com/x/y\\n" "${GIT_DIR:+leak.}"\n',
        {
          mode: 0o755,
        }
      );
      assertStubRuns(bin);
      process.env.PATH = `${bin}${path.delimiter}${savedPath}`;
      process.env.GIT_DIR = path.join(bin, 'elsewhere');
      // The stub folds GIT_DIR into the hostname: a leaked variable would show.
      assert.equal(gh.ghDefaultHost(dir), 'github.com');
    } finally {
      process.env.PATH = savedPath;
      if (savedGitDir === undefined) delete process.env.GIT_DIR;
      else process.env.GIT_DIR = savedGitDir;
      if (bin) fs.rmSync(bin, { recursive: true, force: true });
    }
  });

  it('reads the named checkout when GIT_DIR points elsewhere', () => {
    const other = fs.mkdtempSync(path.join(tmpRoot, 'git-dir-other-'));
    const savedGitDir = process.env.GIT_DIR;
    try {
      execFileSync('git', ['init', '-q', '--template=', other], { env: process.env });
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', 'https://github.com/o/r.git'],
        { env: process.env }
      );
      process.env.GIT_DIR = path.join(other, '.git');
      // The lookup must inspect dir, not the repository GIT_DIR names.
      assert.deepEqual(gh.remoteParts('origin', dir), {
        host: 'github.com',
        owner: 'o',
        repo: 'r',
        ssh: false,
      });
    } finally {
      if (savedGitDir === undefined) delete process.env.GIT_DIR;
      else process.env.GIT_DIR = savedGitDir;
      fs.rmSync(other, { recursive: true, force: true });
    }
  });

  it('parses git+ssh remotes as ssh', () => {
    const parts = parse('git+ssh://git@github.com/o/r.git');
    assert.equal(parts.host, 'github.com');
    assert.equal(parts.owner, 'o');
    assert.equal(parts.repo, 'r');
    assert.equal(parts.ssh, true);
  });

  it('marks scp-style remotes as ssh with or without a user name', () => {
    for (const url of [
      'git@github.com:o/r.git',
      'github.com:o/r.git',
      'ssh://git@github.com:22/o/r.git',
    ]) {
      assert.equal(parse(url).ssh, true, url);
    }
  });

  it('does not mark a URL scheme as ssh', () => {
    for (const url of [
      'https://github.com/o/r.git',
      'http://github.com/o/r.git',
      'git://github.com/o/r.git',
    ]) {
      assert.equal(parse(url).ssh, false, url);
    }
  });

  it('parses host, owner and repo for both forms', () => {
    assert.deepEqual(parse('github.com:o/r.git'), {
      host: 'github.com',
      owner: 'o',
      repo: 'r',
      ssh: true,
    });
    assert.deepEqual(parse('https://github.com/o/r.git'), {
      host: 'github.com',
      owner: 'o',
      repo: 'r',
      ssh: false,
    });
  });

  it('refuses one repository name on two push hosts', () => {
    // remoteRepo keeps the host for its duplicate check: the same owner/repo on
    // another host would receive the tag too. An unparseable fetch URL leaves
    // the push destinations as the only identities to compare.
    try {
      execFileSync('git', ['-C', dir, 'remote', 'set-url', 'origin', dir], { env: process.env });
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', '--push', 'origin', 'https://github.com/acme/tools.git'],
        { env: process.env }
      );
      execFileSync(
        'git',
        [
          '-C',
          dir,
          'remote',
          'set-url',
          '--add',
          '--push',
          'origin',
          'https://ghe.example.com/acme/tools.git',
        ],
        { env: process.env }
      );
      assert.throws(() => gh.remoteRepo('origin', dir), /multiple push destinations/);
    } finally {
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', 'https://github.com/o/r.git'],
        {
          env: process.env,
        }
      );
      try {
        execFileSync('git', ['-C', dir, 'config', '--unset-all', 'remote.origin.pushurl'], {
          env: process.env,
        });
      } catch {
        // Setup failed before the push URL was configured: nothing to unset.
      }
    }
  });

  it('treats ssh.github.com as github.com when comparing fetch and push', () => {
    // A stub `ssh -G` keeps the test independent of the developer's ssh config,
    // which could rewrite ssh.github.com.
    let bin;
    const originalPath = process.env.PATH;
    try {
      // Created under the cleanup guard: a noexec probe must not leak it.
      bin = fs.mkdtempSync(path.join(tmpRoot, 'ssh-bin-'));
      fs.writeFileSync(path.join(bin, 'ssh'), '#!/bin/sh\necho "hostname $2"\n');
      fs.chmodSync(path.join(bin, 'ssh'), 0o755);
      assertStubRuns(bin, 'ssh', ['-G', 'probe']);
      process.env.PATH = `${bin}${path.delimiter}${originalPath}`;
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', 'https://github.com/o/r.git'],
        { env: process.env }
      );
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', '--push', 'origin', 'git@ssh.github.com:o/r.git'],
        { env: process.env }
      );
      // The SSH transport endpoint is the same repository, not another host.
      assert.equal(gh.remoteRepo('origin', dir), 'o/r');
    } finally {
      process.env.PATH = originalPath;
      if (bin) fs.rmSync(bin, { recursive: true, force: true });
      // Unset the override so later tests see the fetch URL again.
      try {
        execFileSync('git', ['-C', dir, 'config', '--unset-all', 'remote.origin.pushurl'], {
          env: process.env,
        });
      } catch {
        // Setup failed before the push URL was configured: nothing to unset.
      }
    }
  });

  it('resolves an SSH alias before comparing fetch and push', () => {
    // A stub `ssh -G` resolves the alias: the real one would need ~/.ssh/config.
    let bin;
    const originalPath = process.env.PATH;
    try {
      // Created under the cleanup guard: a noexec probe must not leak it.
      bin = fs.mkdtempSync(path.join(tmpRoot, 'ssh-bin-'));
      fs.writeFileSync(path.join(bin, 'ssh'), '#!/bin/sh\necho "hostname github.com"\n');
      fs.chmodSync(path.join(bin, 'ssh'), 0o755);
      assertStubRuns(bin, 'ssh', ['-G', 'probe']);
      process.env.PATH = `${bin}${path.delimiter}${originalPath}`;
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', 'https://github.com/o/r.git'],
        { env: process.env }
      );
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', '--push', 'origin', 'git@github-work:o/r.git'],
        { env: process.env }
      );
      // github-work is an alias for github.com: the same repository, not another host.
      assert.equal(gh.remoteRepo('origin', dir), 'o/r');
    } finally {
      process.env.PATH = originalPath;
      try {
        execFileSync('git', ['-C', dir, 'config', '--unset-all', 'remote.origin.pushurl'], {
          env: process.env,
        });
      } catch {
        // Setup failed before the push URL was configured: nothing to unset.
      }
      if (bin) fs.rmSync(bin, { recursive: true, force: true });
    }
  });

  it('returns null for an unparseable remote URL', () => {
    assert.equal(parse('not-a-url'), null);
  });

  it('ignores a trailing slash on a pasted URL', () => {
    // A URL copied from a browser or a web page names the same repository.
    assert.equal(parse('https://github.com/o/r/').repo, 'r');
    assert.equal(parse('https://github.com/o/r.git/').repo, 'r');
    assert.equal(parse('git@github.com:o/r.git/').repo, 'r');
  });

  it('does not treat a relative path as a remote', () => {
    // git reads mirrors/team/project.git as a local directory: no host exists.
    assert.equal(parse('mirrors/team/project.git'), null);
    assert.equal(parse('/srv/mirrors/team/project.git'), null);
    // A file:// URL is a local path to git, never a hosted repository.
    assert.equal(parse('file:///srv/mirrors/team/project.git'), null);
    assert.equal(parse('file://localhost/srv/mirrors/team/project.git'), null);
  });

  it('does not echo a push URL in an identity error', () => {
    try {
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', '--push', 'origin', 'https://github.com/o/r.git'],
        { env: process.env }
      );
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', '--add', '--push', 'origin', 'https://secret-token@'],
        { env: process.env }
      );
      // A URL can embed credentials, and the message reaches logs: refuse
      // without repeating it.
      assert.throws(
        () => gh.remoteRepo('origin', dir),
        (error) => /cannot be identified/.test(error.message) && !/secret-token/.test(error.message)
      );
    } finally {
      try {
        execFileSync('git', ['-C', dir, 'config', '--unset-all', 'remote.origin.pushurl'], {
          env: process.env,
        });
      } catch {
        // Setup failed before the push URL was configured: nothing to unset.
      }
    }
  });

  it('does not echo a fetch URL in an identity error', () => {
    try {
      execFileSync('git', ['-C', dir, 'remote', 'set-url', 'origin', 'https://secret-token@'], {
        env: process.env,
      });
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', '--push', 'origin', 'https://github.com/o/r.git'],
        { env: process.env }
      );
      assert.throws(
        () => gh.remoteRepo('origin', dir),
        (error) =>
          /fetches from a URL that cannot be identified/.test(error.message) &&
          !/secret-token/.test(error.message)
      );
    } finally {
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', 'https://github.com/o/r.git'],
        { env: process.env }
      );
      try {
        execFileSync('git', ['-C', dir, 'config', '--unset-all', 'remote.origin.pushurl'], {
          env: process.env,
        });
      } catch {
        // Setup failed before the push URL was configured: nothing to unset.
      }
    }
  });

  it('refuses a GitHub fetch with an unidentifiable push destination', () => {
    try {
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', '--push', 'origin', '/tmp/local-only.git'],
        { env: process.env }
      );
      // Merging production and pushing the tag to a local path while reading
      // from GitHub would change one repository and validate another.
      assert.throws(() => gh.remoteRepo('origin', dir), /no identifiable push destination/);
    } finally {
      try {
        execFileSync('git', ['-C', dir, 'config', '--unset-all', 'remote.origin.pushurl'], {
          env: process.env,
        });
      } catch {
        // Setup failed before the push URL was configured: nothing to unset.
      }
    }
  });

  it('refuses different local fetch and push destinations', () => {
    // Fixture-owned paths: /tmp entries could already be the same directory.
    const mirrors = fs.mkdtempSync(path.join(tmpRoot, 'mirror-paths-'));
    try {
      fs.mkdirSync(path.join(mirrors, 'fetch.git'));
      fs.mkdirSync(path.join(mirrors, 'push.git'));
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', path.join(mirrors, 'fetch.git')],
        { env: process.env }
      );
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', '--push', 'origin', path.join(mirrors, 'push.git')],
        { env: process.env }
      );
      // Refs are read from the fetch URL while the tag is pushed to the other:
      // the release would be validated in one mirror and published to another.
      assert.throws(() => gh.remoteRepo('origin', dir), /different local destinations/);
    } finally {
      fs.rmSync(mirrors, { recursive: true, force: true });
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', 'https://github.com/o/r.git'],
        { env: process.env }
      );
      try {
        execFileSync('git', ['-C', dir, 'config', '--unset-all', 'remote.origin.pushurl'], {
          env: process.env,
        });
      } catch {
        // Setup failed before the push URL was configured: nothing to unset.
      }
    }
  });

  it('treats a file:// push destination as the local path git reads', () => {
    const mirrors = fs.mkdtempSync(path.join(tmpRoot, 'mirror-paths-'));
    try {
      const shared = path.join(mirrors, 'shared.git');
      fs.mkdirSync(shared);
      execFileSync('git', ['-C', dir, 'remote', 'set-url', 'origin', shared], {
        env: process.env,
      });
      // git reads file://localhost/path as the local path /path: one mirror.
      // The path is encoded as a file URL first, so a literal % in TMPDIR is not
      // read back as an escape.
      const fileUrl = pathToFileURL(shared).href.replace('file://', 'file://localhost');
      execFileSync('git', ['-C', dir, 'remote', 'set-url', '--push', 'origin', fileUrl], {
        env: process.env,
      });
      assert.equal(gh.remoteRepo('origin', dir), null);
    } finally {
      fs.rmSync(mirrors, { recursive: true, force: true });
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', 'https://github.com/o/r.git'],
        { env: process.env }
      );
      try {
        execFileSync('git', ['-C', dir, 'config', '--unset-all', 'remote.origin.pushurl'], {
          env: process.env,
        });
      } catch {
        // Setup failed before the push URL was configured: nothing to unset.
      }
    }
  });

  it('does not trim a configured local destination', () => {
    const mirrors = fs.mkdtempSync(path.join(tmpRoot, 'mirror-paths-'));
    try {
      fs.mkdirSync(path.join(mirrors, 'shared.git'));
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', path.join(mirrors, 'shared.git')],
        { env: process.env }
      );
      // A quoted URL keeps its trailing space: git pushes to that exact path,
      // so trimming it to the fetch mirror would validate the wrong one.
      execFileSync(
        'git',
        [
          '-C',
          dir,
          'remote',
          'set-url',
          '--push',
          'origin',
          `${path.join(mirrors, 'shared.git')} `,
        ],
        { env: process.env }
      );
      assert.throws(() => gh.remoteRepo('origin', dir), /cannot be resolved/);
    } finally {
      fs.rmSync(mirrors, { recursive: true, force: true });
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', 'https://github.com/o/r.git'],
        { env: process.env }
      );
      try {
        execFileSync('git', ['-C', dir, 'config', '--unset-all', 'remote.origin.pushurl'], {
          env: process.env,
        });
      } catch {
        // Setup failed before the push URL was configured: nothing to unset.
      }
    }
  });

  it('refuses an unidentifiable push destination beside a local mirror', () => {
    const mirrors = fs.mkdtempSync(path.join(tmpRoot, 'mirror-paths-'));
    try {
      const shared = path.join(mirrors, 'shared.git');
      fs.mkdirSync(shared);
      execFileSync('git', ['-C', dir, 'remote', 'set-url', 'origin', shared], {
        env: process.env,
      });
      execFileSync('git', ['-C', dir, 'remote', 'set-url', '--push', 'origin', shared], {
        env: process.env,
      });
      execFileSync(
        'git',
        [
          '-C',
          dir,
          'remote',
          'set-url',
          '--add',
          '--push',
          'origin',
          'ssh://git@backup.example.com/srv/mirrors/release.git',
        ],
        { env: process.env }
      );
      // git pushes to every destination: the second one would get the tag
      // without being validated, so it is refused.
      assert.throws(() => gh.remoteRepo('origin', dir), /cannot be identified/);
    } finally {
      fs.rmSync(mirrors, { recursive: true, force: true });
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', 'https://github.com/o/r.git'],
        { env: process.env }
      );
      try {
        execFileSync('git', ['-C', dir, 'config', '--unset-all', 'remote.origin.pushurl'], {
          env: process.env,
        });
      } catch {
        // Setup failed before the push URL was configured: nothing to unset.
      }
    }
  });

  it('treats an scp-style destination without a user as a remote', () => {
    // A stub `ssh -G` keeps the test independent of the developer's ssh config.
    let bin;
    const originalPath = process.env.PATH;
    try {
      // Created under the cleanup guard: a noexec probe must not leak it.
      bin = fs.mkdtempSync(path.join(tmpRoot, 'ssh-bin-'));
      fs.writeFileSync(path.join(bin, 'ssh'), '#!/bin/sh\necho "hostname $2"\n');
      fs.chmodSync(path.join(bin, 'ssh'), 0o755);
      assertStubRuns(bin, 'ssh', ['-G', 'probe']);
      process.env.PATH = `${bin}${path.delimiter}${originalPath}`;
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', 'https://github.com/o/r.git'],
        { env: process.env }
      );
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', '--push', 'origin', 'github.com:o/r.git'],
        { env: process.env }
      );
      // `host:path` is scp-style: the same repository, not a local directory.
      assert.equal(gh.remoteRepo('origin', dir), 'o/r');
      assert.equal(gh.remoteIdentity('origin', dir), 'github.com/o/r');
    } finally {
      process.env.PATH = originalPath;
      if (bin) fs.rmSync(bin, { recursive: true, force: true });
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', 'https://github.com/o/r.git'],
        { env: process.env }
      );
      try {
        execFileSync('git', ['-C', dir, 'config', '--unset-all', 'remote.origin.pushurl'], {
          env: process.env,
        });
      } catch {
        // Setup failed before the push URL was configured: nothing to unset.
      }
    }
  });

  it('reads mirror mode from the config git push reads', () => {
    const scratch = fs.mkdtempSync(path.join(tmpRoot, 'git-config-'));
    const redirect = path.join(scratch, 'config');
    const saved = process.env.GIT_CONFIG;
    try {
      fs.writeFileSync(redirect, '');
      execFileSync('git', ['-C', dir, 'config', 'remote.origin.mirror', 'true'], {
        env: process.env,
      });
      // `git config` follows the redirect; git push does not.
      process.env.GIT_CONFIG = redirect;
      assert.throws(() => gh.remoteRepo('origin', dir), /is a mirror/);
    } finally {
      if (saved === undefined) delete process.env.GIT_CONFIG;
      else process.env.GIT_CONFIG = saved;
      fs.rmSync(scratch, { recursive: true, force: true });
      execFileSync('git', ['-C', dir, 'config', '--unset', 'remote.origin.mirror'], {
        env: process.env,
      });
    }
  });

  it('refuses a remote whose destinations cannot be identified', () => {
    try {
      // A deep SSH path has no owner/repository pair to parse, and it is not a
      // local mirror: nothing would validate where git pushes the tag.
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', 'ssh://git@mirror.example/srv/git/release.git'],
        { env: process.env }
      );
      assert.throws(() => gh.remoteRepo('origin', dir), /no identifiable push destination/);
    } finally {
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', 'https://github.com/o/r.git'],
        { env: process.env }
      );
    }
  });

  it('resolves symlinks before collapsing .. in mirror paths', () => {
    const mirrors = fs.mkdtempSync(path.join(tmpRoot, 'mirror links-'));
    try {
      fs.mkdirSync(path.join(mirrors, 'a'));
      fs.mkdirSync(path.join(mirrors, 'b', 'child'), { recursive: true });
      fs.symlinkSync(path.join('..', 'b', 'child'), path.join(mirrors, 'a', 'link'));
      execFileSync('git', [
        'init',
        '-q',
        '--bare',
        '--template=',
        path.join(mirrors, 'a', 'release.git'),
      ]);
      execFileSync('git', [
        'init',
        '-q',
        '--bare',
        '--template=',
        path.join(mirrors, 'b', 'release.git'),
      ]);
      // Lexically both are a/release.git; the filesystem says a/link/.. is b.
      execFileSync(
        'git',
        // Concatenated, not path.join: the `..` must reach git uncollapsed.
        [
          '-C',
          dir,
          'remote',
          'set-url',
          'origin',
          `${path.join(mirrors, 'a', 'link')}/../release.git`,
        ],
        { env: process.env }
      );
      execFileSync(
        'git',
        [
          '-C',
          dir,
          'remote',
          'set-url',
          '--push',
          'origin',
          path.join(mirrors, 'a', 'release.git'),
        ],
        { env: process.env }
      );
      assert.throws(() => gh.remoteRepo('origin', dir), /different local destinations/);
    } finally {
      fs.rmSync(mirrors, { recursive: true, force: true });
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', 'https://github.com/o/r.git'],
        { env: process.env }
      );
      try {
        execFileSync('git', ['-C', dir, 'config', '--unset-all', 'remote.origin.pushurl'], {
          env: process.env,
        });
      } catch {
        // Setup failed before the push URL was configured: nothing to unset.
      }
    }
  });

  it('compares a file URL with its plain-path spelling', () => {
    const mirrors = fs.mkdtempSync(path.join(tmpRoot, 'mirror paths-'));
    try {
      const shared = path.join(mirrors, 'shared.git');
      fs.mkdirSync(shared);
      execFileSync('git', ['-C', dir, 'remote', 'set-url', 'origin', shared], {
        env: process.env,
      });
      // The same directory, once as a path and once as a percent-encoded URL.
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', '--push', 'origin', pathToFileURL(shared).href],
        { env: process.env }
      );
      assert.equal(gh.remoteRepo('origin', dir), null);
    } finally {
      fs.rmSync(mirrors, { recursive: true, force: true });
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', 'https://github.com/o/r.git'],
        { env: process.env }
      );
      try {
        execFileSync('git', ['-C', dir, 'config', '--unset-all', 'remote.origin.pushurl'], {
          env: process.env,
        });
      } catch {
        // Setup failed before the push URL was configured: nothing to unset.
      }
    }
  });

  it('accepts the same local mirror for fetch and push', () => {
    const mirrors = fs.mkdtempSync(path.join(tmpRoot, 'mirror-paths-'));
    try {
      const shared = path.join(mirrors, 'shared.git');
      fs.mkdirSync(shared);
      execFileSync('git', ['-C', dir, 'remote', 'set-url', 'origin', shared], {
        env: process.env,
      });
      execFileSync('git', ['-C', dir, 'remote', 'set-url', '--push', 'origin', shared], {
        env: process.env,
      });
      // No GitHub identity, but one destination: the supported mirror case.
      assert.equal(gh.remoteRepo('origin', dir), null);
    } finally {
      fs.rmSync(mirrors, { recursive: true, force: true });
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', 'https://github.com/o/r.git'],
        { env: process.env }
      );
      try {
        execFileSync('git', ['-C', dir, 'config', '--unset-all', 'remote.origin.pushurl'], {
          env: process.env,
        });
      } catch {
        // Setup failed before the push URL was configured: nothing to unset.
      }
    }
  });

  it('uses the CLI host for a two-part GH_REPO, not origin', () => {
    const savedRepo = process.env.GH_REPO;
    const savedHost = process.env.GH_HOST;
    const savedPath = process.env.PATH;
    const bin = fs.mkdtempSync(path.join(tmpRoot, 'gh-bin-'));
    try {
      // origin is GHES: a two-part GH_REPO still resolves on the CLI's host.
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', 'https://ghes.example.com/o/r.git'],
        {
          env: process.env,
        }
      );
      // A fixture-owned CLI reports a known host, so the assertion pins that the
      // CLI was consulted - not merely that origin's host was skipped.
      fs.writeFileSync(
        path.join(bin, 'gh'),
        '#!/bin/sh\nprintf "https://cli.example.com/o/r\\n"\n',
        {
          mode: 0o755,
        }
      );
      assertStubRuns(bin);
      process.env.PATH = `${bin}${path.delimiter}${savedPath}`;
      process.env.GH_REPO = 'o/r';
      delete process.env.GH_HOST;
      assert.equal(gh.webBaseUrl('origin', dir), 'https://cli.example.com');
      process.env.GH_HOST = 'ghes.example.com';
      assert.equal(gh.webBaseUrl('origin', dir), 'https://ghes.example.com');
    } finally {
      try {
        execFileSync(
          'git',
          ['-C', dir, 'remote', 'set-url', 'origin', 'https://github.com/o/r.git'],
          {
            env: process.env,
          }
        );
      } catch {
        // The suite directory is removed below: the environment still restores.
      }
      process.env.PATH = savedPath;
      if (bin) fs.rmSync(bin, { recursive: true, force: true });
      if (savedRepo === undefined) delete process.env.GH_REPO;
      else process.env.GH_REPO = savedRepo;
      if (savedHost === undefined) delete process.env.GH_HOST;
      else process.env.GH_HOST = savedHost;
    }
  });

  it('refuses a mirror remote', () => {
    try {
      // Git's boolean forms are all the same setting.
      execFileSync('git', ['-C', dir, 'config', 'remote.origin.mirror', 'yes'], {
        env: process.env,
      });
      // A mirror rejects explicit refspecs, so the release tag could never be pushed.
      assert.throws(() => gh.remoteRepo('origin', dir), /is a mirror/);
    } finally {
      execFileSync('git', ['-C', dir, 'config', '--unset-all', 'remote.origin.mirror'], {
        env: process.env,
      });
    }
  });

  it('refuses an unidentifiable fetch URL when the push URL is known', () => {
    try {
      execFileSync('git', ['-C', dir, 'remote', 'set-url', 'origin', '/tmp/local-only.git'], {
        env: process.env,
      });
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', '--push', 'origin', 'https://github.com/o/r.git'],
        { env: process.env }
      );
      // Reading refs from a path while pushing to GitHub would validate one
      // repository and change another.
      assert.throws(() => gh.remoteRepo('origin', dir), /cannot be identified/);
    } finally {
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', 'https://github.com/o/r.git'],
        { env: process.env }
      );
      try {
        execFileSync('git', ['-C', dir, 'config', '--unset-all', 'remote.origin.pushurl'], {
          env: process.env,
        });
      } catch {
        // Setup failed before the push URL was configured: nothing to unset.
      }
    }
  });

  it('reads the push URL, not the fetch URL', () => {
    try {
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', 'https://github.com/o/fetch'],
        {
          env: process.env,
        }
      );
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', '--push', 'origin', 'git@github.com:o/push.git'],
        { env: process.env }
      );
      const parts = gh.remoteParts('origin', dir);
      assert.equal(parts.repo, 'push');
      assert.equal(parts.ssh, true);
    } finally {
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', '--push', 'origin', 'https://github.com/o/r.git'],
        { env: process.env }
      );
    }
  });
});
