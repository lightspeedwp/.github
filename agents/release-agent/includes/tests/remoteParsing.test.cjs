/**
 * remoteParts(): remote URL forms, especially scp-style without a user name.
 * A real temporary repository, because the function reads `git remote get-url`.
 */
const { describe, it, before, after } = require('node:test');
const { strict: assert } = require('node:assert');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const gh = require('../githubOps.cjs');

describe('remoteParts', () => {
  let dir;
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
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remote-parts-'));
    execFileSync('git', ['init', '-q', dir], { env: process.env });
    execFileSync('git', ['-C', dir, 'remote', 'add', 'origin', 'https://github.com/o/r.git'], {
      env: process.env,
    });
  });
  after(() => {
    delete process.env.GIT_CONFIG_GLOBAL;
    delete process.env.GIT_CONFIG_NOSYSTEM;
    Object.assign(process.env, saved);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const parse = (url) => {
    execFileSync('git', ['-C', dir, 'remote', 'set-url', 'origin', url], { env: process.env });
    return gh.remoteParts('origin', dir);
  };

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
    try {
      assert.throws(() => gh.remoteRepo('origin', dir), /multiple push destinations/);
    } finally {
      execFileSync(
        'git',
        ['-C', dir, 'remote', 'set-url', 'origin', 'https://github.com/o/r.git'],
        {
          env: process.env,
        }
      );
      execFileSync('git', ['-C', dir, 'config', '--unset-all', 'remote.origin.pushurl'], {
        env: process.env,
      });
    }
  });

  it('returns null for an unparseable remote URL', () => {
    assert.equal(parse('not-a-url'), null);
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
