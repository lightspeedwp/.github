/**
 * Reproduction of GIT-3060 on the real KWV layouts.
 * Each test mirrors the theme (kwv-theme-2026) or plugin (kwv-enhancements) shape
 * reported on 2026-12-04, using a local bare remote and a stub `gh`.
 * Author: LightSpeed Team
 * Date: 2026-12-08
 * Related: agents/release-agent/release.agent.js, includes/repoDetector.cjs,
 *          includes/versionManager.cjs, includes/gitOps.cjs, includes/githubOps.cjs
 */
const { describe, it, before, after } = require('node:test');
const { strict: assert } = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');

const agent = require('../../release.agent.js');

const git = (args, cwd) => cp.execFileSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' });
const sh = (cmd, cwd) => cp.execSync(cmd, { cwd, stdio: 'pipe', encoding: 'utf8' });

let tmp;
let ghLog;
const originalPath = process.env.PATH;
const originalGitConfig = {
  global: process.env.GIT_CONFIG_GLOBAL,
  nosystem: process.env.GIT_CONFIG_NOSYSTEM,
};
const originalSim = { failPr: process.env.SIM_FAIL_PR };

before(() => {
  // Ignore a developer's core.hooksPath and other global Git settings.
  process.env.GIT_CONFIG_GLOBAL = os.devNull;
  process.env.GIT_CONFIG_NOSYSTEM = '1';
  delete process.env.SIM_FAIL_PR;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git3060-repro-'));
  fs.mkdirSync(path.join(tmp, 'bin'));
  ghLog = path.join(tmp, 'gh.log');
  // gh stub: reports the default branch, checks the PR target's branches, records pr create.
  fs.writeFileSync(
    path.join(tmp, 'bin', 'gh'),
    `#!/bin/sh
case "$1 $2" in
  "repo view")
    case "$*" in
      *nameWithOwner*) echo "lightspeedwp/example" ;;
      *) echo "$SIM_DEFAULT_BRANCH" ;;
    esac ;;
  "api repos/lightspeedwp/example/branches/"*)
    b=\${2##*/}
    git ls-remote --heads origin "refs/heads/$b" | grep -q . && echo "$b" || { echo "Not Found" >&2; exit 1; } ;;
  "pr create")
    [ -n "$SIM_FAIL_PR" ] && { echo "boom" >&2; exit 1; }
    branch=$(git rev-parse --abbrev-ref HEAD)
    remote_sha=$(git ls-remote --heads origin "$branch" | cut -f1)
    local_sha=$(git rev-parse HEAD)
    at_head=0
    [ -n "$remote_sha" ] && [ "$remote_sha" = "$local_sha" ] && at_head=1
    echo "pr-create base=$(echo "$*" | sed 's/.*--base \\([^ ]*\\).*/\\1/') remote_at_head=$at_head" >> "$GH_LOG"
    echo "https://github.com/lightspeedwp/example/pull/1" ;;
esac
`,
    { mode: 0o755 }
  );
  process.env.GH_LOG = ghLog;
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
  delete process.env.GH_LOG;
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** Create a repo with a bare origin on `branch`, then switch to a release branch. */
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

const read = (root, file) => fs.readFileSync(path.join(root, file), 'utf8');

describe('GIT-3060 reproduction on the KWV layouts', () => {
  it('bumps every theme target and keeps package.json tabs (kwv-theme-2026)', async () => {
    const { root } = makeRepo('kwv-theme-2026', {
      '.github/.keep': '',
      '.release-agent.json': '{\n  "versionFiles": ["VERSION", "package.json"]\n}\n',
      VERSION: '1.0.0\n',
      'style.css': '/*\nTheme Name: KWV 2026\nVersion: 1.0.0\n*/\n',
      'readme.txt': '=== KWV ===\nStable tag: 1.0.0\n',
      'package.json': '{\n\t"name": "kwv-theme",\n\t"version": "1.0.0"\n}\n',
    });
    const result = await agent.releaseWorkflow({ scope: 'minor', repoRoot: root });
    assert.equal(result.status, 'success', result.message);
    assert.match(result.steps.map((s) => s.step).join('|'), /Detected: theme/);
    assert.match(read(root, 'style.css'), /Version: 1\.1\.0/);
    assert.match(read(root, 'readme.txt'), /Stable tag: 1\.1\.0/);
    assert.match(read(root, 'package.json'), /"version": "1\.1\.0"/);
    assert.match(read(root, 'VERSION'), /1\.1\.0/);
    assert.ok(read(root, 'package.json').includes('\t"version"'), 'tabs preserved');
    assert.match(fs.readFileSync(ghLog, 'utf8'), /pr-create base=master remote_at_head=1/);
  });

  it('bumps the plugin header, readme and KWV_ENH_VERSION (kwv-enhancements)', async () => {
    const { root } = makeRepo('kwv-enhancements', {
      '.github/.keep': '',
      VERSION: '1.0.0\n',
      'kwv-enhancements.php':
        "<?php\n/**\n * Plugin Name: KWV Enhancements\n * Version: 1.0.0\n */\ndefine( 'KWV_ENH_VERSION', '1.0.0' );\n",
      'readme.txt': '=== KWV ===\nStable tag: 1.0.0\n',
      'package.json': '{\n\t"name": "kwv-enhancements",\n\t"version": "1.0.0"\n}\n',
    });
    const result = await agent.releaseWorkflow({ scope: 'minor', repoRoot: root });
    assert.equal(result.status, 'success', result.message);
    assert.match(result.steps.map((s) => s.step).join('|'), /Detected: plugin/);
    assert.match(read(root, 'kwv-enhancements.php'), /Version: 1\.1\.0/);
    assert.match(read(root, 'kwv-enhancements.php'), /'KWV_ENH_VERSION', '1\.1\.0'/);
    assert.match(read(root, 'readme.txt'), /Stable tag: 1\.1\.0/);
  });

  it('names package.json and the expected format for an invalid version', async () => {
    const { root } = makeRepo('bad-version', {
      '.github/.keep': '',
      '.release-agent.json': '{\n  "versionFiles": ["package.json"]\n}\n',
      'style.css': '/*\nTheme Name: T\nVersion: 1.0.0\n*/\n',
      'package.json': '{\n  "version": "1.0"\n}\n',
    });
    const result = await agent.releaseWorkflow({ scope: 'patch', repoRoot: root });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /package\.json: "1\.0" is not valid SemVer/);
    assert.match(result.message, /MAJOR\.MINOR\.PATCH/);
  });

  it('names package.json when the version field is missing', async () => {
    const { root } = makeRepo('missing-version', {
      '.github/.keep': '',
      '.release-agent.json': '{\n  "versionFiles": ["package.json"]\n}\n',
      'kwv-enhancements.php': '<?php\n/**\n * Plugin Name: P\n * Version: 1.0.0\n */\n',
      'package.json': '{\n  "name": "p"\n}\n',
    });
    const result = await agent.releaseWorkflow({ scope: 'patch', repoRoot: root });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /package\.json: no version found/);
  });

  it('pushes the bump commit before opening the PR', async () => {
    fs.rmSync(ghLog, { force: true });
    const { root } = makeRepo('push-order', {
      '.github/.keep': '',
      VERSION: '1.0.0\n',
      'package.json': '{\n\t"version": "1.0.0"\n}\n',
    });
    const result = await agent.releaseWorkflow({ scope: 'patch', repoRoot: root });
    assert.equal(result.status, 'success', result.message);
    assert.match(fs.readFileSync(ghLog, 'utf8'), /remote_at_head=1/);
  });
});
