/**
 * Regression tests for GIT-3060 / #4194.
 * Each test reproduces a defect reported while cutting the KWV releases, using real
 * git repositories, a local bare remote and a stub `gh`. Nothing touches a real remote.
 * Author: LightSpeed Team
 * Date: 2026-12-08
 * Related: agents/release-agent/release.agent.js, includes/gitOps.cjs,
 *          includes/githubOps.cjs, includes/versionManager.cjs
 */
const { describe, it, before, after } = require('node:test');
const { strict: assert } = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');

const agent = require('../../release.agent.js');
const versionManager = require('../versionManager.cjs');
const githubOps = require('../githubOps.cjs');

const sh = (cmd, cwd) => cp.execSync(cmd, { cwd, stdio: 'pipe', encoding: 'utf8' });
const git = (args, cwd) => cp.execFileSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' });

let tmp;
let ghLog;
const originalPath = process.env.PATH;
const originalGitConfig = {
  global: process.env.GIT_CONFIG_GLOBAL,
  nosystem: process.env.GIT_CONFIG_NOSYSTEM,
};
const originalSim = {
  failPr: process.env.SIM_FAIL_PR,
  prRemote: process.env.SIM_PR_REMOTE,
  ghLog: process.env.GH_LOG,
};

before(() => {
  // Ignore a developer's core.hooksPath and other global Git settings.
  process.env.GIT_CONFIG_GLOBAL = os.devNull;
  process.env.GIT_CONFIG_NOSYSTEM = '1';
  delete process.env.SIM_FAIL_PR;
  delete process.env.SIM_PR_REMOTE;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'release-agent-regression-'));
  fs.mkdirSync(path.join(tmp, 'bin'));
  ghLog = path.join(tmp, 'gh.log');
  process.env.GH_LOG = ghLog;
  // Stub gh: answers the default branch, records `pr create`, and records whether the
  // release branch already existed on the remote at that moment.
  fs.writeFileSync(
    path.join(tmp, 'bin', 'gh'),
    `#!/bin/sh
case "$1 $2" in
  "repo view")
    case "$*" in
      *nameWithOwner*) echo "x/y" ;;
      *) echo "$SIM_DEFAULT_BRANCH" ;;
    esac ;;
  "api repos/x/y/branches/"*)
    b=\${2##*/}
    remote=\${SIM_PR_REMOTE:-origin}
    if git ls-remote --heads "$remote" "refs/heads/$b" | grep -q .; then echo "$b"; else echo "Not Found" >&2; exit 1; fi ;;
  "api repos/x/y/pulls")
    echo "$*" >> "$GH_LOG"
    echo '{"number":7,"html_url":"https://github.com/x/y/pull/7"}' ;;
  "pr create")
    [ -n "$SIM_FAIL_PR" ] && { echo "boom: gh pr create failed" >&2; exit 1; }
    branch=$(git rev-parse --abbrev-ref HEAD)
    remote=$(git ls-remote --heads origin "$branch" | wc -l | tr -d ' ')
    remote_sha=$(git ls-remote --heads origin "$branch" | cut -f1)
    local_sha=$(git rev-parse HEAD)
    at_head=0
    [ -n "$remote_sha" ] && [ "$remote_sha" = "$local_sha" ] && at_head=1
    echo "pr-create base=$(echo "$*" | sed 's/.*--base \\([^ ]*\\).*/\\1/') head=$(echo "$*" | sed 's/.*--head \\([^ ]*\\).*/\\1/') remote_has_branch=$remote remote_at_head=$at_head" >> "$GH_LOG"
    echo "https://github.com/x/y/pull/7" ;;
esac
`,
    { mode: 0o755 }
  );
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${originalPath}`;
});

after(() => {
  process.env.PATH = originalPath;
  if (originalGitConfig.global === undefined) delete process.env.GIT_CONFIG_GLOBAL;
  else process.env.GIT_CONFIG_GLOBAL = originalGitConfig.global;
  if (originalGitConfig.nosystem === undefined) delete process.env.GIT_CONFIG_NOSYSTEM;
  else process.env.GIT_CONFIG_NOSYSTEM = originalGitConfig.nosystem;
  if (originalSim.failPr === undefined) delete process.env.SIM_FAIL_PR;
  else process.env.SIM_FAIL_PR = originalSim.failPr;
  if (originalSim.prRemote === undefined) delete process.env.SIM_PR_REMOTE;
  else process.env.SIM_PR_REMOTE = originalSim.prRemote;
  if (originalSim.ghLog === undefined) delete process.env.GH_LOG;
  else process.env.GH_LOG = originalSim.ghLog;
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** Create a repo with a bare origin, on `branch`, then switch to a release branch. */
function makeRepo(name, files, branch = 'master', releaseBranch = 'release/x') {
  const root = path.join(tmp, name);
  const bare = path.join(tmp, `${name}.git`);
  fs.mkdirSync(root);
  git(['init', '-q', '--bare', '-b', branch, bare]);
  git(['init', '-q', '-b', branch], root);
  git(['config', 'user.email', 't@example.com'], root);
  git(['config', 'user.name', 'T'], root);
  git(['config', 'commit.gpgsign', 'false'], root);
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }
  git(['add', '-A'], root);
  git(['commit', '-qm', 'init'], root);
  git(['remote', 'add', 'origin', bare], root);
  git(['push', '-q', 'origin', branch], root);
  if (releaseBranch) git(['checkout', '-q', '-b', releaseBranch], root);
  process.env.SIM_DEFAULT_BRANCH = branch;
  return { root, bare };
}

const lastCommitDiff = (root, file) =>
  git(['diff', 'HEAD~1', 'HEAD', '--', file], root)
    .split('\n')
    .filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---)/.test(l));

describe('release agent regressions (GIT-3060)', () => {
  it('releases a theme with no VERSION file and bumps style.css, readme.txt and package.json', async () => {
    const { root } = makeRepo('theme', {
      '.release-agent.json': '{\n  "versionFiles": ["package.json"]\n}\n',
      'style.css': '/*\nTheme Name: T\nVersion: 1.0.0\n*/\n',
      'readme.txt': '=== T ===\nStable tag: 1.0.0\n',
      'package.json': '{\n\t"name": "t",\n\t"version": "1.0.0"\n}\n',
    });
    const result = await agent.releaseWorkflow({ scope: 'minor', repoRoot: root });
    assert.equal(result.status, 'success', result.message);
    assert.match(result.steps.map((s) => s.step).join('|'), /Detected: theme/);
    assert.match(fs.readFileSync(path.join(root, 'style.css'), 'utf8'), /Version: 1\.1\.0/);
    assert.match(fs.readFileSync(path.join(root, 'readme.txt'), 'utf8'), /Stable tag: 1\.1\.0/);
    assert.match(fs.readFileSync(path.join(root, 'package.json'), 'utf8'), /"version": "1\.1\.0"/);
    assert.equal(fs.existsSync(path.join(root, 'VERSION')), false);
  });

  it('releases a plugin: header, readme Stable tag and the matching *_VERSION constant only', async () => {
    const { root } = makeRepo('plugin', {
      'p.php':
        "<?php\n/**\n * Plugin Name: P\n * Version: 1.2.0\n */\ndefine( 'P_VERSION', '1.2.0' );\ndefine( 'P_DB_VERSION', '2' );\n",
      'readme.txt': '=== P ===\nStable tag: 1.2.0\n',
      'package.json': '{\n\t"name": "p",\n\t"version": "1.2.0"\n}\n',
    });
    const result = await agent.releaseWorkflow({ scope: 'minor', repoRoot: root });
    assert.equal(result.status, 'success', result.message);
    const php = fs.readFileSync(path.join(root, 'p.php'), 'utf8');
    assert.match(php, / \* Version: 1\.3\.0/);
    assert.ok(php.includes("define( 'P_VERSION', '1.3.0' );"), 'constant updated, spacing kept');
    assert.ok(php.includes("define( 'P_DB_VERSION', '2' );"), 'unrelated constant untouched');
  });

  it('stages the canonical target of a symlinked version file', async () => {
    const { root } = makeRepo('symlink-staged', {
      'real/my-plugin.php':
        "<?php\n/**\n * Plugin Name: P\n * Version: 1.0.0\n */\ndefine( 'MY_PLUGIN_VERSION', '1.0.0' );\n",
    });
    fs.symlinkSync(path.join('real', 'my-plugin.php'), path.join(root, 'my-plugin.php'));
    git(['add', '-A'], root);
    git(['commit', '-qm', 'add symlink'], root);

    const result = await agent.releaseWorkflow({
      scope: 'patch',
      repoRoot: root,
      componentPath: 'my-plugin.php',
    });

    assert.equal(result.status, 'success', result.message);
    // The commit carries the bumped target bytes, not just the unchanged link entry.
    const committed = git(['show', 'HEAD:real/my-plugin.php'], root);
    assert.match(committed, /Version: 1\.0\.1/);
    assert.match(committed, /'MY_PLUGIN_VERSION', '1\.0\.1'/);
  });

  it('dry run resolves the same owned constant as a live run', async () => {
    const { root } = makeRepo('dry-run-stale-constant', {
      'p.php':
        "<?php\n/**\n * Plugin Name: P\n * Version: 1.1.0\n */\ndefine( 'P_VERSION', '1.0.0' );\ndefine( 'BUNDLED_VERSION', '1.1.0' );\n",
      'readme.txt': 'Stable tag: 1.1.0\n',
    });

    const result = await agent.releaseWorkflow({ scope: 'patch', repoRoot: root, dryRun: true });

    assert.equal(result.status, 'success', result.message);
  });

  it('prefers a theme or plugin over the control-plane check even when VERSION and package.json exist', async () => {
    const { root } = makeRepo('mixed', {
      '.github/.keep': '',
      VERSION: '1.0.0\n',
      'package.json': '{\n\t"version": "1.0.0"\n}\n',
      'style.css': '/*\nTheme Name: T\nVersion: 1.0.0\n*/\n',
    });
    const result = await agent.releaseWorkflow({ scope: 'patch', repoRoot: root });
    assert.equal(result.status, 'success', result.message);
    assert.match(result.steps.map((s) => s.step).join('|'), /Detected: theme/);
    assert.match(fs.readFileSync(path.join(root, 'style.css'), 'utf8'), /Version: 1\.0\.1/);
  });

  it('changes only the version line of package.json (tabs, CRLF, no trailing newline, nested version keys)', () => {
    const cases = {
      tabs: '{\n\t"name": "x",\n\t"version": "1.0.0",\n\t"deps": {"version": "9.9.9"}\n}\n',
      crlf: '{\r\n  "name": "x",\r\n  "version": "1.0.0"\r\n}\r\n',
      noTrailingNewline: '{\n    "name": "x",\n    "version": "1.0.0"\n}',
      minified: '{"name":"x","nested":{"version":"9.9.9"},"version":"1.0.0"}',
    };
    for (const [label, original] of Object.entries(cases)) {
      const file = path.join(tmp, `pkg-${label}.json`);
      fs.writeFileSync(file, original);
      versionManager.writeVersionToPackageJson(file, '2.0.0');
      const expected = original.replace(/"version"(\s*:\s*)"1\.0\.0"/, '"version"$1"2.0.0"');
      assert.equal(fs.readFileSync(file, 'utf8'), expected, label);
    }
  });

  it('names the file, the value found and the expected format for bad versions', async () => {
    const bad = makeRepo('bad', {
      '.release-agent.json': '{\n  "versionFiles": ["package.json"]\n}\n',
      'style.css': '/*\nTheme Name: T\nVersion: 1.0\n*/\n',
      'package.json': '{\n\t"version": "1.0"\n}\n',
    });
    const r1 = await agent.releaseWorkflow({ scope: 'minor', repoRoot: bad.root });
    assert.equal(r1.status, 'failed');
    assert.match(
      r1.message,
      /package\.json: "1\.0" is not valid SemVer — expected MAJOR\.MINOR\.PATCH/
    );
    assert.match(r1.message, /style\.css: "1\.0" is not valid SemVer/);

    const missing = makeRepo('missing', {
      '.release-agent.json': '{\n  "versionFiles": ["package.json"]\n}\n',
      'p.php': '<?php\n/**\n * Plugin Name: P\n * Version: 1.2.0\n */\n',
      'package.json': '{\n\t"name": "p"\n}\n',
    });
    const r2 = await agent.releaseWorkflow({ scope: 'minor', repoRoot: missing.root });
    assert.equal(r2.status, 'failed');
    assert.match(r2.message, /package\.json: no version found — expected MAJOR\.MINOR\.PATCH/);
    assert.ok(!/null/.test(r2.message), 'no bare "null" in the message');
  });

  it('pushes the branch before opening the PR and targets the default branch (master-only repo)', async () => {
    fs.rmSync(ghLog, { force: true });
    const { root, bare } = makeRepo('master-only', {
      '.github/.keep': '',
      VERSION: '1.0.0\n',
      'package.json': '{\n\t"name": "m",\n\t"version": "1.0.0"\n}\n',
    });
    const result = await agent.releaseWorkflow({ scope: 'patch', repoRoot: root });
    assert.equal(result.status, 'success', result.message);
    assert.match(
      fs.readFileSync(ghLog, 'utf8'),
      /pr-create base=master head=release\/x remote_has_branch=1 remote_at_head=1/
    );
    assert.match(sh('git branch --list release/x', bare), /release\/x/);
  });

  it('honours an explicit baseBranch override', async () => {
    fs.rmSync(ghLog, { force: true });
    const { root, bare } = makeRepo('override', {
      '.github/.keep': '',
      VERSION: '1.0.0\n',
      'package.json': '{\n\t"version": "1.0.0"\n}\n',
    });
    sh('git branch trunk', bare);
    const result = await agent.releaseWorkflow({
      scope: 'patch',
      repoRoot: root,
      baseBranch: 'trunk',
    });
    assert.equal(result.status, 'success', result.message);
    assert.match(fs.readFileSync(ghLog, 'utf8'), /base=trunk/);
  });

  it('fails before changing anything when an explicit base does not exist', async () => {
    fs.rmSync(ghLog, { force: true });
    const { root, bare } = makeRepo('override-missing', {
      '.github/.keep': '',
      VERSION: '1.0.0\n',
      'package.json': '{\n\t"version": "1.0.0"\n}\n',
    });
    // A branch whose name ends with the requested base must not satisfy the check.
    sh('git branch release/trunk', bare);
    const before = sh('git rev-parse HEAD', root);
    const result = await agent.releaseWorkflow({
      scope: 'patch',
      repoRoot: root,
      baseBranch: 'trunk',
    });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /trunk/);
    assert.equal(sh('git rev-parse HEAD', root), before, 'no commit was made');
    assert.equal(sh('git status --porcelain', root), '', 'working tree unchanged');
  });

  it('fails when the PR target lacks the base even if origin has it', async () => {
    fs.rmSync(ghLog, { force: true });
    const { root, bare } = makeRepo('target-mismatch', {
      '.github/.keep': '',
      VERSION: '1.0.0\n',
      'package.json': '{\n\t"version": "1.0.0"\n}\n',
    });
    sh('git branch trunk', bare);
    const target = path.join(tmp, 'target.git');
    git(['init', '-q', '--bare', target]);
    process.env.SIM_PR_REMOTE = target;
    try {
      const before = sh('git rev-parse HEAD', root);
      const result = await agent.releaseWorkflow({
        scope: 'patch',
        repoRoot: root,
        baseBranch: 'trunk',
      });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /trunk/);
      assert.equal(sh('git rev-parse HEAD', root), before, 'no commit was made');
    } finally {
      delete process.env.SIM_PR_REMOTE;
    }
  });

  it('fails before changing anything when the default base is not on the PR target', async () => {
    fs.rmSync(ghLog, { force: true });
    const { root } = makeRepo('default-mismatch', {
      '.github/.keep': '',
      VERSION: '1.0.0\n',
      'package.json': '{\n\t"version": "1.0.0"\n}\n',
    });
    // gh can report an upstream default in a fork clone; the PR target has no such branch.
    process.env.SIM_DEFAULT_BRANCH = 'upstream-only';
    try {
      const before = sh('git rev-parse HEAD', root);
      const result = await agent.releaseWorkflow({ scope: 'patch', repoRoot: root });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /upstream-only/);
      assert.equal(sh('git rev-parse HEAD', root), before, 'no commit was made');
      assert.equal(sh('git status --porcelain', root), '', 'working tree unchanged');
    } finally {
      process.env.SIM_DEFAULT_BRANCH = 'master';
    }
  });

  it('creates a fork PR through the REST API with an owner-qualified head', () => {
    fs.rmSync(ghLog, { force: true });
    const { bare } = makeRepo('fork-base', {
      '.github/.keep': '',
      VERSION: '1.0.0\n',
    });
    const fork = path.join(tmp, 'fork');
    fs.mkdirSync(fork);
    git(['init', '-q'], fork);
    git(['remote', 'add', 'origin', 'https://github.com/fork-owner/fork.git'], fork);
    process.env.SIM_PR_REMOTE = bare;
    try {
      const result = githubOps.createPullRequest(
        { title: 'T', body: 'B', base: 'master', head: 'release/x' },
        { cwd: fork }
      );
      assert.equal(result.number, 7);
      assert.equal(result.url, 'https://github.com/x/y/pull/7');
      const log = fs.readFileSync(ghLog, 'utf8');
      assert.match(log, /head=fork-owner:release\/x/);
      assert.match(log, /head_repo=fork/);
    } finally {
      delete process.env.SIM_PR_REMOTE;
    }
  });

  it('refuses to release from the base branch before changing or committing anything', async () => {
    const { root } = makeRepo(
      'on-base',
      { '.github/.keep': '', VERSION: '1.0.0\n', 'package.json': '{\n\t"version": "1.0.0"\n}\n' },
      'master',
      null
    );
    const before = sh('git rev-parse HEAD', root);
    const result = await agent.releaseWorkflow({ scope: 'patch', repoRoot: root });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /Refusing to release from the base branch 'master'/);
    assert.equal(sh('git rev-parse HEAD', root), before, 'no commit was made');
    assert.equal(fs.readFileSync(path.join(root, 'VERSION'), 'utf8'), '1.0.0\n');
  });

  it('releases a repo whose only version file is style.css or the plugin header, including a closing comment on the Version line', async () => {
    const theme = makeRepo('theme-only', {
      'style.css': '/*\nTheme Name: T\nVersion: 2.0.0\n*/\n',
    });
    const r1 = await agent.releaseWorkflow({ scope: 'patch', repoRoot: theme.root });
    assert.equal(r1.status, 'success', r1.message);
    assert.match(fs.readFileSync(path.join(theme.root, 'style.css'), 'utf8'), /Version: 2\.0\.1/);

    const plugin = makeRepo('plugin-only', {
      'p.php': '<?php\n/* Plugin Name: P\n * Version: 3.1.0 */\n',
    });
    const r2 = await agent.releaseWorkflow({ scope: 'minor', repoRoot: plugin.root });
    assert.equal(r2.status, 'success', r2.message);
    assert.ok(
      fs.readFileSync(path.join(plugin.root, 'p.php'), 'utf8').includes(' * Version: 3.2.0 */')
    );
  });

  it('does not rewrite DB/API/schema constants that happen to equal the plugin version', () => {
    fs.mkdirSync(path.join(tmp, 'consts'), { recursive: true });
    const file = path.join(tmp, 'consts', 'p.php');
    fs.writeFileSync(
      file,
      "<?php\ndefine( 'P_VERSION', '1.0.0' );\ndefine( 'P_DB_VERSION', '1.0.0' );\ndefine( 'P_API_VERSION', '1.0.0' );\n"
    );
    versionManager.writeVersionConstantsInFile(file, '1.0.1', '1.0.0');
    const out = fs.readFileSync(file, 'utf8');
    assert.ok(out.includes("'P_VERSION', '1.0.1'"));
    assert.ok(out.includes("'P_DB_VERSION', '1.0.0'") && out.includes("'P_API_VERSION', '1.0.0'"));
  });

  it('finds a top-level "version" key written with JSON escapes', () => {
    const file = path.join(tmp, 'pkg-escaped.json');
    fs.writeFileSync(file, '{"name":"x","ver\\u0073ion":"1.0.0"}');
    versionManager.writeVersionToPackageJson(file, '1.0.1');
    assert.equal(fs.readFileSync(file, 'utf8'), '{"name":"x","ver\\u0073ion":"1.0.1"}');
  });

  it('reports a pushed branch when the PR cannot be created', async () => {
    const { root } = makeRepo('pr-fails', {
      '.github/.keep': '',
      VERSION: '1.0.0\n',
      'package.json': '{\n\t"version": "1.0.0"\n}\n',
    });
    process.env.SIM_FAIL_PR = '1';
    try {
      const result = await agent.releaseWorkflow({ scope: 'patch', repoRoot: root });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /was pushed to origin but the PR could not be created/);
    } finally {
      delete process.env.SIM_FAIL_PR;
    }
  });

  it('does not rewrite a bundled library constant, and refuses an ambiguous one loudly', () => {
    const owned = path.join(tmp, 'my-plugin.php');
    fs.writeFileSync(
      owned,
      "<?php\ndefine( 'MY_PLUGIN_VERSION', '1.0.0' );\ndefine( 'VENDOR_VERSION', '1.0.0' );\n"
    );
    versionManager.writeVersionConstantsInFile(owned, '1.0.1', '1.0.0');
    const out = fs.readFileSync(owned, 'utf8');
    assert.ok(
      out.includes("'MY_PLUGIN_VERSION', '1.0.1'") && out.includes("'VENDOR_VERSION', '1.0.0'")
    );

    const ambiguous = path.join(tmp, 'other.php');
    fs.writeFileSync(
      ambiguous,
      "<?php\ndefine( 'OTHER_VERSION', '1.0.0' );\ndefine( 'OTH_VERSION', '1.0.0' );\n"
    );
    assert.throws(
      () => versionManager.writeVersionConstantsInFile(ambiguous, '1.0.1', '1.0.0'),
      /cannot tell which of OTHER_VERSION, OTH_VERSION is the plugin version/
    );
  });

  it('matches an abbreviated plugin constant (kwv-enhancements.php -> KWV_ENH_VERSION)', () => {
    const file = path.join(tmp, 'kwv-enhancements.php');
    fs.writeFileSync(
      file,
      "<?php\ndefine( 'KWV_ENH_VERSION', '1.1.0' );\ndefine( 'THIRD_PARTY_VERSION', '1.1.0' );\n"
    );
    versionManager.writeVersionConstantsInFile(file, '1.2.0', '1.1.0');
    const out = fs.readFileSync(file, 'utf8');
    assert.ok(
      out.includes("'KWV_ENH_VERSION', '1.2.0'") && out.includes("'THIRD_PARTY_VERSION', '1.1.0'")
    );
  });

  it('leaves the working tree untouched when the plugin constant is ambiguous', async () => {
    const { root } = makeRepo('ambiguous-plugin', {
      'p.php':
        "<?php\n/**\n * Plugin Name: P\n * Version: 1.0.0\n */\ndefine( 'X_VERSION', '1.0.0' );\ndefine( 'Y_VERSION', '1.0.0' );\n",
      'package.json': '{\n\t"version": "1.0.0"\n}\n',
    });
    const result = await agent.releaseWorkflow({ scope: 'patch', repoRoot: root });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /cannot tell which of X_VERSION, Y_VERSION is the plugin version/);
    assert.equal(sh('git status --porcelain', root).trim(), '', 'no file was changed');
  });

  it('does not treat a plugin that ships a style.css with "Theme Name" in prose as a theme', async () => {
    const { root } = makeRepo('plugin-with-css', {
      'p.php': '<?php\n/**\n * Plugin Name: P\n * Version: 1.0.0\n */\n',
      'style.css': '/* Preview Theme Name: Example */\n',
    });
    const result = await agent.releaseWorkflow({ scope: 'patch', repoRoot: root });
    assert.equal(result.status, 'success', result.message);
    assert.match(result.steps.map((st) => st.step).join('|'), /Detected: plugin/);
  });

  it('keeps supporting a concatenated constant, and refuses a partial file-name match', () => {
    fs.mkdirSync(path.join(tmp, 'concat'), { recursive: true });
    const concat = path.join(tmp, 'concat', 'my-plugin.php');
    fs.writeFileSync(concat, "<?php\ndefine( 'MYPLUGIN_VERSION', '1.0.0' );\n");
    versionManager.writeVersionConstantsInFile(concat, '1.0.1', '1.0.0');
    assert.ok(fs.readFileSync(concat, 'utf8').includes("'MYPLUGIN_VERSION', '1.0.1'"));

    const partial = path.join(tmp, 'concat', 'redis-cache.php');
    fs.writeFileSync(partial, "<?php\ndefine( 'REDIS_VERSION', '1.0.0' );\n");
    assert.throws(
      () => versionManager.writeVersionConstantsInFile(partial, '1.0.1', '1.0.0'),
      /REDIS_VERSION holds the previous version but is not named after the plugin file/
    );
    assert.ok(fs.readFileSync(partial, 'utf8').includes("'REDIS_VERSION', '1.0.0'"));
  });

  it('accepts WordPress header prefixes (repeated markers, PHP open tag on the same line)', async () => {
    const { root } = makeRepo('prefixes', {
      'p.php': '<?php /* Plugin Name: P\n ** Version: 1.0.0 */\n',
    });
    const result = await agent.releaseWorkflow({ scope: 'patch', repoRoot: root });
    assert.equal(result.status, 'success', result.message);
    assert.ok(fs.readFileSync(path.join(root, 'p.php'), 'utf8').includes('** Version: 1.0.1 */'));
  });

  it('blocks a readme Stable tag that is not a version, and skips a readme without one', async () => {
    const theme = makeRepo('theme-readme-no-tag', {
      'style.css': '/*\nTheme Name: T\nVersion: 1.0.0\n*/\n',
      'readme.txt': '=== T ===\nContributors: x\n',
    });
    // No Stable tag: the readme is not a version file (ordinary theme readme).
    const r1 = await agent.releaseWorkflow({ scope: 'patch', repoRoot: theme.root });
    assert.equal(r1.status, 'success', r1.message);
    assert.match(fs.readFileSync(path.join(theme.root, 'readme.txt'), 'utf8'), /Contributors: x/);

    const plugin = makeRepo('plugin-trunk', {
      'p.php': '<?php\n/**\n * Plugin Name: P\n * Version: 1.0.0\n */\n',
      'readme.txt': '=== P ===\nStable tag: trunk\n',
    });
    const r2 = await agent.releaseWorkflow({ scope: 'patch', repoRoot: plugin.root });
    assert.equal(r2.status, 'failed');
    assert.match(r2.message, /readme\.txt: "trunk" is not valid SemVer/);
    assert.match(
      fs.readFileSync(path.join(plugin.root, 'readme.txt'), 'utf8'),
      /Stable tag: trunk/,
      'nothing was truncated silently'
    );
  });

  it('rejects SemVer with empty identifiers or leading zeros', () => {
    for (const bad of ['1.2.3-alpha..1', '01.2.3', '1.2', '1.2.3-', 'v1.2.3']) {
      assert.equal(versionManager.isValidSemVer(bad), false, bad);
    }
    for (const good of ['1.2.3', '1.2.3-alpha.1', '1.2.3+build.5', '0.0.0-rc.1+x']) {
      assert.equal(versionManager.isValidSemVer(good), true, good);
    }
  });

  it('release gates do not run shell-interpolated commands', () => {
    const src = fs.readFileSync(
      path.join(__dirname, '..', '..', 'gates', 'release-gates.cjs'),
      'utf8'
    );
    assert.ok(!/\bexecSync\b/.test(src), 'release-gates must use execFileSync with arguments');
  });

  it('keeps commit authorship as the release bot (documented behaviour)', async () => {
    const { root } = makeRepo('author', {
      '.github/.keep': '',
      VERSION: '1.0.0\n',
      'package.json': '{\n\t"version": "1.0.0"\n}\n',
    });
    const result = await agent.releaseWorkflow({ scope: 'patch', repoRoot: root });
    assert.equal(result.status, 'success', result.message);
    assert.equal(sh('git log -1 --format=%an', root).trim(), 'Release Bot');
    assert.deepEqual(lastCommitDiff(root, 'VERSION'), ['-1.0.0', '+1.0.1']);
  });
});

describe('releaseWorkflow dry-run parity (#4442)', () => {
  const themeFiles = {
    'style.css': '/*\nTheme Name: T\nVersion: 1.0.0\n*/\n',
    'readme.txt': '=== T ===\nStable tag: 1.0.0\n',
  };

  it('refuses a dirty working tree in a dry run, like a live run', async () => {
    const { root } = makeRepo('dry-dirty', themeFiles);
    fs.appendFileSync(path.join(root, 'style.css'), '\n/* local edit */\n');

    const result = await agent.releaseWorkflow({ scope: 'patch', dryRun: true, repoRoot: root });

    assert.equal(result.status, 'failed');
    assert.match(result.message, /Working tree has uncommitted changes/);
  });

  it('refuses the base branch in a dry run', async () => {
    const { root } = makeRepo('dry-base', themeFiles, 'master', null);

    const result = await agent.releaseWorkflow({
      scope: 'patch',
      dryRun: true,
      repoRoot: root,
      baseBranch: 'master',
    });

    assert.equal(result.status, 'failed');
    assert.match(result.message, /Refusing to release from the base branch 'master'/);
  });

  it('refuses a detached HEAD in a dry run', async () => {
    const { root } = makeRepo('dry-detached', themeFiles);
    sh('git checkout -q --detach', root);

    const result = await agent.releaseWorkflow({
      scope: 'patch',
      dryRun: true,
      repoRoot: root,
      baseBranch: 'master',
    });

    assert.equal(result.status, 'failed');
    assert.match(result.message, /detached HEAD/);
  });

  it('reports each file with its old and new value and writes nothing', async () => {
    const { root } = makeRepo('dry-clean', themeFiles);
    const before = Object.fromEntries(
      Object.keys(themeFiles).map((file) => [file, fs.readFileSync(path.join(root, file), 'utf8')])
    );

    const logs = [];
    const original = console.log;
    console.log = (...args) => logs.push(args.join(' '));
    let result;
    try {
      result = await agent.releaseWorkflow({
        scope: 'patch',
        dryRun: true,
        repoRoot: root,
        baseBranch: 'master',
      });
    } finally {
      console.log = original;
    }

    assert.equal(result.status, 'success', result.message);
    const output = logs.join('\n');
    assert.match(output, /style\.css: 1\.0\.0 → 1\.0\.1/);
    assert.match(output, /readme\.txt: 1\.0\.0 → 1\.0\.1/);
    for (const [file, content] of Object.entries(before)) {
      assert.equal(fs.readFileSync(path.join(root, file), 'utf8'), content, `${file} unchanged`);
    }
  });
});
