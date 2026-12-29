/**
 * Tests for Phase 2 release execution (#4195): merge, tag and release.
 * Uses real git repositories, a local bare remote and a stub `gh`.
 * Author: LightSpeed Team
 * Date: 2026-12-09
 * Related: agents/release-agent/release.agent.js, includes/githubOps.cjs, includes/gitOps.cjs
 */
const { describe, it, before, after } = require('node:test');
const { strict: assert } = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');

const agent = require('../../release.agent.js');

const git = (args, cwd) =>
  cp.execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const MERGED_PR = {
  number: 10,
  title: 'chore: Release v1.1.0',
  state: 'MERGED',
  mergedAt: '2026-12-04T10:00:00Z',
  mergeCommit: { oid: '__MERGE__' },
  headRefOid: 'abc',
  headRefName: 'release/1.1.0',
  baseRefName: 'develop',
  headRepository: { nameWithOwner: 'x/y' },
  url: 'https://github.com/x/y/pull/10',
  statusCheckRollup: [
    { __typename: 'CheckRun', name: 'tests', status: 'COMPLETED', conclusion: 'SUCCESS' },
  ],
};

let tmp;
let ghLog;
const originalPath = process.env.PATH;
let savedXdg;
// Git 2.30/2.31 read $HOME/.gitconfig (GIT_CONFIG_GLOBAL arrived in 2.32).
let savedHome;
const originalGitConfig = {
  global: process.env.GIT_CONFIG_GLOBAL,
  nosystem: process.env.GIT_CONFIG_NOSYSTEM,
  attrs: process.env.GIT_ATTR_NOSYSTEM,
};
const savedCommandConfig = {};
const STUB_ENV = [
  'GH_PR_JSON',
  'GH_PR_10_JSON',
  'GH_PR_LIST',
  'GH_MERGE_FAIL',
  'GH_MERGE_UNMERGED',
  'GH_RELEASE_EXISTS',
  'GH_RELEASE_PRERELEASE',
  'GH_RELEASE_DRAFT',
  'GH_RELEASE_DRAFT_READS',
  'GH_RELEASES_JSON',
  'GH_REPO_URL',
  'GH_HOST',
  'GH_LATEST_RELEASE',
  'GH_CHECK_RUNS_JSON',
  'GH_SUITE_PENDING',
  'GH_SUITE_AFTER_RUNS',
  'GH_STATUS_JSON',
  'GH_DEFAULT_BRANCH',
  'BARE',
  'WORK',
  'GH_PRODUCTION',
  'GH_PRODUCTION_MERGE',
  'GH_PRODUCTION_PR_STATE',
  'GH_PRODUCTION_PR_DRAFT',
  'GH_INTEGRATION',
  'GH_PHASE1_MERGE',
  'GH_REPO',
  'GH_PR_CREATE_URL',
  'GH_RED_CI_SHA',
  'GH_DELETE_BRANCH_ON_MERGE',
  'GH_BRANCH_PROTECTED',
  'GH_PROTECTION_ALLOW_DELETIONS',
  'GH_PROTECTION_OMIT_ALLOW_DELETIONS',
  'GH_PROTECTION_ERROR',
  'GH_PROTECTION_LINEAR',
  'GH_RULES_UNAVAILABLE',
  'GH_ALLOW_MERGE_COMMIT',
  'GH_PULLS_OPEN',
  'GH_PULLS_MERGED',
  'GH_PULLS_CREATED',
  'GH_MERGE_QUEUE_RULES',
  'GH_PR_COMMITS_JSON',
  'GH_LATEST_ERROR',
];
const originalStubEnv = {};

/** Run fn with temporary environment variables, restoring them afterwards. */
async function withEnv(vars, fn) {
  const saved = {};
  for (const [key, value] of Object.entries(vars)) {
    saved[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await fn();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const ghCalls = () => (fs.existsSync(ghLog) ? fs.readFileSync(ghLog, 'utf8') : '');
const resetGhLog = () => {
  fs.rmSync(ghLog, { force: true });
  fs.rmSync(`${ghLog}.notes`, { force: true });
  fs.rmSync(`${ghLog}.notespath`, { force: true });
  fs.rmSync(`${ghLog}.published`, { force: true });
  fs.rmSync(`${ghLog}.merged`, { force: true });
  fs.rmSync(`${ghLog}.merge-sha`, { force: true });
  fs.rmSync(`${ghLog}.release-reads`, { force: true });
  fs.rmSync(`${ghLog}.prerelease`, { force: true });
  fs.rmSync(`${ghLog}.runs-read`, { force: true });
};

/**
 * Create a repository with a bare origin: main at v1.0.0, develop at the release
 * version. Optionally add a commit to main (drift) or a huge changelog section.
 */
function makeReleaseRepo(name, options = {}) {
  const { version = '1.1.0', drift = false, items = 1, productionBranch = 'main' } = options;
  const root = path.join(tmp, name);
  const bare = path.join(tmp, `${name}.git`);
  fs.mkdirSync(root);
  git(['init', '-q', '--template=', '--bare', '-b', 'main', bare]);
  git(['init', '-q', '--template=', '-b', 'main', root]);
  git(['config', 'user.email', 't@example.com'], root);
  git(['config', 'user.name', 'T'], root);
  git(['config', 'commit.gpgsign', 'false'], root);

  fs.writeFileSync(path.join(root, 'VERSION'), '1.0.0\n');
  fs.writeFileSync(
    path.join(root, 'CHANGELOG.md'),
    '# Changelog\n\n## [1.0.0] - 2026-08-24\n\n### Added\n\n- First release.\n'
  );
  fs.writeFileSync(path.join(root, 'README.md'), '# release fixture\n');
  git(['add', '-A'], root);
  git(['commit', '-qm', 'chore: initial release'], root);
  git(['tag', '-a', 'v1.0.0', '-m', 'v1.0.0'], root);
  git(['remote', 'add', 'origin', bare], root);
  git(['push', '-q', 'origin', 'main', '--tags'], root);
  if (productionBranch !== 'main') {
    git(['push', '-q', 'origin', `main:${productionBranch}`], root);
  }

  git(['checkout', '-q', '-b', 'develop'], root);
  fs.writeFileSync(path.join(root, 'VERSION'), `${version}\n`);
  const changelogItems = Array.from(
    { length: items },
    (_, index) => `- Item ${index} ${'detail '.repeat(20)}`
  );
  fs.appendFileSync(
    path.join(root, 'CHANGELOG.md'),
    `\n## [${version}] - 2026-12-04\n\n### Added\n\n${changelogItems.join('\n')}\n\n### Fixed\n\n- One fix.\n`
  );
  git(['add', '-A'], root);
  git(['commit', '-qm', `chore: release ${version}`], root);
  git(['push', '-q', 'origin', 'develop'], root);
  // The Phase 1 PR was merged at this develop head; later work builds on it.
  process.env.GH_PHASE1_MERGE = git(['rev-parse', 'develop'], root);

  if (drift) {
    git(['checkout', '-q', 'main'], root);
    fs.writeFileSync(path.join(root, 'hotfix.txt'), 'production only\n');
    git(['add', '-A'], root);
    git(['commit', '-qm', 'fix: production hotfix'], root);
    git(['push', '-q', 'origin', 'main'], root);
    git(['checkout', '-q', 'develop'], root);
  }

  process.env.BARE = bare;
  process.env.WORK = root;
  process.env.GH_PRODUCTION = productionBranch;
  process.env.GH_INTEGRATION = 'develop';
  return { root, bare };
}

describe('releasePhase2', () => {
  // Shared by `after` and by a failed setup: a runner can skip `after` when
  // `before` throws, and the fixture directory would stay on disk. Every step
  // tolerates setup that failed before allocating that resource.
  const cleanupFixture = () => {
    process.env.PATH = originalPath;
    delete process.env.GH_LOG;
    for (const key of STUB_ENV) {
      if (originalStubEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalStubEnv[key];
    }
    if (originalGitConfig.global === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = originalGitConfig.global;
    if (originalGitConfig.nosystem === undefined) delete process.env.GIT_CONFIG_NOSYSTEM;
    else process.env.GIT_CONFIG_NOSYSTEM = originalGitConfig.nosystem;
    if (originalGitConfig.attrs === undefined) delete process.env.GIT_ATTR_NOSYSTEM;
    else process.env.GIT_ATTR_NOSYSTEM = originalGitConfig.attrs;
    if (savedXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = savedXdg;
    if (savedHome === undefined) delete process.env.HOME;
    else process.env.HOME = savedHome;
    for (const [key, value] of Object.entries(savedCommandConfig)) {
      process.env[key] = value;
    }
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  };

  const setupFixture = () => {
    // Isolate the stub from environment variables inherited from the parent process.
    for (const key of STUB_ENV) {
      originalStubEnv[key] = process.env[key];
      delete process.env[key];
    }
    // Clear the WHOLE GIT_* namespace first: an inherited variable (GIT_DIR,
    // GIT_CONFIG_COUNT, GIT_TEMPLATE_DIR, ...) redirects the fixture's git despite
    // its cwd. Then pin global/system config to nothing.
    for (const key of Object.keys(process.env)) {
      if (key.startsWith('GIT_')) {
        savedCommandConfig[key] = process.env[key];
        delete process.env[key];
      }
    }
    process.env.GIT_CONFIG_GLOBAL = os.devNull;
    process.env.GIT_CONFIG_NOSYSTEM = '1';
    // System attributes are not Git config: a build machine could force an
    // encoding on VERSION and make `git add` fail before Phase 2 runs.
    process.env.GIT_ATTR_NOSYSTEM = '1';
    // A relative TMPDIR would make every fixture path relative to the test
    // process, not to the git children that run in the fixture.
    tmp = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), 'release-phase2-'));
    // The default ignore file lives under XDG_CONFIG_HOME/git/ignore: point it
    // at an empty directory so a user's ignore patterns cannot hide VERSION.
    process.env.XDG_CONFIG_HOME = path.join(tmp, 'xdg-empty');
    fs.mkdirSync(process.env.XDG_CONFIG_HOME);
    // An empty HOME: a user .gitconfig (hooks, signing) cannot reach the fixture.
    process.env.HOME = path.join(tmp, 'home');
    fs.mkdirSync(process.env.HOME);
    fs.mkdirSync(path.join(tmp, 'bin'));
    ghLog = path.join(tmp, 'gh.log');
    process.env.GH_LOG = ghLog;
    fs.writeFileSync(
      path.join(tmp, 'bin', 'gh'),
      `#!/bin/sh
  log() { echo "$*" >> "$GH_LOG"; }
  merge_sha() { if [ -n "$GH_PRODUCTION_MERGE" ]; then echo "$GH_PRODUCTION_MERGE"; else git --git-dir="$BARE" rev-parse "$GH_PRODUCTION" 2>/dev/null || echo abc; fi; }
  case "$1 $2" in
    "pr view")
      log "$*"
      if [ "$3" = "10" ] && [ -n "$GH_PR_10_JSON" ]; then printf '%s\\n' "$GH_PR_10_JSON"; elif [ -n "$GH_PR_JSON" ]; then printf '%s\\n' "$GH_PR_JSON"; else
        if [ "$3" = "10" ]; then target=\${GH_PHASE1_MERGE:-$(git --git-dir="$BARE" rev-parse "$GH_INTEGRATION")}; else target=$(merge_sha); fi
        json=$(printf '%s\\n' '${JSON.stringify(MERGED_PR)}' | sed "s/__MERGE__/$target/")
        if [ "$3" != "10" ]; then
          json=$(printf '%s' "$json" | sed 's/"baseRefName":"develop"/"baseRefName":"'"$GH_PRODUCTION"'"/; s|"headRefName":"release/1.1.0"|"headRefName":"develop"|')
        fi
        if [ "$3" != "10" ]; then
          if [ -n "$GH_PRODUCTION_PR_STATE" ]; then
            # An explicit fixture state; MERGED keeps the seeded merge commit.
            if [ "$GH_PRODUCTION_PR_STATE" != "MERGED" ]; then
              json=$(printf '%s' "$json" | sed 's/"state":"MERGED"/"state":"'"$GH_PRODUCTION_PR_STATE"'"/; s/"mergedAt":"[^"]*"/"mergedAt":null/; s/"mergeCommit":{"oid":"[^"]*"}/"mergeCommit":null/')
            fi
          elif [ -f "$GH_LOG.merge-sha" ] && [ "$(cut -d' ' -f1 "$GH_LOG.merge-sha")" = "$3" ]; then
            # Only a landed merge reports MERGED, at the commit it created, for
            # the PR that was merged.
            sha=$(cut -d' ' -f2 "$GH_LOG.merge-sha")
            json=$(printf '%s' "$json" | sed 's/"mergeCommit":{"oid":"[^"]*"}/"mergeCommit":{"oid":"'"$sha"'"}/')
          else
            # Not merged yet: an OPEN PR the agent may merge.
            json=$(printf '%s' "$json" | sed 's/"state":"MERGED"/"state":"OPEN"/; s/"mergedAt":"[^"]*"/"mergedAt":null/; s/"mergeCommit":{"oid":"[^"]*"}/"mergeCommit":null/')
          fi
        fi
        if [ "$3" != "10" ] && [ -n "$GH_PRODUCTION_PR_DRAFT" ]; then
          json=$(printf '%s' "$json" | sed 's/"url":/"isDraft":true,"url":/')
        fi
        if [ -n "$GH_REPO" ]; then
          # The CLI resolves GH_REPO: the stub's PRs are in that repository.
          slug=$(printf '%s' "$GH_REPO" | awk -F/ '{print (NF==3 ? $2"/"$3 : $1"/"$2)}')
          json=$(printf '%s' "$json" | sed 's|"nameWithOwner":"x/y"|"nameWithOwner":"'"$slug"'"|')
        fi
        if [ "$3" != "10" ] && [ -n "$3" ]; then
          json=$(printf '%s' "$json" | sed 's/"number":10/"number":'"$3"'/')
        fi
        if [ -n "$GH_MERGE_UNMERGED" ] && [ -f "$GH_LOG.merged" ]; then
          json=$(printf '%s' "$json" | sed 's/"state":"MERGED"/"state":"OPEN"/; s/"mergedAt":"[^"]*"/"mergedAt":null/; s/"mergeCommit":{"oid":"[^"]*"}/"mergeCommit":null/')
        fi
        printf '%s\\n' "$json"
      fi ;;
    "pr list")
      log "$*"; printf '%s\\n' "\${GH_PR_LIST:-[]}" ;;
    "api repos/x/y/pulls/"*"/commits"* | "api repos/{owner}/{repo}/pulls/"*"/commits"*)
      if [ -n "$GH_PR_COMMITS_JSON" ]; then printf '%s\n' "$GH_PR_COMMITS_JSON"; else
        # The PR's own commit record, not the live tip: develop may have advanced.
        printf '[{"sha":"%s","commit":{"message":"release","author":{"email":"r@example.com","date":"2026-01-01T00:00:00Z"}}}]\n' "$(git --git-dir="$BARE" rev-parse "\${GH_PHASE1_MERGE:-$GH_INTEGRATION}")"
      fi ;;
    "api repos/x/y/pulls"* | "api repos/{owner}/{repo}/pulls"*)
      log "$*"
      case "$*" in
        *state=open*) printf '%s\n' "\${GH_PULLS_OPEN:-[]}" ;;
        *state=closed*) printf '%s\n' "\${GH_PULLS_MERGED:-[]}" ;;
        *) printf '%s\n' "\${GH_PULLS_CREATED:-[]}" ;;
      esac ;;
    "api repos/x/y/rules/branches/"* | "api repos/{owner}/{repo}/rules/branches/"*)
      if [ -n "$GH_RULES_UNAVAILABLE" ]; then echo "gh: Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)" >&2; exit 1; fi
      printf '%s\n' "\${GH_MERGE_QUEUE_RULES:-[]}" ;;
    "release list")
      log "$*"
      fields=$(echo "$*" | sed 's/.*--json //; s/ .*//')
      case ",$fields," in
        *,url,*) echo "unknown JSON field: url" >&2; exit 1 ;;
      esac
      echo '[]' ;;
    "pr create")
      log "$*"; echo "\${GH_PR_CREATE_URL:-https://github.com/x/y/pull/11}" ;;
    "pr merge")
      log "$*"
      if [ -n "$GH_MERGE_FAIL" ]; then echo "boom from gh merge" >&2; exit 1; fi
      if [ "$5" = "--match-head-commit" ] && [ "$6" != "$(git --git-dir="$BARE" rev-parse "$GH_INTEGRATION")" ]; then
        echo "match-head-commit mismatch: $6" >&2; exit 1
      fi
      if [ -n "$GH_MERGE_UNMERGED" ]; then
        # A queued merge returns success before the merge lands.
        touch "$GH_LOG.merged"; echo queued; exit 0
      fi
      base=$(git --git-dir="$BARE" rev-parse "$GH_PRODUCTION")
      head=$(git --git-dir="$BARE" rev-parse "$GH_INTEGRATION")
      tree=$(git --git-dir="$BARE" rev-parse "$head^{tree}")
      if [ "$base" = "$head" ]; then
        # Identical heads: git records a no-op merge with one parent.
        sha=$(GIT_AUTHOR_NAME=T GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=T GIT_COMMITTER_EMAIL=t@example.com git --git-dir="$BARE" commit-tree "$tree" -p "$base" -m "Merge pull request #11") || exit 1
      else
        sha=$(GIT_AUTHOR_NAME=T GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=T GIT_COMMITTER_EMAIL=t@example.com git --git-dir="$BARE" commit-tree "$tree" -p "$base" -p "$head" -m "Merge pull request #11") || exit 1
      fi
      git --git-dir="$BARE" update-ref "refs/heads/$GH_PRODUCTION" "$sha" || exit 1
      echo "$3 $sha" > "$GH_LOG.merge-sha"
      case "$*" in *--delete-branch*) git --git-dir="$BARE" update-ref -d "refs/heads/$GH_INTEGRATION" ;; esac
      echo merged ;;
    "release view")
      log "$*"
      case "$3" in
        ""|--json)
          # No tag: the Latest release query. Reject fields the real CLI lacks.
          case ",$4," in *,isLatest,*) echo "unknown JSON field: isLatest" >&2; exit 1 ;; esac
          if [ -n "$GH_LATEST_ERROR" ]; then echo "boom from latest" >&2; exit 1; fi
          if [ -n "$GH_LATEST_RELEASE" ]; then
            echo '{"tagName":"'"$GH_LATEST_RELEASE"'","isLatest":true}'
          elif [ -n "$GH_RELEASE_EXISTS" ]; then
            echo '{"tagName":"v1.1.0","isLatest":true}'
          else echo "release not found" >&2; exit 1; fi ;;
        *)
          if [ -n "$GH_RELEASE_EXISTS" ] && [ "$3" = "v1.1.0" ]; then
            reads=$(cat "$GH_LOG.release-reads" 2>/dev/null || echo 0)
            reads=$((reads + 1))
            echo "$reads" > "$GH_LOG.release-reads"
            # The flag is seeded and only changed by an edit that names it, so a
            # verification read can tell the correct edit from a missing flag.
            pre=$(cat "$GH_LOG.prerelease" 2>/dev/null || echo "\${GH_RELEASE_PRERELEASE:-false}")
            if [ -n "$GH_RELEASE_DRAFT" ] && [ ! -f "$GH_LOG.published" ] && { [ -z "$GH_RELEASE_DRAFT_READS" ] || [ "$reads" -le "$GH_RELEASE_DRAFT_READS" ]; }; then
              echo '{"tagName":"v1.1.0","name":"v1.1.0","url":"https://github.com/x/y/releases/tag/v1.1.0","isDraft":true,"isPrerelease":'"$pre"'}'
            else
              echo '{"tagName":"v1.1.0","name":"v1.1.0","url":"https://github.com/x/y/releases/tag/v1.1.0","isDraft":false,"isPrerelease":'"$pre"'}'
            fi
          else echo "release not found" >&2; exit 1; fi ;;
      esac ;;
    "release edit")
      log "$*"
      case "$*" in
        *--prerelease=false*) echo false > "$GH_LOG.prerelease" ;;
        *--prerelease*) echo true > "$GH_LOG.prerelease" ;;
      esac
      if [ "$5" = "--notes-file" ]; then cp "$6" "$GH_LOG.notes"; fi
      touch "$GH_LOG.published"; echo "https://github.com/x/y/releases/tag/v1.1.0" ;;
    "release create")
      log "release create $*"
      if [ "$6" = "--notes-file" ]; then printf '%s' "$7" > "$GH_LOG.notespath"; cp "$7" "$GH_LOG.notes"; fi
      echo "https://github.com/x/y/releases/tag/$3" ;;
    "repo view")
      case "$*" in *nameWithOwner*) if [ -n "$GH_REPO" ]; then printf '%s' "$GH_REPO" | awk -F/ '{print (NF==3 ? $2"/"$3 : $1"/"$2)}'; else echo "x/y"; fi ;; *url*) echo "\${GH_REPO_URL:-https://github.com/x/y}" ;; *) echo "\${GH_DEFAULT_BRANCH:-main}" ;; esac ;;
    "api repos/x/y" | "api repos/{owner}/{repo}")
      if [ "\${GH_ALLOW_MERGE_COMMIT:-true}" = omit ]; then
        echo '{"delete_branch_on_merge":'"\${GH_DELETE_BRANCH_ON_MERGE:-false}"'}'
      else
        echo '{"delete_branch_on_merge":'"\${GH_DELETE_BRANCH_ON_MERGE:-false}"',"allow_merge_commit":'"\${GH_ALLOW_MERGE_COMMIT:-true}"'}'
      fi ;;
    "api repos/"*"/branches/"*)
      case "$2" in
        */protection) if [ -n "$GH_PROTECTION_ERROR" ]; then echo "gh: $GH_PROTECTION_ERROR at $*" >&2; exit 1; elif [ -n "$GH_PROTECTION_OMIT_ALLOW_DELETIONS" ]; then echo '{}' ; else echo '{"allow_deletions":{"enabled":'"\${GH_PROTECTION_ALLOW_DELETIONS:-false}"'},"required_linear_history":{"enabled":'"\${GH_PROTECTION_LINEAR:-false}"'}}' ; fi ;;
        *) if [ "$3" = "-q" ]; then echo "\${2##*/}"; else echo '{"name":"'"\${2##*/}"'","protected":'"\${GH_BRANCH_PROTECTED:-true}"'}' ; fi ;;
      esac ;;
    "api repos/x/y/releases" | "api repos/{owner}/{repo}/releases")
      printf '%s\n' "\${GH_RELEASES_JSON:-[]}" ;;
    "api repos/x/y/commits/"* | "api repos/{owner}/{repo}/commits/"*)
      case "$*" in
        *check-runs*) log "$*"; if [ -n "$GH_SUITE_AFTER_RUNS" ]; then touch "$GH_LOG.runs-read"; fi; if [ -n "$GH_RED_CI_SHA" ] && echo "$*" | grep -q "$GH_RED_CI_SHA"; then echo '{"check_runs":[{"name":"tests","status":"COMPLETED","conclusion":"FAILURE"}]}'; elif [ -n "$GH_CHECK_RUNS_JSON" ]; then printf '%s\\n' "$GH_CHECK_RUNS_JSON"; else echo '{"check_runs":[{"name":"tests","status":"COMPLETED","conclusion":"SUCCESS"}]}'; fi ;;
        *check-suites*) if [ -n "$GH_SUITE_PENDING" ]; then echo '{"check_suites":[{"id":'"$GH_SUITE_PENDING"' ,"status":"QUEUED"}]}'; elif [ -n "$GH_SUITE_AFTER_RUNS" ]; then if [ -f "$GH_LOG.runs-read" ]; then echo '{"check_suites":[{"id":11,"status":"COMPLETED"}]}'; else echo '{"check_suites":[{"id":11,"status":"QUEUED"}]}'; fi; else echo '{"check_suites":[]}'; fi ;;
        *status*) if [ -n "$GH_STATUS_JSON" ]; then printf '%s\\n' "$GH_STATUS_JSON"; else echo '{"statuses":[]}'; fi ;;
      esac ;;
  esac
  `,
      { mode: 0o755 }
    );
    process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${originalPath}`;
    // The stub is first on PATH, so an executable stub always wins over a real
    // gh. If it cannot run (a noexec TMPDIR), gh lookup could fall through to
    // that real CLI: fail explicitly instead of testing something else.
    try {
      cp.execFileSync(path.join(tmp, 'bin', 'gh'), ['--version'], { stdio: 'ignore' });
    } catch (error) {
      const message =
        `The gh stub in ${tmp} cannot run (is TMPDIR mounted noexec?): ${error.message}; ` +
        'the release tests need an executable temporary directory.';
      throw new Error(message, { cause: error });
    }
  };

  before(() => {
    // Captured before anything changes, so a failed setup restores it.
    savedXdg = process.env.XDG_CONFIG_HOME;
    savedHome = process.env.HOME;
    try {
      setupFixture();
    } catch (error) {
      // A runner can skip `after` when `before` throws.
      cleanupFixture();
      throw error;
    }
  });

  after(cleanupFixture);
  it('keeps the spawn reason when gh cannot start', async () => {
    const githubOps = require('../githubOps.cjs');
    // A PATH without gh: the child never starts, so there is no stderr.
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'empty-bin-'));
    try {
      await withEnv({ PATH: empty }, async () => {
        assert.throws(() => githubOps.getLatestRelease(), /ENOENT/);
      });
    } finally {
      fs.rmSync(empty, { recursive: true, force: true });
    }
  });

  it('refuses a symbolic fetch destination', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('symref-destination');
    // The destination is an alias: git would follow it and advance the target.
    git(['symbolic-ref', 'refs/remotes/origin/develop', 'refs/remotes/upstream/develop'], root);
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /symbolic ref/);
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('stops before production when the Latest lookup fails', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('latest-lookup-fails');
    await withEnv({ GH_LATEST_ERROR: '1' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /Could not read the latest release/);
    });
    // The read-only preflight failed: nothing was merged or tagged.
    assert.doesNotMatch(ghCalls(), /pr merge/);
    assert.equal(git(['tag', '--list', 'v1.1.0'], root), '');
  });

  it('merges with a merge commit, keeps develop, tags production and publishes a release', async () => {
    resetGhLog();
    const { root, bare } = makeReleaseRepo('happy');
    const expectedIntegration = git(['rev-parse', 'origin/develop'], root);
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });

    assert.equal(result.status, 'success', result.message);
    const log = ghCalls();
    assert.match(log, /pr create .*--base main .*--head develop/);
    assert.match(log, /pr merge 11 --merge/);
    assert.match(log, new RegExp(`--match-head-commit ${expectedIntegration}`));
    assert.doesNotMatch(log, /--delete-branch/);
    assert.match(log, /release create v1\.1\.0 /);
    assert.match(log, /--verify-tag(?:\s|$)/);
    // A normal release is public and its URL reaches the result.
    assert.doesNotMatch(log, /--draft/);
    assert.equal(result.release.url, 'https://github.com/x/y/releases/tag/v1.1.0');

    // Annotated tag on the production merge commit, integration branch kept.
    assert.equal(git(['cat-file', '-t', 'v1.1.0'], root), 'tag');
    const tagged = git(['rev-parse', 'v1.1.0^{commit}'], root);
    assert.equal(tagged, git(['rev-parse', 'origin/main'], root));
    assert.equal(result.tag.object, git(['rev-parse', 'v1.1.0'], root));
    // A real merge commit: two parents, and not the integration head itself.
    assert.equal(git(['rev-list', '--parents', '-n', '1', tagged], root).split(' ').length, 3);
    assert.notEqual(tagged, git(['rev-parse', 'origin/develop'], root));
    assert.match(git(['branch', '--list', 'develop'], root), /develop/);
    // The remote integration branch is still at the promoted revision.
    assert.equal(git(['--git-dir', bare, 'rev-parse', 'develop'], root), expectedIntegration);

    // Release notes come from the changelog section plus a compare link.
    assert.match(result.releaseNotes.body, /^- Item 0/m);
    assert.match(result.releaseNotes.body, /One fix\./);
    assert.match(
      result.releaseNotes.body,
      /compare\/refs\/tags\/v1\.0\.0\.\.\.refs\/tags\/v1\.1\.0/
    );
    assert.equal(result.releaseNotes.condensed, false);
  });

  it('refuses a pull request number that gh could read as an option', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('pr-number-option');
    const result = await agent.releasePhase2({
      repoRoot: root,
      prNumber: '--repo=other/repo',
    });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /prNumber must be a positive pull request number/);
    assert.equal(ghCalls(), '');
  });

  it('refuses a remote name that git could read as an option', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('remote-option');
    const result = await agent.releasePhase2({
      repoRoot: root,
      prNumber: 10,
      remote: '--upload-pack=/tmp/fake.sh',
    });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /Invalid remote name/);
  });

  it('refuses when the Phase 1 PR is not merged', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('unmerged');
    const openPr = { ...MERGED_PR, state: 'OPEN', mergedAt: null };
    await withEnv({ GH_PR_JSON: JSON.stringify(openPr) }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10 });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /not merged/);
    });
    assert.doesNotMatch(ghCalls(), /pr merge/);
    assert.equal(git(['tag', '--list', 'v1.1.0'], root), '');
  });

  it('refuses when CI on the integration head is red', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('red-ci');
    const redChecks = JSON.stringify({
      check_runs: [{ name: 'tests', status: 'COMPLETED', conclusion: 'FAILURE' }],
    });
    await withEnv({ GH_CHECK_RUNS_JSON: redChecks }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10 });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /CI is red on the integration head: tests/);
    });
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('ignores a superseded failing check run for the same name', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('stale-check-run');
    // The check-runs endpoint returns every historical run for the commit: an
    // old failure must not outvote the newest success for the same check.
    const runs = JSON.stringify({
      check_runs: [
        { id: 1, name: 'tests', status: 'COMPLETED', conclusion: 'FAILURE' },
        { id: 2, name: 'tests', status: 'COMPLETED', conclusion: 'SUCCESS' },
      ],
    });
    await withEnv({ GH_CHECK_RUNS_JSON: runs }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10 });
      assert.equal(result.status, 'success', result.message);
    });
  });

  it('keeps a failing run from another app under a shared check name', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('shared-check-name');
    // Two apps publish "tests": the newer success must not hide the other
    // app's failure.
    const runs = JSON.stringify({
      check_runs: [
        {
          id: 2,
          name: 'tests',
          status: 'COMPLETED',
          conclusion: 'SUCCESS',
          app: 'other',
        },
        { id: 1, name: 'tests', status: 'COMPLETED', conclusion: 'FAILURE', app: 'ci' },
      ],
    });
    await withEnv({ GH_CHECK_RUNS_JSON: runs }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10 });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /CI is red on the integration head: tests/);
    });
  });

  it('keeps a failing run from another workflow under a shared check name', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('shared-workflow-check-name');
    // One app, one check name, two workflows (one check suite each): the higher
    // id is not a re-run, so it must not hide the other workflow's failure.
    const runs = JSON.stringify({
      check_runs: [
        {
          id: 2,
          name: 'tests',
          status: 'COMPLETED',
          conclusion: 'SUCCESS',
          app: 'github-actions',
          suite: 11,
        },
        {
          id: 1,
          name: 'tests',
          status: 'COMPLETED',
          conclusion: 'FAILURE',
          app: 'github-actions',
          suite: 22,
        },
      ],
    });
    await withEnv({ GH_CHECK_RUNS_JSON: runs }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10 });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /CI is red on the integration head: tests/);
    });
  });

  it('lets a re-run in the same suite supersede its failure', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('rerun-same-suite');
    // A re-run stays in the check suite: the newest attempt is the check.
    const runs = JSON.stringify({
      check_runs: [
        {
          id: 1,
          name: 'tests',
          status: 'COMPLETED',
          conclusion: 'FAILURE',
          app: 'github-actions',
          suite: 11,
        },
        {
          id: 2,
          name: 'tests',
          status: 'COMPLETED',
          conclusion: 'SUCCESS',
          app: 'github-actions',
          suite: 11,
        },
      ],
    });
    await withEnv({ GH_CHECK_RUNS_JSON: runs }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10 });
      assert.equal(result.status, 'success', result.message);
    });
  });

  it('blocks while a rerequested check suite is queued', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('suite-queued');
    // The run still says success, but its suite was rerequested and is queued:
    // the old conclusion is not evidence that the check passed.
    const runs = JSON.stringify({
      check_runs: [
        {
          id: 2,
          name: 'tests',
          status: 'COMPLETED',
          conclusion: 'SUCCESS',
          app: 'github-actions',
          suite: 11,
        },
      ],
    });
    await withEnv({ GH_CHECK_RUNS_JSON: runs, GH_SUITE_PENDING: '11' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10 });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /CI is still running on the integration head: tests/);
    });
  });

  it('blocks when a rerequested suite was queued before the check runs were read', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('suite-rerequested-during-read');
    // A rerun is requested before the run list is read; the suite finishes
    // before the (later) suite read. The run list still carries the previous
    // success, so only the earlier suite state proves the check is pending.
    const runs = JSON.stringify({
      check_runs: [
        {
          id: 2,
          name: 'tests',
          status: 'COMPLETED',
          conclusion: 'SUCCESS',
          app: 'github-actions',
          suite: 11,
        },
      ],
    });
    await withEnv({ GH_CHECK_RUNS_JSON: runs, GH_SUITE_AFTER_RUNS: '1' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10 });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /CI is still running on the integration head: tests/);
    });
  });

  it('refuses when the integration head has no CI results', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('no-ci');
    await withEnv({ GH_CHECK_RUNS_JSON: '{"check_runs":[]}' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10 });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /No CI results/);
    });
  });

  it('refuses when a legacy status on the integration head is failing', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('bad-status');
    const statuses = JSON.stringify({ statuses: [{ context: 'legacy', state: 'FAILURE' }] });
    await withEnv({ GH_STATUS_JSON: statuses }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10 });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /CI is red on the integration head: legacy/);
    });
  });

  it('refuses when an expected release check is missing on the integration head', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('missing-expected-check');
    // The release PR reported "tests", but the integration head only has "lint".
    const onlyLint = JSON.stringify({
      check_runs: [{ name: 'lint', status: 'COMPLETED', conclusion: 'SUCCESS' }],
    });
    await withEnv({ GH_CHECK_RUNS_JSON: onlyLint }, async () => {
      const result = await agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        requiredChecks: ['tests'],
      });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /missing on the integration head: tests/);
    });
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('rechecks the expected checks before merging production', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('merge-gate-missing-check');
    const githubOps = require('../githubOps.cjs');
    let reads = 0;
    const deps = {
      githubOps: {
        ...githubOps,
        getCommitChecks: () => {
          reads += 1;
          // Readiness and the first merge-gate read agree; the re-read changes,
          // so only the signature comparison can catch it.
          return reads <= 2
            ? [{ name: 'tests', status: 'COMPLETED', conclusion: 'SUCCESS' }]
            : [
                { name: 'tests', status: 'COMPLETED', conclusion: 'SUCCESS' },
                { name: 'lint', status: 'COMPLETED', conclusion: 'SUCCESS' },
              ];
        },
      },
    };
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r', deps });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /changed between reads/);
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('refuses a Phase 1 PR that did not introduce the release version', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('version-inherited');
    // A later merge commit whose base already carried 1.1.0.
    fs.appendFileSync(path.join(root, 'README.md'), 'later\n');
    git(['add', '-A'], root);
    git(['commit', '-qm', 'docs: later'], root);
    git(['push', '-q', 'origin', 'develop'], root);
    const inherited = git(['rev-parse', 'develop'], root);

    await withEnv(
      {
        GH_PHASE1_MERGE: inherited,
        GH_PR_COMMITS_JSON: JSON.stringify([
          {
            sha: inherited,
            commit: {
              message: 'docs: later',
              author: { email: 't@example.com', date: '2026-01-01T00:00:00Z' },
            },
          },
        ]),
      },
      async () => {
        const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
        assert.equal(result.status, 'failed');
        assert.match(result.message, /did not introduce VERSION 1\.1\.0/);
      }
    );
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('accepts a Phase 1 PR merged with a two-parent merge commit', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('phase1-merge-commit');
    const releaseSha = git(['rev-parse', 'develop'], root);
    // A real merge commit: first parent at 1.0.0, release head at 1.1.0.
    git(['checkout', '-q', '-b', 'phase1-base', 'main'], root);
    git(['merge', '-q', '--no-ff', releaseSha, '-m', 'Merge release 1.1.0'], root);
    const mergeSha = git(['rev-parse', 'HEAD'], root);
    git(['checkout', '-q', 'develop'], root);
    git(['reset', '-q', '--hard', mergeSha], root);
    git(['push', '-q', '-f', 'origin', 'develop'], root);

    await withEnv({ GH_PHASE1_MERGE: mergeSha }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'success', result.message);
    });
  });

  it('refuses a Phase 1 merge whose first parent already has the version', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('phase1-merge-inherited');
    const releaseSha = git(['rev-parse', 'develop'], root);
    git(['checkout', '-q', '-b', 'phase1-side', releaseSha], root);
    fs.appendFileSync(path.join(root, 'README.md'), 'side\n');
    git(['commit', '-qam', 'docs: side'], root);
    git(['checkout', '-q', 'develop'], root);
    git(['merge', '-q', '--no-ff', 'phase1-side', '-m', 'Merge phase 1 side work'], root);
    const mergeSha = git(['rev-parse', 'HEAD'], root);
    git(['push', '-q', '-f', 'origin', 'develop'], root);

    await withEnv({ GH_PHASE1_MERGE: mergeSha }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /did not introduce VERSION 1\.1\.0/);
    });
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('treats an empty REST commit list as unavailable evidence', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('empty-commit-list');
    fs.appendFileSync(path.join(root, 'README.md'), 'later\n');
    git(['add', '-A'], root);
    git(['commit', '-qm', 'docs: later'], root);
    git(['push', '-q', 'origin', 'develop'], root);
    const inherited = git(['rev-parse', 'develop'], root);
    await withEnv({ GH_PHASE1_MERGE: inherited, GH_PR_COMMITS_JSON: '[]' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /complete commit list is unavailable/);
    });
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('accepts a rebase-merged Phase 1 PR whose first parent already has the version', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('rebase-merged-version');
    // A notes commit on top of the bump: the rebased result keeps both commits.
    fs.appendFileSync(path.join(root, 'README.md'), 'notes\n');
    git(['add', '-A'], root);
    git(['commit', '-qm', 'docs: notes'], root);
    git(['push', '-q', 'origin', 'develop'], root);
    const finalCommit = git(['rev-parse', 'develop'], root);
    // The PR's commits as the REST list returns them, oldest first, with the
    // identity a rebase preserves.
    const commits = git(['log', '--format=%H%x00%s%x00%ae%x00%aI', '-2', 'HEAD'], root)
      .split('\n')
      .filter(Boolean)
      .reverse()
      .map((entry) => {
        const [sha, subject, email, date] = entry.split('\u0000');
        return { sha, commit: { message: `${subject}\n`, author: { email, date } } };
      });
    const pr = JSON.stringify({ ...MERGED_PR, mergeCommit: { oid: finalCommit } });
    await withEnv({ GH_PR_10_JSON: pr, GH_PR_COMMITS_JSON: JSON.stringify(commits) }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'success', result.message);
    });
  });

  it('normalises a multiline REST subject to match git %s', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('rebase-multiline-subject');
    fs.appendFileSync(path.join(root, 'README.md'), 'notes\n');
    git(['add', '-A'], root);
    // A wrapped subject whose continuation keeps its leading spaces.
    git(['commit', '-qm', 'docs: notes\n  continued subject\n\nA body paragraph.'], root);
    git(['push', '-q', 'origin', 'develop'], root);
    const finalCommit = git(['rev-parse', 'develop'], root);
    // The PR's commits as the REST list returns them: raw messages.
    const commits = git(['log', '--format=%H%x00%B%x00%ae%x00%aI%x1e', '-2', 'HEAD'], root)
      .split('\u001e')
      .map((entry) => entry.replace(/^\n+/, ''))
      .filter((entry) => entry.trim())
      .reverse()
      .map((entry) => {
        const [sha, message, email, date] = entry.split('\u0000');
        // REST messages are raw: keep trailing whitespace that git strips on commit.
        return {
          sha,
          commit: { message: message.replace('\n', '  \n'), author: { email, date } },
        };
      });
    const pr = JSON.stringify({ ...MERGED_PR, mergeCommit: { oid: finalCommit } });
    await withEnv({ GH_PR_10_JSON: pr, GH_PR_COMMITS_JSON: JSON.stringify(commits) }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'success', result.message);
    });
  });

  it('reports when a rebase cannot be verified from an incomplete commit list', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('incomplete-commit-list');
    // A second commit, so the first parent already carries the bump.
    fs.appendFileSync(path.join(root, 'README.md'), 'later\n');
    git(['add', '-A'], root);
    git(['commit', '-qm', 'docs: later'], root);
    git(['push', '-q', 'origin', 'develop'], root);
    const githubOps = require('../githubOps.cjs');
    // No paginated lookup: gh pr view caps at 100 commits, so the list may be short.
    const deps = { githubOps: { ...githubOps, getPullRequestCommits: undefined } };
    const pr = JSON.stringify({
      ...MERGED_PR,
      mergeCommit: { oid: git(['rev-parse', 'develop'], root) },
      commits: Array.from({ length: 100 }, (_, index) => ({
        oid: String(index),
        messageHeadline: `commit ${index}`,
      })),
    });
    await withEnv({ GH_PR_10_JSON: pr }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r', deps });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /complete commit list is unavailable/);
    });
  });

  it('treats a commit list at the REST cap as incomplete', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('capped-commit-list');
    // A second commit, so the first parent already carries the bump.
    fs.appendFileSync(path.join(root, 'README.md'), 'later\n');
    git(['add', '-A'], root);
    git(['commit', '-qm', 'docs: later'], root);
    git(['push', '-q', 'origin', 'develop'], root);
    const githubOps = require('../githubOps.cjs');
    // GitHub caps pulls/{n}/commits at 250, so a full list may be truncated.
    const deps = {
      githubOps: {
        ...githubOps,
        getPullRequestCommits: () =>
          Array.from({ length: 250 }, (_, index) => ({
            oid: String(index),
            messageHeadline: `commit ${index}`,
            authors: [{ email: 't@example.com' }],
            authoredDate: '2026-01-01T00:00:00Z',
          })),
      },
    };
    const pr = JSON.stringify({
      ...MERGED_PR,
      mergeCommit: { oid: git(['rev-parse', 'develop'], root) },
    });
    await withEnv({ GH_PR_10_JSON: pr }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r', deps });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /complete commit list is unavailable/);
    });
  });

  it('rejects a docs-only PR merged after integration bumped the version', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('docs-only-after-bump');
    fs.appendFileSync(path.join(root, 'README.md'), 'docs only\n');
    git(['add', '-A'], root);
    git(['commit', '-qm', 'docs: fix a typo'], root);
    git(['push', '-q', 'origin', 'develop'], root);
    const merged = git(['rev-parse', 'develop'], root);
    const pr = JSON.stringify({
      ...MERGED_PR,
      mergeCommit: { oid: merged },
      commits: [{ oid: merged, messageHeadline: 'docs: fix a typo' }],
    });
    await withEnv(
      {
        GH_PR_10_JSON: pr,
        GH_PR_COMMITS_JSON: JSON.stringify([
          {
            sha: merged,
            commit: {
              message: 'docs: fix a typo',
              author: { email: 't@example.com', date: '2026-01-01T00:00:00Z' },
            },
          },
        ]),
      },
      async () => {
        const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
        assert.equal(result.status, 'failed');
        assert.match(result.message, /did not introduce VERSION 1\.1\.0/);
      }
    );
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('refuses when the original commits cannot be fetched for a rebase check', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('docs-only-unfetchable');
    fs.appendFileSync(path.join(root, 'README.md'), 'docs only\n');
    git(['add', '-A'], root);
    git(['commit', '-qm', 'docs: fix a typo'], root);
    git(['push', '-q', 'origin', 'develop'], root);
    const merged = git(['rev-parse', 'develop'], root);
    const pr = JSON.stringify({
      ...MERGED_PR,
      mergeCommit: { oid: merged },
      commits: [{ oid: 'ccc', messageHeadline: 'docs: fix a typo' }],
    });
    await withEnv(
      {
        GH_PR_10_JSON: pr,
        GH_PR_COMMITS_JSON: JSON.stringify([
          {
            sha: 'ccc',
            commit: {
              message: 'docs: fix a typo',
              author: { email: 't@example.com', date: '2026-01-01T00:00:00Z' },
            },
          },
        ]),
      },
      async () => {
        const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
        assert.equal(result.status, 'failed');
        // Unavailable evidence is not a confirmed non-rebase.
        assert.match(result.message, /original commits are unavailable/);
      }
    );
  });

  it('refuses when VERSION does not match the version being released', async () => {
    const { root } = makeReleaseRepo('version-mismatch');
    const result = await agent.releasePhase2({
      repoRoot: root,
      prNumber: 10,
      version: '1.2.0',
    });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /VERSION is 1\.1\.0 but the version being released is 1\.2\.0/);
  });

  it('binds gh to the release remote when the CLI default targets another repository', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('gh-other-repo');
    const seen = [];
    const gitOps = require('../gitOps.cjs');
    const spyGit = {
      ...gitOps,
      // Step 1 fetches the integration branch: record the environment gh would see, then stop.
      fetchBranch: () => {
        seen.push({ repo: process.env.GH_REPO, host: process.env.GH_HOST });
        throw new Error('stop after binding');
      },
    };
    // origin is a fork; the stub gh resolves its default to x/y.
    git(['remote', 'set-url', 'origin', 'https://github.com/fork/y.git'], root);
    const result = await agent.releasePhase2({
      repoRoot: root,
      prNumber: 10,
      deps: { gitOps: spyGit },
    });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /stop after binding/);
    assert.deepEqual(seen, [{ repo: 'github.com/fork/y', host: 'github.com' }]);
  });

  it('stops and suggests a resolution when production has commits integration lacks', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('drift', { drift: true });
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10 });
    assert.equal(result.status, 'failed');
    assert.equal(result.drift.drifted, true);
    assert.match(result.message, /main has 1 commit\(s\) that develop does not/);
    assert.match(result.message, /Merge main into develop/);
    assert.doesNotMatch(ghCalls(), /pr merge/);
    assert.equal(git(['tag', '--list', 'v1.1.0'], root), '');
  });

  it('supports master as the production branch', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('master-prod', { productionBranch: 'master' });
    const result = await agent.releasePhase2({
      repoRoot: root,
      prNumber: 10,
      productionBranch: 'master',
      repo: 'o/r',
    });
    assert.equal(result.status, 'success', result.message);
    assert.match(ghCalls(), /pr create .*--base master .*--head develop/);
    assert.equal(
      git(['rev-parse', 'v1.1.0^{commit}'], root),
      git(['rev-parse', 'origin/master'], root)
    );
  });

  it('prefers the release list html_url over a reconstructed URL', async () => {
    const { root } = makeReleaseRepo('release-html-url');
    const htmlUrl = 'https://ghe.example.com/x/y/releases/tag/v9.9.9';
    await withEnv(
      {
        GH_RELEASES_JSON: JSON.stringify([
          {
            tag_name: 'v9.9.9',
            name: 'v9.9.9',
            draft: false,
            prerelease: false,
            html_url: htmlUrl,
          },
        ]),
      },
      async () => {
        const githubOps = require('../githubOps.cjs');
        // gh release view reports it missing; the REST list knows its web URL.
        assert.equal(githubOps.getRelease('v9.9.9', { cwd: root }).url, htmlUrl);
      }
    );
  });

  it('reports an existing tag at the merge commit instead of moving it', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('tag-existing');
    // A completed earlier release: main merged develop, develop synced back, tag on the merge.
    git(['fetch', '-q', 'origin'], root);
    git(['checkout', '-q', 'main'], root);
    git(['merge', '-q', '--no-ff', 'origin/develop', '-m', 'Merge develop'], root);
    git(['push', '-q', 'origin', 'main'], root);
    git(['checkout', '-q', 'develop'], root);
    git(['merge', '-q', '--ff-only', 'origin/main'], root);
    git(['push', '-q', 'origin', 'develop'], root);
    git(['tag', '-a', 'v1.1.0', '-m', 'pre-existing'], root);
    git(['push', '-q', 'origin', 'v1.1.0'], root);
    const before = git(['rev-parse', 'v1.1.0^{commit}'], root);

    const result = await withEnv({ GH_PRODUCTION_PR_STATE: 'MERGED' }, async () =>
      agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        productionPrNumber: 11,
      })
    );
    assert.equal(result.status, 'success', result.message);
    assert.equal(result.tag.existing, true);
    assert.equal(result.tag.created, false);
    assert.match(result.message, /already existed and was not moved/);
    assert.equal(git(['rev-parse', 'v1.1.0^{commit}'], root), before);
  });

  it('does not replace a newer Latest release when publishing an older one', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('older-than-latest');
    // GitHub's Latest published release is newer than this one.
    await withEnv({ GH_LATEST_RELEASE: 'v2.0.0' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'success', result.message);
      assert.match(ghCalls(), /release create v1\.1\.0 /);
      assert.match(ghCalls(), /--latest=false/);
      // The check-runs projection is what the deduplication key reads.
      assert.match(ghCalls(), /app: \.app\.slug/);
      assert.match(ghCalls(), /suite: \.check_suite\.id/);
    });
  });

  it('keeps normal Latest selection when the Latest release is older', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('latest-release-older');
    await withEnv({ GH_LATEST_RELEASE: 'v1.0.0' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'success', result.message);
      assert.doesNotMatch(ghCalls(), /--latest/);
    });
  });

  it('does not make an older draft Latest when publishing it', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('draft-older-latest');
    await withEnv(
      { GH_RELEASE_EXISTS: '1', GH_RELEASE_DRAFT: '1', GH_LATEST_RELEASE: 'v2.0.0' },
      async () => {
        const result = await agent.releasePhase2({
          repoRoot: root,
          prNumber: 10,
          repo: 'o/r',
          publishDraft: true,
        });
        assert.equal(result.status, 'success', result.message);
        assert.match(ghCalls(), /release edit v1\.1\.0 .*--latest=false/);
      }
    );
  });

  it('refuses to report a stale tag commit for an existing release', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('tag-stale-report');
    // A completed earlier release: main merged develop, develop synced back, tag on the merge.
    git(['fetch', '-q', 'origin'], root);
    git(['checkout', '-q', 'main'], root);
    git(['merge', '-q', '--no-ff', 'origin/develop', '-m', 'Merge develop'], root);
    git(['push', '-q', 'origin', 'main'], root);
    git(['checkout', '-q', 'develop'], root);
    git(['merge', '-q', '--ff-only', 'origin/main'], root);
    git(['push', '-q', 'origin', 'develop'], root);
    git(['tag', '-a', 'v1.1.0', '-m', 'pre-existing'], root);
    git(['push', '-q', 'origin', 'v1.1.0'], root);

    const gitOps = require('../gitOps.cjs');
    let reads = 0;
    const deps = {
      gitOps: {
        ...gitOps,
        // The tag moves after the tag step: the release report must refuse it.
        remoteTagInfo: (...args) =>
          ++reads <= 2
            ? gitOps.remoteTagInfo(...args)
            : { commit: '0'.repeat(40), annotated: true },
      },
    };
    await withEnv({ GH_RELEASE_EXISTS: '1' }, async () => {
      const result = await withEnv({ GH_PRODUCTION_PR_STATE: 'MERGED' }, async () =>
        agent.releasePhase2({
          repoRoot: root,
          prNumber: 10,
          repo: 'o/r',
          productionPrNumber: 11,
          deps,
        })
      );
      assert.equal(result.status, 'failed');
      assert.match(result.message, /refusing to report a stale commit/);
    });
  });

  it('refuses to tag when a release was published mid-run', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('release-appeared');
    const githubOps = require('../githubOps.cjs');
    let reads = 0;
    const deps = {
      githubOps: {
        ...githubOps,
        // The preflight sees no release; one is published before the tag step,
        // so the tag would attach to it at the merge commit.
        getRelease: () => (++reads <= 1 ? null : { tag: 'v1.1.0', isDraft: false }),
      },
    };
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r', deps });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /is published but its tag is missing/);
  });

  it('refuses to report an existing release whose tag lost its annotation', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('tag-lightweight-report');
    // A completed earlier release: main merged develop, develop synced back, tag on the merge.
    git(['fetch', '-q', 'origin'], root);
    git(['checkout', '-q', 'main'], root);
    git(['merge', '-q', '--no-ff', 'origin/develop', '-m', 'Merge develop'], root);
    git(['push', '-q', 'origin', 'main'], root);
    git(['checkout', '-q', 'develop'], root);
    git(['merge', '-q', '--ff-only', 'origin/main'], root);
    git(['push', '-q', 'origin', 'develop'], root);
    git(['tag', '-a', 'v1.1.0', '-m', 'pre-existing'], root);
    git(['push', '-q', 'origin', 'v1.1.0'], root);

    const gitOps = require('../gitOps.cjs');
    let reads = 0;
    const deps = {
      gitOps: {
        ...gitOps,
        // The annotated tag is replaced by a lightweight one at the same commit
        // after the tag step: the report must not call that verified.
        remoteTagInfo: (...args) => {
          reads += 1;
          const info = gitOps.remoteTagInfo(...args);
          return reads <= 2 || !info ? info : { ...info, annotated: false };
        },
      },
    };
    await withEnv({ GH_RELEASE_EXISTS: '1' }, async () => {
      const result = await withEnv({ GH_PRODUCTION_PR_STATE: 'MERGED' }, async () =>
        agent.releasePhase2({
          repoRoot: root,
          prNumber: 10,
          repo: 'o/r',
          productionPrNumber: 11,
          deps,
        })
      );
      assert.equal(result.status, 'failed');
      assert.match(result.message, /not an annotated tag at/);
    });
  });

  it('fails when the tag changes after the release is created', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('tag-moved-after-create');
    const gitOps = require('../gitOps.cjs');
    const deps = {
      gitOps: {
        ...gitOps,
        remoteTagInfo: (...args) => {
          const info = gitOps.remoteTagInfo(...args);
          // Once gh has created the release, the tag stops being the verified
          // annotated one: the post-create read must refuse to report success.
          const created =
            fs.existsSync(ghLog) && fs.readFileSync(ghLog, 'utf8').includes('release create');
          return created && info ? { ...info, annotated: false } : info;
        },
      },
    };
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r', deps });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /was created but its remote tag/);
    // The created release stays visible in the result.
    assert.equal(result.release.id, 'v1.1.0');
  });

  it('rechecks the remote tag before creating the release', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('tag-moved-before-create');
    const gitOps = require('../gitOps.cjs');
    let reads = 0;
    const deps = {
      gitOps: {
        ...gitOps,
        // The tag moves after the tag step and its push check: creation must
        // refuse it (reads 1-3 are the pre-merge, tag and post-push checks).
        remoteTagInfo: (...args) =>
          ++reads <= 3
            ? gitOps.remoteTagInfo(...args)
            : { commit: '0'.repeat(40), annotated: true },
      },
    };
    await withEnv({ GH_LATEST_RELEASE: 'v9.9.9' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r', deps });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /refusing to create the release/);
    });
    assert.doesNotMatch(ghCalls(), /release create/);
  });

  it('condenses oversized release notes and says so in the result', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('huge-notes', { items: 3000 });
    // A TMPDIR with spaces must survive into the notes path.
    const spacedTmp = path.join(tmp, 'tmp dir with spaces');
    fs.mkdirSync(spacedTmp, { recursive: true });
    const result = await withEnv({ TMPDIR: spacedTmp }, () =>
      agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' })
    );
    assert.equal(result.status, 'success', result.message);
    assert.equal(result.releaseNotes.condensed, true);
    assert.match(result.message, /condensed/);
    assert.ok(result.releaseNotes.length <= 125000);
    assert.match(ghCalls(), /release create v1\.1\.0 /);
    const notesPath = fs.readFileSync(`${ghLog}.notespath`, 'utf8');
    assert.ok(notesPath.startsWith(spacedTmp), notesPath);
    assert.equal(fs.readFileSync(`${ghLog}.notes`, 'utf8'), result.releaseNotes.body);
    assert.equal(fs.existsSync(notesPath), false, 'the temporary notes file is cleaned up');
  });

  it('finds the previous release on the remote when no local tag exists', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('remote-tag');
    // An unrelated remote tag must not win over production's history.
    git(['checkout', '-q', '--orphan', 'other'], root);
    git(['commit', '-qm', 'unrelated'], root);
    git(['tag', '-a', 'v1.0.1', '-m', 'unrelated'], root);
    git(['push', '-q', 'origin', 'v1.0.1'], root);
    git(['checkout', '-q', 'develop'], root);
    git(['tag', '-d', 'v1.0.0', 'v1.0.1'], root);
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
    assert.equal(result.status, 'success', result.message);
    assert.match(
      result.releaseNotes.compareLink,
      /compare\/refs\/tags\/v1\.0\.0\.\.\.refs\/tags\/v1\.1\.0/
    );
  });

  it('orders pre-release tags by full SemVer for the compare base', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('prerelease-tags');
    git(['tag', '-a', 'v1.1.0-rc.1', '-m', 'rc1', 'v1.0.0^{commit}'], root);
    git(['tag', '-a', 'v1.1.0-rc.2', '-m', 'rc2', 'v1.0.0^{commit}'], root);
    git(['push', '-q', 'origin', '--tags'], root);
    git(['tag', '-d', 'v1.0.0', 'v1.1.0-rc.1', 'v1.1.0-rc.2'], root);
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
    assert.equal(result.status, 'success', result.message);
    assert.match(
      result.releaseNotes.compareLink,
      /compare\/refs\/tags\/v1\.1\.0-rc\.2\.\.\.refs\/tags\/v1\.1\.0/
    );
  });

  it('compares large pre-release identifiers exactly', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('prerelease-big');
    git(['tag', '-a', 'v1.1.0-rc.18446744073709551616', '-m', 'low', 'v1.0.0^{commit}'], root);
    git(['tag', '-a', 'v1.1.0-rc.18446744073709551617', '-m', 'high', 'v1.0.0^{commit}'], root);
    git(['push', '-q', 'origin', '--tags'], root);
    git(
      ['tag', '-d', 'v1.0.0', 'v1.1.0-rc.18446744073709551616', 'v1.1.0-rc.18446744073709551617'],
      root
    );
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
    assert.equal(result.status, 'success', result.message);
    assert.match(
      result.releaseNotes.compareLink,
      /compare\/refs\/tags\/v1\.1\.0-rc\.18446744073709551617\.\.\.refs\/tags\/v1\.1\.0/
    );
  });

  it('finds the previous release in a fresh no-tags clone', async () => {
    resetGhLog();
    const { bare } = makeReleaseRepo('no-tags-source');
    const clone = path.join(tmp, 'no-tags-clone');
    // A real clone with --no-tags: no tag objects exist locally (deleting refs is not enough).
    // --no-local forces the Git transport, so objects are not hardlinked from the source.
    cp.execFileSync('git', [
      'clone',
      '-q',
      '--no-local',
      '--no-tags',
      '--template=',
      '--branch',
      'develop',
      bare,
      clone,
    ]);
    git(['config', 'user.email', 't@example.com'], clone);
    git(['config', 'user.name', 'T'], clone);
    git(['config', 'commit.gpgsign', 'false'], clone);
    // A local clone hardlinks tag objects even with --no-tags: remove them too.
    const tagObject = git(['rev-parse', 'v1.0.0'], bare);
    if (git(['tag', '--list', 'v1.0.0'], clone)) {
      git(['tag', '-d', 'v1.0.0'], clone);
      cp.execFileSync('git', ['gc', '--prune=now', '--quiet'], { cwd: clone });
    }
    assert.throws(() => git(['cat-file', '-e', tagObject], clone));

    const result = await agent.releasePhase2({ repoRoot: clone, prNumber: 10, repo: 'o/r' });
    assert.equal(result.status, 'success', result.message);
    assert.match(
      result.releaseNotes.compareLink,
      /compare\/refs\/tags\/v1\.0\.0\.\.\.refs\/tags\/v1\.1\.0/
    );
  });

  it('excludes suffix-marked tags from the compare base', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('tag-suffix');
    git(['tag', '-a', 'v1.1.0.bak', '-m', 'backup', 'v1.0.0^{commit}'], root);
    git(['push', '-q', 'origin', 'v1.1.0.bak'], root);
    git(['tag', '-d', 'v1.0.0', 'v1.1.0.bak'], root);
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
    assert.equal(result.status, 'success', result.message);
    assert.match(
      result.releaseNotes.compareLink,
      /compare\/refs\/tags\/v1\.0\.0\.\.\.refs\/tags\/v1\.1\.0/
    );
  });

  it('ignores a local-only tag when choosing the compare base', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('local-only-tag');
    // The tag exists in this checkout but was never published.
    git(['push', '-q', 'origin', ':refs/tags/v1.0.0'], root);
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
    assert.equal(result.status, 'success', result.message);
    assert.equal(
      result.releaseNotes.compareLink,
      'https://github.com/o/r/compare/refs/tags/v1.1.0'
    );
  });

  it('does not report a reused local tag as created', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('tag-push-retry');
    // Production already contains the release; only the tag push is missing.
    git(['checkout', '-q', 'main'], root);
    git(['merge', '-q', '--no-ff', 'origin/develop', '-m', 'Merge develop'], root);
    git(['push', '-q', 'origin', 'main'], root);
    git(['checkout', '-q', 'develop'], root);
    git(['merge', '-q', '--ff-only', 'origin/main'], root);
    git(['push', '-q', 'origin', 'develop'], root);
    git(['tag', '-a', 'v1.1.0', '-m', 'local only'], root);

    const result = await withEnv({ GH_PRODUCTION_PR_STATE: 'MERGED' }, async () =>
      agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        productionPrNumber: 11,
      })
    );
    assert.equal(result.status, 'success', result.message);
    assert.equal(result.tag.existing, true);
    assert.equal(result.tag.created, false);
    assert.match(git(['ls-remote', '--tags', 'origin'], root), /refs\/tags\/v1\.1\.0/);
  });

  it('refuses to push a lightweight tag', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('tag-lightweight');
    // Production already contains the release; only a lightweight tag exists.
    git(['checkout', '-q', 'main'], root);
    git(['merge', '-q', '--no-ff', 'origin/develop', '-m', 'Merge develop'], root);
    git(['push', '-q', 'origin', 'main'], root);
    git(['checkout', '-q', 'develop'], root);
    git(['merge', '-q', '--ff-only', 'origin/main'], root);
    git(['push', '-q', 'origin', 'develop'], root);
    git(['tag', 'v1.1.0'], root);

    // A preview reports the same refusal without pushing anything.
    const preview = await withEnv({ GH_PRODUCTION_PR_STATE: 'MERGED' }, async () =>
      agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        productionPrNumber: 11,
        dryRun: true,
      })
    );
    assert.equal(preview.status, 'failed');
    assert.match(preview.message, /lightweight commit/);

    const result = await withEnv({ GH_PRODUCTION_PR_STATE: 'MERGED' }, async () =>
      agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        productionPrNumber: 11,
      })
    );
    assert.equal(result.status, 'failed');
    assert.match(result.message, /lightweight commit/);
    assert.doesNotMatch(git(['ls-remote', '--tags', 'origin'], root), /refs\/tags\/v1\.1\.0/);
  });

  it('refuses a lightweight tag on the remote', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('remote-lightweight');
    // Production already contains the release, so no new merge is created.
    git(['checkout', '-q', 'main'], root);
    git(['merge', '-q', '--no-ff', 'origin/develop', '-m', 'Merge develop'], root);
    git(['push', '-q', 'origin', 'main'], root);
    git(['checkout', '-q', 'develop'], root);
    git(['merge', '-q', '--ff-only', 'origin/main'], root);
    git(['push', '-q', 'origin', 'develop'], root);
    git(['tag', 'v1.1.0'], root);
    git(['push', '-q', 'origin', 'v1.1.0'], root);
    git(['tag', '-d', 'v1.1.0'], root);

    const result = await withEnv({ GH_PRODUCTION_PR_STATE: 'MERGED' }, async () =>
      agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        productionPrNumber: 11,
      })
    );
    assert.equal(result.status, 'failed');
    assert.match(result.message, /lightweight tag/);
  });

  it('validates a recovered promotion even after the branches are synced', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('recovered-red-ci');
    // A production merge whose integration parent has red CI...
    git(['checkout', '-q', '-b', 'red', 'develop'], root);
    fs.appendFileSync(path.join(root, 'README.md'), 'red ci\n');
    git(['add', '-A'], root);
    git(['commit', '-qm', 'test: red ci'], root);
    const redSha = git(['rev-parse', 'HEAD'], root);
    git(['checkout', '-q', 'main'], root);
    git(['merge', '-q', '--no-ff', 'red', '-m', 'Merge red'], root);
    git(['push', '-q', 'origin', 'main'], root);
    // ...then synced back, so the drift check sees nothing.
    git(['checkout', '-q', 'develop'], root);
    git(['merge', '-q', 'origin/main', '-m', 'Sync main'], root);
    git(['push', '-q', 'origin', 'develop'], root);

    await withEnv({ GH_RED_CI_SHA: redSha }, async () => {
      const result = await withEnv({ GH_PRODUCTION_PR_STATE: 'MERGED' }, async () =>
        agent.releasePhase2({
          repoRoot: root,
          prNumber: 10,
          repo: 'o/r',
          productionPrNumber: 11,
        })
      );
      assert.equal(result.status, 'failed');
      // The recorded parent's red CI is caught by the readiness gate.
      assert.match(result.message, /CI is red/);
      assert.doesNotMatch(git(['ls-remote', '--tags', 'origin'], root), /refs\/tags\/v1\.1\.0/);
    });
  });

  it('refuses to re-tag a published release on a recovered promotion', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('recovered-release-no-tag');
    git(['checkout', '-q', 'main'], root);
    git(['merge', '-q', '--no-ff', 'origin/develop', '-m', 'Merge develop'], root);
    git(['push', '-q', 'origin', 'main'], root);
    // Synced back: commitsToPromote is zero, so only the recovery path remains.
    git(['checkout', '-q', 'develop'], root);
    git(['merge', '-q', 'origin/main', '-m', 'Sync main'], root);
    git(['push', '-q', 'origin', 'develop'], root);
    await withEnv({ GH_RELEASE_EXISTS: '1', GH_PRODUCTION_PR_STATE: 'MERGED' }, async () => {
      const result = await agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        productionPrNumber: 11,
      });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /published but its tag is missing/);
      // Nothing was tagged or pushed: the original tag must be restored.
      assert.equal(git(['tag', '--list', 'v1.1.0'], root), '');
      assert.doesNotMatch(git(['ls-remote', '--tags', 'origin'], root), /refs\/tags\/v1\.1\.0/);
    });
  });

  it('refuses to restore a published release tag from a local tag alone', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('recovered-local-tag');
    git(['checkout', '-q', 'main'], root);
    git(['merge', '-q', '--no-ff', 'origin/develop', '-m', 'Merge develop'], root);
    git(['push', '-q', 'origin', 'main'], root);
    git(['checkout', '-q', 'develop'], root);
    git(['merge', '-q', 'origin/main', '-m', 'Sync main'], root);
    git(['push', '-q', 'origin', 'develop'], root);
    // A local tag exists, but the published release is served from the remote,
    // where the tag is gone: the local tag proves nothing about its content.
    git(['tag', '-a', 'v1.1.0', '-m', 'release', 'main'], root);
    await withEnv({ GH_RELEASE_EXISTS: '1', GH_PRODUCTION_PR_STATE: 'MERGED' }, async () => {
      const result = await agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        productionPrNumber: 11,
      });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /published but its tag is missing/);
      assert.doesNotMatch(git(['ls-remote', '--tags', 'origin'], root), /refs\/tags\/v1\.1\.0/);
    });
  });

  it('refuses to recover a promotion after production advanced', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('recovered-advanced');
    // The promotion merge lands on production...
    git(['checkout', '-q', 'main'], root);
    git(['merge', '-q', '--no-ff', 'origin/develop', '-m', 'Merge develop'], root);
    const promotion = git(['rev-parse', 'HEAD'], root);
    git(['push', '-q', 'origin', 'main'], root);
    // ...then a hotfix lands after it, and is synced back into integration,
    // so the drift check alone would see nothing.
    fs.appendFileSync(path.join(root, 'HOTFIX.md'), 'hotfix\n');
    git(['add', '-A'], root);
    git(['commit', '-qm', 'fix: production hotfix'], root);
    git(['push', '-q', 'origin', 'main'], root);
    git(['checkout', '-q', 'develop'], root);
    git(['merge', '-q', 'origin/main', '-m', 'Sync main'], root);
    git(['push', '-q', 'origin', 'develop'], root);

    await withEnv({ GH_PRODUCTION_MERGE: promotion }, async () => {
      const result = await withEnv({ GH_PRODUCTION_PR_STATE: 'MERGED' }, async () =>
        agent.releasePhase2({
          repoRoot: root,
          prNumber: 10,
          repo: 'o/r',
          productionPrNumber: 11,
        })
      );
      assert.equal(result.status, 'failed');
      assert.match(result.message, /reconcile the existing tag with the production drift manually/);
      assert.doesNotMatch(git(['ls-remote', '--tags', 'origin'], root), /refs\/tags\/v1\.1\.0/);
    });
  });

  it('refuses a recovered promotion whose merge commit carries another VERSION', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('recovered-merge-version');
    // A production merge that resolved VERSION differently from its parents...
    git(['checkout', '-q', 'main'], root);
    git(['merge', '-q', '--no-ff', 'origin/develop', '-m', 'Merge develop'], root);
    fs.writeFileSync(path.join(root, 'VERSION'), '9.9.9\n');
    git(['add', '-A'], root);
    git(['commit', '-q', '--amend', '--no-edit'], root);
    git(['push', '-q', '-f', 'origin', 'main'], root);
    // ...then synced back, so only the merge's own VERSION can explain drift.
    git(['checkout', '-q', 'develop'], root);
    git(['merge', '-q', 'origin/main'], root);
    git(['push', '-q', 'origin', 'develop'], root);

    const result = await withEnv({ GH_PRODUCTION_PR_STATE: 'MERGED' }, async () =>
      agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        productionPrNumber: 11,
      })
    );
    assert.equal(result.status, 'failed');
    assert.match(result.message, /failed validation \(parents, VERSION, CI or Phase 1 ancestry\)/);
    assert.equal(git(['tag', '--list', 'v1.1.0'], root), '');
    assert.doesNotMatch(git(['ls-remote', '--tags', 'origin'], root), /refs\/tags\/v1\.1\.0/);
  });

  it('resumes a recorded promotion after VERSION is removed from develop', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('tag-retry-no-version');
    const gitOps = require('../gitOps.cjs');
    const failingPush = {
      ...gitOps,
      pushTag: () => {
        throw new Error('network down');
      },
    };
    const first = await agent.releasePhase2({
      repoRoot: root,
      prNumber: 10,
      repo: 'o/r',
      deps: { gitOps: failingPush },
    });
    assert.equal(first.status, 'failed');

    fs.rmSync(path.join(root, 'VERSION'));
    git(['add', '-A'], root);
    git(['commit', '-qm', 'chore: drop VERSION'], root);
    git(['push', '-q', 'origin', 'develop'], root);

    const second = await agent.releasePhase2({
      repoRoot: root,
      prNumber: 10,
      repo: 'o/r',
      productionPrNumber: 11,
    });
    assert.equal(second.status, 'success', second.message);
    assert.equal(second.version, '1.1.0');
  });

  it('resumes a recorded promotion after develop moves to a new version', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('tag-retry-next-version');
    const gitOps = require('../gitOps.cjs');
    const failingPush = {
      ...gitOps,
      pushTag: () => {
        throw new Error('network down');
      },
    };
    const first = await agent.releasePhase2({
      repoRoot: root,
      prNumber: 10,
      repo: 'o/r',
      deps: { gitOps: failingPush },
    });
    assert.equal(first.status, 'failed');

    // develop moves on to the next release.
    fs.writeFileSync(path.join(root, 'VERSION'), '1.2.0\n');
    fs.appendFileSync(
      path.join(root, 'CHANGELOG.md'),
      '\n## [1.2.0] - 2027-01-01\n\n### Added\n\n- Next.\n'
    );
    git(['add', '-A'], root);
    git(['commit', '-qm', 'chore: start 1.2.0'], root);
    git(['push', '-q', 'origin', 'develop'], root);

    const second = await agent.releasePhase2({
      repoRoot: root,
      prNumber: 10,
      repo: 'o/r',
      productionPrNumber: 11,
    });
    assert.equal(second.status, 'success', second.message);
    // The recorded release is resumed, not the new develop head.
    assert.equal(second.version, '1.1.0');
    assert.match(git(['ls-remote', '--tags', 'origin'], root), /refs\/tags\/v1\.1\.0/);
  });

  it('validates a discovered merged production PR like a supplied one', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('discovered-red-ci');
    // A production merge whose integration parent has red CI...
    git(['checkout', '-q', '-b', 'red', 'develop'], root);
    fs.appendFileSync(path.join(root, 'README.md'), 'red ci\n');
    git(['add', '-A'], root);
    git(['commit', '-qm', 'test: red ci'], root);
    const redSha = git(['rev-parse', 'HEAD'], root);
    git(['checkout', '-q', 'main'], root);
    git(['merge', '-q', '--no-ff', 'red', '-m', 'Merge red'], root);
    git(['push', '-q', 'origin', 'main'], root);
    // ...then synced back, so commitsToPromote is zero.
    git(['checkout', '-q', 'develop'], root);
    git(['merge', '-q', 'origin/main', '-m', 'Sync main'], root);
    git(['push', '-q', 'origin', 'develop'], root);
    git(['fetch', '-q', 'origin'], root);
    const productionHead = git(['rev-parse', 'origin/main'], root);
    const discovered = JSON.stringify([
      {
        number: 11,
        url: 'https://github.com/x/y/pull/11',
        title: 'Release',
        state: 'closed',
        mergeCommit: { oid: productionHead },
        mergedAt: '2026-12-10T00:00:00Z',
        baseRefName: 'main',
        headRefName: 'develop',
        headRepository: { nameWithOwner: 'x/y' },
        headRepositoryOwner: { login: 'x' },
      },
    ]);

    await withEnv({ GH_RED_CI_SHA: redSha, GH_PULLS_MERGED: discovered }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'failed');
      // The recorded parent's red CI is caught by the readiness gate.
      assert.match(result.message, /CI is red/);
    });
  });

  it('judges a discovered recorded promotion by its own expected checks', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('recovery-expected-checks');
    // The production merge records the current develop head as its parent.
    const recorded = git(['rev-parse', 'develop'], root);
    git(['checkout', '-q', 'main'], root);
    git(['merge', '-q', '--no-ff', 'origin/develop', '-m', 'Merge develop'], root);
    git(['push', '-q', 'origin', 'main'], root);
    // Sync production back, so commitsToPromote is zero and discovery runs.
    git(['checkout', '-q', 'develop'], root);
    git(['merge', '-q', 'origin/main', '-m', 'Sync main'], root);
    git(['push', '-q', 'origin', 'develop'], root);
    git(['fetch', '-q', 'origin'], root);
    const productionHead = git(['rev-parse', 'origin/main'], root);
    const discovered = JSON.stringify([
      {
        number: 11,
        url: 'https://github.com/x/y/pull/11',
        title: 'Release',
        state: 'closed',
        mergeCommit: { oid: productionHead },
        mergedAt: '2026-12-10T00:00:00Z',
        baseRefName: 'main',
        headRefName: 'develop',
        headRepository: { nameWithOwner: 'x/y' },
        headRepositoryOwner: { login: 'x' },
      },
    ]);
    const githubOps = require('../githubOps.cjs');
    const deps = {
      githubOps: {
        ...githubOps,
        // The tip gained a check after the recorded parent was merged.
        getCommitChecks: (sha) => {
          const base = [{ name: 'tests', status: 'COMPLETED', conclusion: 'SUCCESS' }];
          return sha === recorded
            ? base
            : [...base, { name: 'later-check', status: 'COMPLETED', conclusion: 'SUCCESS' }];
        },
      },
    };
    await withEnv({ GH_PULLS_MERGED: discovered }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r', deps });
      assert.equal(result.status, 'success', result.message);
    });
  });

  it('does not exempt a production PR whose head is not this promotion', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('fake-promotion', { drift: true });
    const result = await withEnv({ GH_PRODUCTION_PR_STATE: 'MERGED' }, async () =>
      agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        productionPrNumber: 11,
      })
    );
    assert.equal(result.status, 'failed');
    assert.match(result.message, /has 1 commit\(s\) that develop does not/);
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('binds gh to origin when the release remote is a local mirror', async () => {
    resetGhLog();
    const { root, bare } = makeReleaseRepo('cli-host-origin');
    const seen = [];
    const gitOps = require('../gitOps.cjs');
    const spyGit = {
      ...gitOps,
      // Step 1 fetches the integration branch: record the environment gh would see, then stop.
      fetchBranch: () => {
        seen.push({ repo: process.env.GH_REPO, host: process.env.GH_HOST });
        throw new Error('stop after binding');
      },
    };
    // The release remote is a local mirror (no identity): gh follows origin,
    // whatever repository or host the CLI would select on its own.
    git(['remote', 'add', 'mirror', bare], root);
    git(['remote', 'set-url', 'origin', 'https://github.com/x/y.git'], root);
    await withEnv({ GH_REPO_URL: 'https://ghes.example.com/x/y' }, async () => {
      const result = await agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        remote: 'mirror',
        deps: { gitOps: spyGit },
      });
      assert.equal(result.status, 'failed');
      assert.deepEqual(seen, [{ repo: 'github.com/x/y', host: 'github.com' }]);
    });
  });

  it('uses the CLI default host for REST calls when the remote has none', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('cli-default-host');
    // origin is a local path: the CLI resolves the repository and host itself.
    await withEnv({ GH_REPO_URL: 'https://ghes.example.com/x/y' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'success', result.message);
      assert.match(ghCalls(), /--hostname ghes\.example\.com/);
    });
  });

  it('reads the PR number from a GitHub Enterprise URL', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('ghes-pr-url');
    await withEnv({ GH_PR_CREATE_URL: 'https://ghes.example.com/o/r/pull/11' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'success', result.message);
      assert.equal(result.productionPr.number, 11);
    });
  });

  it('uses the selected repository host for release links', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('ghes-links');
    await withEnv({ GH_REPO: 'ghes.example.com/o/r' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10 });
      assert.equal(result.status, 'success', result.message);
      assert.match(
        result.releaseNotes.compareLink,
        /^https:\/\/ghes\.example\.com\/o\/r\/compare\//
      );
    });
  });

  it("binds gh to the release remote's host, not origin's", async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('host-mismatch');
    const seen = [];
    const gitOps = require('../gitOps.cjs');
    const spyGit = {
      ...gitOps,
      // Step 1 fetches the integration branch: record the environment gh would see, then stop.
      fetchBranch: () => {
        seen.push({ repo: process.env.GH_REPO, host: process.env.GH_HOST });
        throw new Error('stop after binding');
      },
    };
    const githubOps = require('../githubOps.cjs');
    const deps = {
      gitOps: spyGit,
      githubOps: {
        ...githubOps,
        remoteRepo: () => 'o/r',
        ghDefaultRepo: () => 'o/r',
        githubHost: () => 'github.com',
        remoteIdentity: (name) => (name === 'origin' ? 'github.com/o/r' : 'ghes.example.com/o/r'),
      },
    };
    const result = await agent.releasePhase2({
      repoRoot: root,
      prNumber: 10,
      repo: 'o/r',
      remote: 'release',
      deps,
    });
    assert.equal(result.status, 'failed');
    assert.deepEqual(seen, [{ repo: 'ghes.example.com/o/r', host: 'ghes.example.com' }]);
  });

  it('refuses a GH_REPO that names another host', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('gh-repo-host');
    const githubOps = require('../githubOps.cjs');
    const deps = {
      githubOps: {
        ...githubOps,
        remoteRepo: () => 'o/r',
        remoteIdentity: () => 'github.com/o/r',
      },
    };
    await withEnv({ GH_REPO: 'ghes.example.com/o/r' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, deps });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /use the same repository for git and gh/);
    });
  });

  it('refuses a two-part GH_REPO whose GH_HOST is another host than the release remote', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('gh-repo-two-part-host');
    const seen = [];
    const gitOps = require('../gitOps.cjs');
    const spyGit = {
      ...gitOps,
      // Step 1 fetches the integration branch: record the environment gh would see, then stop.
      fetchBranch: () => {
        seen.push({ repo: process.env.GH_REPO, host: process.env.GH_HOST });
        throw new Error('stop after binding');
      },
    };
    const githubOps = require('../githubOps.cjs');
    const deps = {
      gitOps: spyGit,
      githubOps: {
        ...githubOps,
        remoteRepo: () => 'o/r',
        remoteIdentity: () => 'github.com/o/r',
      },
    };
    // A two-part override carries no host: it resolves on the CLI's host, which is not the remote's.
    await withEnv({ GH_REPO: 'o/r', GH_HOST: 'ghes.example.com' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, deps });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /GH_REPO is o\/r/);
      assert.deepEqual(seen, [], 'nothing ran after the refusal');
    });
  });

  it('refuses a two-part GH_REPO that the CLI resolves on another host than the release remote', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('gh-repo-two-part-cli-host');
    const seen = [];
    const gitOps = require('../gitOps.cjs');
    const spyGit = {
      ...gitOps,
      // Step 1 fetches the integration branch: record the environment gh would see, then stop.
      fetchBranch: () => {
        seen.push({ repo: process.env.GH_REPO, host: process.env.GH_HOST });
        throw new Error('stop after binding');
      },
    };
    const githubOps = require('../githubOps.cjs');
    const deps = {
      gitOps: spyGit,
      githubOps: {
        ...githubOps,
        remoteRepo: () => 'o/r',
        remoteIdentity: () => 'github.com/o/r',
      },
    };
    // A two-part override carries no host: it resolves on the CLI's host, which is not the remote's.
    await withEnv({ GH_REPO: 'o/r', GH_REPO_URL: 'https://ghes.example.com/o/r' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, deps });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /GH_REPO is o\/r/);
      assert.deepEqual(seen, [], 'nothing ran after the refusal');
    });
  });

  it('binds gh to the release remote even when the gh default repository is on another host', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('gh-default-host');
    const seen = [];
    const gitOps = require('../gitOps.cjs');
    const spyGit = {
      ...gitOps,
      // Step 1 fetches the integration branch: record the environment gh would see, then stop.
      fetchBranch: () => {
        seen.push({ repo: process.env.GH_REPO, host: process.env.GH_HOST });
        throw new Error('stop after binding');
      },
    };
    const githubOps = require('../githubOps.cjs');
    const deps = {
      gitOps: spyGit,
      githubOps: {
        ...githubOps,
        remoteRepo: () => 'o/r',
        remoteIdentity: () => 'github.com/o/r',
        ghDefaultRepo: () => 'o/r',
        // The same owner/name, selected on a GHES host by `gh repo set-default`.
        ghDefaultHost: () => 'ghes.example.com',
      },
    };
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, deps });
    assert.equal(result.status, 'failed');
    assert.deepEqual(seen, [{ repo: 'github.com/o/r', host: 'github.com' }]);
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('filters discovered pull requests by their full head repository', async () => {
    const { root } = makeReleaseRepo('head-repo-filter');
    const githubOps = require('../githubOps.cjs');
    const pull = (number, fullName) => ({
      number,
      url: `https://github.com/${fullName}/pull/${number}`,
      title: 'Release',
      state: 'open',
      mergedAt: null,
      draft: false,
      mergeCommit: null,
      baseRefName: 'main',
      headRefName: 'develop',
      headRepository: { nameWithOwner: fullName },
      headRepositoryOwner: { login: 'acme' },
    });
    // acme:develop matches both repositories server-side: the fork shares the owner.
    const pulls = [pull(21, 'acme/project-fork'), pull(22, 'acme/project')];
    await withEnv({ GH_PULLS_OPEN: JSON.stringify(pulls) }, async () => {
      const found = githubOps.findOpenPullRequest({
        base: 'main',
        head: 'develop',
        headRepository: 'acme/project',
        cwd: root,
      });
      assert.deepEqual(
        found.map((entry) => entry.number),
        [22]
      );
    });
  });

  it('creates the pull request from the given head repository', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('create-head-repo');
    const githubOps = require('../githubOps.cjs');
    // The gh target (x/y) differs from the validated head: the REST path is
    // used with that head owner/repository, and its answer is returned.
    await withEnv(
      {
        GH_PULLS_CREATED: JSON.stringify({
          number: 77,
          html_url: 'https://github.com/x/y/pull/77',
        }),
      },
      async () => {
        const created = githubOps.createPullRequest(
          {
            title: 't',
            body: 'b',
            base: 'main',
            head: 'develop',
            headRepository: 'upstream/upstream-repo',
          },
          { cwd: root }
        );
        assert.equal(created.number, 77);
        // The created PR must name the validated head, not origin.
        const calls = ghCalls();
        assert.match(calls, /api repos\/x\/y\/pulls/);
        assert.match(calls, /head=upstream:develop/);
        assert.match(calls, /head_repo=upstream-repo/);
      }
    );
  });

  it('uses the gh repository for links when the remote has no slug', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('links-gh-identity');
    // The bare remote is a local path: no slug comes from git, so the CLI's
    // resolved identity (x/y in the stub) must supply the compare link.
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10 });
    assert.equal(result.status, 'success', result.message);
    assert.match(result.releaseNotes.compareLink, /github\.com\/x\/y\/compare\//);
  });

  it('uses the CLI host for links when the remote has no host', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('links-gh-host');
    // The bare remote is a local path: the CLI's host supplies the web base.
    await withEnv({ GH_REPO_URL: 'https://ghe.example.com/x/y' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10 });
      assert.equal(result.status, 'success', result.message);
      assert.match(result.releaseNotes.compareLink, /ghe\.example\.com\/x\/y\/compare\//);
    });
  });

  it('marks a SemVer pre-release as a GitHub pre-release', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('prerelease', { version: '1.1.0-rc.1' });
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
    assert.equal(result.status, 'success', result.message);
    assert.match(ghCalls(), /release create v1\.1\.0-rc\.1 .*--prerelease(?:\s|$)/);
  });

  it('refuses to merge when the integration branch could be deleted', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('delete-on-merge');
    await withEnv({ GH_DELETE_BRANCH_ON_MERGE: '1', GH_BRANCH_PROTECTED: 'false' }, async () => {
      // The preview refuses too, not only the live merge.
      const preview = await agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        dryRun: true,
      });
      assert.equal(preview.status, 'failed');
      assert.match(preview.message, /could be deleted/);

      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /could be deleted/);
    });
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('refuses to merge an open production PR when the branch could be deleted', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('open-pr-deletion');
    // Production already contains the integration, but a PR is still open.
    git(['push', '-q', 'origin', 'develop:main'], root);
    const openPr = JSON.stringify([
      {
        number: 11,
        url: 'https://github.com/x/y/pull/11',
        title: 'Release',
        state: 'open',
        mergeCommit: null,
        mergedAt: null,
        baseRefName: 'main',
        headRefName: 'develop',
        headRepository: { nameWithOwner: 'x/y' },
        headRepositoryOwner: { login: 'x' },
      },
    ]);
    await withEnv(
      { GH_PULLS_OPEN: openPr, GH_DELETE_BRANCH_ON_MERGE: '1', GH_BRANCH_PROTECTED: 'false' },
      async () => {
        const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
        assert.equal(result.status, 'failed');
        assert.match(result.message, /could be deleted/);
      }
    );
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('refuses to merge when protection allows deleting the integration branch', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('delete-allowed');
    await withEnv(
      {
        GH_DELETE_BRANCH_ON_MERGE: '1',
        GH_BRANCH_PROTECTED: 'true',
        GH_PROTECTION_ALLOW_DELETIONS: '1',
      },
      async () => {
        const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
        assert.equal(result.status, 'failed');
        assert.match(result.message, /could be deleted/);
      }
    );
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('refuses to merge when deletion protection is unknown', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('delete-protection-unknown');
    await withEnv(
      {
        GH_DELETE_BRANCH_ON_MERGE: '1',
        GH_BRANCH_PROTECTED: 'true',
        GH_PROTECTION_OMIT_ALLOW_DELETIONS: '1',
      },
      async () => {
        const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
        assert.equal(result.status, 'failed');
        // An omitted setting is unknown, not "deletion blocked".
        assert.match(result.message, /could be deleted/);
      }
    );
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('refuses to publish a draft when no promotion verifies it', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('draft-no-promotion');
    // Nothing to promote: production already contains integration.
    git(['push', '-q', 'origin', 'develop:main'], root);
    await withEnv({ GH_RELEASE_EXISTS: '1', GH_RELEASE_DRAFT: '1' }, async () => {
      // The preview refuses the same publication the live run does.
      const preview = await agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        publishDraft: true,
        dryRun: true,
      });
      assert.equal(preview.status, 'failed');
      assert.match(preview.message, /no production promotion verifies it/);

      const result = await agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        publishDraft: true,
      });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /no production promotion verifies it/);
      // Manual publication would bypass the checks the refusal enforces.
      assert.match(result.message, /pass productionPrNumber/);
      assert.doesNotMatch(result.message, /publish it manually/);
    });
    assert.doesNotMatch(ghCalls(), /release edit/);
  });

  it('ignores local replacement objects when reading the release', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('replace-objects');
    const releaseHead = git(['rev-parse', 'develop'], root);
    // A replacement commit whose tree has no 1.1.0 changelog section.
    fs.writeFileSync(path.join(root, 'CHANGELOG.md'), '# Changelog\n');
    git(['add', '-A'], root);
    git(['commit', '-qm', 'chore: replacement'], root);
    git(['replace', releaseHead, git(['rev-parse', 'HEAD'], root)], root);
    try {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'success', result.message);
    } finally {
      git(['replace', '-d', releaseHead], root);
    }
  });

  it('reports only an observed remote tag when the release already exists', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('release-report-only');
    // Production already contains the release and the release exists, but no tag does.
    git(['push', '-q', 'origin', 'develop:main'], root);
    await withEnv({ GH_RELEASE_EXISTS: '1' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'success', result.message);
      assert.equal(result.release.existing, true);
      assert.equal(result.tag.commit, null);
      // Nothing was released by this run: automation reads the first line.
      assert.match(
        result.message,
        /^Found v1\.1\.0: its release already existed and was left unchanged\./
      );
    });
  });

  it('does not call a reported tag verified without a promotion', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('release-report-tag');
    // Production already contains the release and the release exists: the run
    // only reports it. An observed tag is not proof that a promotion verified it.
    git(['push', '-q', 'origin', 'develop:main'], root);
    git(['tag', '-a', 'v1.1.0', '-m', 'release', 'main'], root);
    git(['push', '-q', 'origin', 'v1.1.0'], root);
    // The tag names the older local main, while production moved to develop:
    // a truthy assertion would also accept the newer production commit.
    const tagged = git(['rev-parse', 'v1.1.0^{}'], root);
    assert.notEqual(git(['rev-parse', 'origin/main'], root), tagged);
    await withEnv({ GH_RELEASE_EXISTS: '1' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'success', result.message);
      assert.equal(result.tag.commit, tagged);
      // Reported and untouched - not a promotion the run verified.
      assert.equal(result.tag.existing, true);
      assert.equal(result.tag.created, false);
      assert.match(result.tag.message, /already exists; leaving its tag and release unchanged/);
      assert.match(result.message, /^Found v1\.1\.0:/);
    });
  });

  it('refuses the merge when a required check turns skipped after readiness', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('required-check-skipped');
    const githubOps = require('../githubOps.cjs');
    let reads = 0;
    const deps = {
      githubOps: {
        ...githubOps,
        // Readiness sees a success; a later read (the final merge gate) does not.
        getCommitChecks: () => {
          reads += 1;
          return [
            {
              name: 'tests',
              status: 'COMPLETED',
              conclusion: reads === 1 ? 'SUCCESS' : 'SKIPPED',
            },
          ];
        },
      },
    };
    const result = await agent.releasePhase2({
      repoRoot: root,
      prNumber: 10,
      repo: 'o/r',
      requiredChecks: ['tests'],
      deps,
    });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /tests \(not successful\)/);
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('compares a maintenance release against the previous lower tag', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('maintenance-compare');
    // A newer release is on production: it is not this release's previous tag,
    // or the compare link would run backwards.
    git(['checkout', '-q', 'main'], root);
    git(['tag', '-a', 'v2.0.0', '-m', 'v2.0.0'], root);
    git(['push', '-q', 'origin', 'v2.0.0'], root);
    git(['checkout', '-q', 'develop'], root);
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
    assert.equal(result.status, 'success', result.message);
    assert.match(
      result.releaseNotes.compareLink,
      /compare\/refs\/tags\/v1\.0\.0\.\.\.refs\/tags\/v1\.1\.0$/
    );
  });

  it('refuses a local tag that does not point at a commit', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('local-tree-tag');
    // A tag can name any object; a tree is not a release commit.
    git(['tag', 'v1.1.0', git(['rev-parse', 'HEAD^{tree}'], root)], root);
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /local tag v1\.1\.0 does not point at a commit/);
  });

  it('refuses a local-only tag without a verified production merge', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('local-tag-no-promotion');
    // main fast-forwards to develop: nothing to promote, no production PR.
    git(['push', '-q', 'origin', 'develop:main'], root);
    git(['tag', '-a', 'v1.1.0', '-m', 'local only'], root);
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /exists only locally/);
    assert.doesNotMatch(git(['ls-remote', '--tags', 'origin'], root), /refs\/tags\/v1\.1\.0/);
  });

  it('refuses when the repository disallows merge commits', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('no-merge-commit');
    await withEnv({ GH_ALLOW_MERGE_COMMIT: 'false' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /does not allow merge commits/);
    });
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('refuses when the merge-commit setting cannot be read', async () => {
    // GitHub omits allow_merge_commit for a token without contents:write:
    // an absent value is unknown, not enabled.
    resetGhLog();
    const { root } = makeReleaseRepo('unknown-merge-commit');
    await withEnv({ GH_ALLOW_MERGE_COMMIT: 'omit' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /Cannot confirm that the repository allows merge commits/);
    });
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('reuses an open production PR from discovery', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('discovery-open');
    const openPr = JSON.stringify([
      {
        number: 11,
        url: 'https://github.com/x/y/pull/11',
        title: 'Release',
        state: 'open',
        mergeCommit: null,
        mergedAt: null,
        baseRefName: 'main',
        headRefName: 'develop',
        headRepository: { nameWithOwner: 'x/y' },
        headRepositoryOwner: { login: 'x' },
      },
    ]);
    await withEnv({ GH_PULLS_OPEN: openPr }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'success', result.message);
      assert.equal(result.productionPr.existing, true);
      assert.doesNotMatch(ghCalls(), /pr create/);
    });
  });

  it('tags a no-op promotion merged as a single-parent commit', async () => {
    resetGhLog();
    const { root, bare } = makeReleaseRepo('noop-merge');
    // Production already contains the integration, and the open PR is still
    // merged: git records that no-op merge with a single parent.
    git(['push', '-q', 'origin', 'develop:main'], root);
    const openPr = JSON.stringify([
      {
        number: 11,
        url: 'https://github.com/x/y/pull/11',
        title: 'Release',
        state: 'open',
        mergeCommit: null,
        mergedAt: null,
        baseRefName: 'main',
        headRefName: 'develop',
        headRepository: { nameWithOwner: 'x/y' },
        headRepositoryOwner: { login: 'x' },
      },
    ]);
    await withEnv({ GH_PULLS_OPEN: openPr }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'success', result.message);
    });
    assert.match(ghCalls(), /pr merge/);
    // A no-op merge still tags: annotated, on production's resulting commit.
    const remoteGit = (...args) => git(['--git-dir', bare, ...args], root);
    assert.equal(remoteGit('cat-file', '-t', 'refs/tags/v1.1.0'), 'tag');
    assert.equal(
      remoteGit('rev-parse', 'refs/tags/v1.1.0^{}'),
      remoteGit('rev-parse', 'refs/heads/main')
    );
  });

  it('ignores a fork production PR when the remote identity is unknown', async () => {
    // With a local-path remote, gitRepo is empty: the GH_REPO identity still
    // refuses a head from another repository instead of accepting any PR.
    resetGhLog();
    const { root } = makeReleaseRepo('fork-production-pr');
    const openPr = JSON.stringify([
      {
        number: 11,
        url: 'https://github.com/x/y/pull/11',
        title: 'Release',
        state: 'open',
        mergeCommit: null,
        mergedAt: null,
        baseRefName: 'main',
        headRefName: 'develop',
        headRepository: { nameWithOwner: 'someone/fork' },
        headRepositoryOwner: { login: 'someone' },
      },
    ]);
    await withEnv(
      { GH_PULLS_OPEN: openPr, GH_REPO: 'o/r', GH_PR_CREATE_URL: 'https://github.com/x/y/pull/12' },
      async () => {
        const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
        // The fork's PR is not reused; a new production PR is created instead.
        assert.ok(result.productionPr, `a production PR is reported: ${result.message}`);
        assert.equal(result.productionPr.number, 12);
        assert.match(ghCalls(), /pr create/);
        // Only the created PR is merged: the fork's PR is never touched.
        assert.match(ghCalls(), /pr merge 12/);
        assert.doesNotMatch(ghCalls(), /pr merge 11/);
      }
    );
  });

  it('refuses a closed, unmerged production PR before planning the merge', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('closed-production-pr');
    await withEnv({ GH_PRODUCTION_PR_STATE: 'CLOSED' }, async () => {
      // The preview and the live run refuse alike.
      const preview = await agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        productionPrNumber: 11,
        dryRun: true,
      });
      assert.equal(preview.status, 'failed');
      assert.match(preview.message, /closed without being merged/);

      const result = await agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        productionPrNumber: 11,
      });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /closed without being merged/);
    });
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('reports a draft production PR as blocked and never merges it', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('draft-production-pr');
    await withEnv({ GH_PRODUCTION_PR_STATE: 'OPEN', GH_PRODUCTION_PR_DRAFT: '1' }, async () => {
      // The preview names the draft as blocked instead of planning its merge.
      const preview = await agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        productionPrNumber: 11,
        dryRun: true,
      });
      assert.equal(preview.status, 'success', preview.message);
      const planned = preview.steps.map((entry) => entry.step).join('\n');
      assert.match(planned, /draft; it must be marked ready/);
      // The preview must not promise a publication the live run would block.
      assert.match(planned, /would be published after PR #11 is marked ready/);
      assert.doesNotMatch(planned, /^Would publish release/m);
      // The live run refuses before merging.
      const result = await agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        productionPrNumber: 11,
      });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /draft; mark it ready/);
    });
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('reports a remote tag whose target is unavailable', () => {
    const { root, bare } = makeReleaseRepo('unavailable-tag');
    // A commit and tag created in another checkout, pushed to the remote.
    const other = path.join(tmp, 'unavailable-source');
    cp.execFileSync('git', ['clone', '-q', '--template=', bare, other]);
    git(['config', 'user.email', 't@example.com'], other);
    git(['config', 'user.name', 'T'], other);
    fs.writeFileSync(path.join(other, 'remote.txt'), 'x\n');
    git(['add', '-A'], other);
    git(['commit', '-qm', 'remote only'], other);
    git(['tag', '-a', 'remote-only', '-m', 'remote'], other);
    git(['push', '-q', 'origin', 'HEAD:refs/heads/throwaway', 'remote-only'], other);

    const gitOps = require('../gitOps.cjs');
    const info = gitOps.remoteTagInfo('remote-only', 'origin', root);
    assert.equal(info.target, 'unavailable');
    assert.throws(
      () => gitOps.remoteTagCommit('remote-only', 'origin', root),
      /fetch tags and retry/
    );
  });

  it('distinguishes a non-commit remote tag from an unavailable one', () => {
    const { root } = makeReleaseRepo('non-commit-tag');
    const blob = cp
      .execFileSync('git', ['hash-object', '-w', '--stdin'], {
        cwd: root,
        input: 'x\n',
        encoding: 'utf8',
      })
      .trim();
    git(['tag', 'odd', blob], root);
    git(['push', '-q', 'origin', 'odd'], root);
    const gitOps = require('../gitOps.cjs');
    const info = gitOps.remoteTagInfo('odd', 'origin', root);
    assert.equal(info.target, 'non-commit');
    assert.throws(() => gitOps.remoteTagCommit('odd', 'origin', root), /not a commit/);
  });

  it('does not read a permission error as "no protection" from a 404 in the branch name', async () => {
    const { root } = makeReleaseRepo('protection-status');
    const githubOps = require('../githubOps.cjs');
    // The request path contains the branch name: maintenance/404 must not turn
    // an HTTP 403 into "unprotected".
    await withEnv(
      { GH_PROTECTION_ERROR: '(HTTP 403)', GH_DELETE_BRANCH_ON_MERGE: '1' },
      async () => {
        assert.throws(
          () => githubOps.getBranchMergeSafety('maintenance/404', { cwd: root }),
          /403/
        );
        assert.throws(() => githubOps.getMergeQueueMethod('maintenance/404', { cwd: root }), /403/);
      }
    );
    // A real 404 still means no classic protection.
    await withEnv(
      { GH_PROTECTION_ERROR: '(HTTP 404)', GH_DELETE_BRANCH_ON_MERGE: '1' },
      async () => {
        const safety = githubOps.getBranchMergeSafety('maintenance/404', { cwd: root });
        assert.equal(safety.blocksDeletion, false);
        assert.equal(githubOps.getMergeQueueMethod('maintenance/404', { cwd: root }), '');
      }
    );
    // An active ruleset that blocks deletion is protection too.
    await withEnv(
      {
        GH_PROTECTION_ERROR: '(HTTP 404)',
        GH_DELETE_BRANCH_ON_MERGE: '1',
        // --paginate concatenates one JSON array per page: the deletion rule
        // is on the second page.
        GH_MERGE_QUEUE_RULES: '[{"type":"required_reviews"}][{"type":"deletion"}]',
      },
      async () => {
        const safety = githubOps.getBranchMergeSafety('maintenance/404', { cwd: root });
        assert.equal(safety.blocksDeletion, true);
      }
    );
    // GitHub enforces both layers: a ruleset counts even when classic
    // protection is present and allows deletion.
    await withEnv(
      {
        GH_DELETE_BRANCH_ON_MERGE: '1',
        GH_PROTECTION_ALLOW_DELETIONS: '1',
        GH_MERGE_QUEUE_RULES: JSON.stringify([{ type: 'deletion' }]),
      },
      async () => {
        const safety = githubOps.getBranchMergeSafety('maintenance/404', { cwd: root });
        assert.equal(safety.blocksDeletion, true);
      }
    );
  });

  it('does not read deletion protection when automatic deletion is off', async () => {
    const { root } = makeReleaseRepo('protection-skip');
    const githubOps = require('../githubOps.cjs');
    await withEnv({ GH_PROTECTION_ERROR: '(HTTP 403)' }, async () => {
      // The caller does not use blocksDeletion when deletion is off, so the
      // admin-only read is skipped and its error cannot fail the merge.
      const safety = githubOps.getBranchMergeSafety('main', { cwd: root });
      assert.equal(safety.deleteOnMerge, false);
      assert.equal(safety.blocksDeletion, false);
    });
  });

  it('refuses to enqueue the promotion on a merge queue', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('merge-queue');
    // gh pr merge only enqueues when a queue applies, whatever its method.
    for (const method of ['SQUASH', 'REBASE', 'MERGE']) {
      const rules = JSON.stringify([{ type: 'merge_queue', parameters: { merge_method: method } }]);
      await withEnv({ GH_MERGE_QUEUE_RULES: rules }, async () => {
        const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
        assert.equal(result.status, 'failed');
        assert.match(result.message, new RegExp(`merge queue \\(${method.toLowerCase()}\\)`));
        if (method === 'MERGE') {
          // Only a merge-commit queue can produce the commit the retry verifies.
          assert.match(result.message, /Merge the promotion PR through the queue/);
        } else {
          assert.doesNotMatch(result.message, /Merge the promotion PR through the queue/);
          assert.match(result.message, /does not produce a merge commit/);
        }
      });
    }
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('refuses a remote with more than one push destination', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('multi-push');
    git(['remote', 'set-url', '--push', 'origin', 'https://github.com/a/one.git'], root);
    git(['remote', 'set-url', '--add', '--push', 'origin', 'https://github.com/b/two.git'], root);
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10 });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /multiple push destinations/);
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('resumes tagging after a tag-push failure with the production PR number', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('tag-push-retry-after-failure');
    const gitOps = require('../gitOps.cjs');
    const failingPush = {
      ...gitOps,
      pushTag: () => {
        throw new Error('network down');
      },
    };
    const first = await agent.releasePhase2({
      repoRoot: root,
      prNumber: 10,
      repo: 'o/r',
      deps: { gitOps: failingPush },
    });
    assert.equal(first.status, 'failed');
    assert.match(first.message, /network down/);
    // The annotated tag exists locally but never reached the remote.
    assert.equal(git(['tag', '--list', 'v1.1.0'], root), 'v1.1.0');
    // Develop moves on: the retry resumes the recorded promotion revision.
    fs.appendFileSync(path.join(root, 'README.md'), 'later work\n');
    git(['add', '-A'], root);
    git(['commit', '-qm', 'feat: later work'], root);
    git(['push', '-q', 'origin', 'develop'], root);

    const second = await agent.releasePhase2({
      repoRoot: root,
      prNumber: 10,
      repo: 'o/r',
      productionPrNumber: 11,
    });
    assert.equal(second.status, 'success', second.message);
    assert.equal(second.tag.existing, true);
    assert.equal(second.tag.created, false);
    assert.equal(second.steps.filter((entry) => entry.status === 'in-progress').length, 0);
    assert.match(git(['ls-remote', '--tags', 'origin'], root), /refs\/tags\/v1\.1\.0/);
  });

  it('stops before production when the changelog section is missing', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('missing-section');
    fs.writeFileSync(
      path.join(root, 'CHANGELOG.md'),
      '# Changelog\n\n## [1.0.0] - 2026-08-24\n\n### Added\n\n- First release.\n'
    );
    git(['add', 'CHANGELOG.md'], root);
    git(['commit', '-qm', 'chore: drop the release section'], root);
    git(['push', '-q', 'origin', 'develop'], root);

    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /No changelog section for 1\.1\.0/);
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('drops a definition too large for the release body instead of failing', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('notes-huge-definition');
    // A definition used by an item, too large for the release body budget.
    fs.appendFileSync(
      path.join(root, 'CHANGELOG.md'),
      `- See [g][g].\n\n[g]: https://example.com/${'x'.repeat(126000)}\n`
    );
    git(['add', '-A'], root);
    git(['commit', '-qm', 'docs: huge definition'], root);
    git(['push', '-q', 'origin', 'develop'], root);
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
    assert.equal(result.status, 'success', result.message);
    // The definition does not fit: it is dropped and the notes are condensed.
    assert.equal(result.releaseNotes.condensed, true);
    assert.doesNotMatch(fs.readFileSync(`${ghLog}.notes`, 'utf8'), /x{1000}/);
  });

  it('reports an inconclusive verification after un-drafting', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('draft-unverified');
    const githubOps = require('../githubOps.cjs');
    const deps = {
      githubOps: {
        ...githubOps,
        publishRelease: () => ({
          edited: true,
          verified: false,
          // What the real helper returns when the follow-up read throws:
          // no release object, but the URL the edit itself printed.
          release: null,
          url: 'https://github.com/x/y/releases/tag/v1.1.0',
          verificationError: 'gh read failed',
        }),
      },
    };
    await withEnv({ GH_RELEASE_EXISTS: '1', GH_RELEASE_DRAFT: '1' }, async () => {
      const result = await agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        publishDraft: true,
        deps,
      });
      assert.equal(result.status, 'success', result.message);
      assert.equal(result.release.published, true);
      assert.equal(result.release.verified, false);
      assert.equal(result.release.verificationError, 'gh read failed');
      assert.equal(result.release.url, 'https://github.com/x/y/releases/tag/v1.1.0');
      assert.match(result.message, /could not be verified/);
    });
  });

  it('stops when the production PR is not merged after the merge call', async () => {
    resetGhLog();
    const { root, bare } = makeReleaseRepo('merge-unconfirmed');
    const productionBefore = git(['--git-dir', bare, 'rev-parse', 'main'], root);
    await withEnv({ GH_MERGE_UNMERGED: '1' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /not merged yet/);
    });
    // The queued merge did not land: production keeps its original head.
    assert.equal(git(['--git-dir', bare, 'rev-parse', 'main'], root), productionBefore);
    assert.equal(git(['tag', '--list', 'v1.1.0'], root), '');
  });

  it('filters by head repository even without a head branch', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('find-pr-head-repo');
    const githubOps = require('../githubOps.cjs');
    // The stub ignores --jq: entries are already in the projected shape.
    const forkPr = {
      number: 1,
      headRefName: 'main',
      headRepository: { nameWithOwner: 'fork/project' },
    };
    const ownPr = { number: 2, headRefName: 'main', headRepository: { nameWithOwner: 'o/r' } };
    await withEnv({ GH_PULLS_OPEN: JSON.stringify([forkPr, ownPr]) }, async () => {
      const found = githubOps.findPullRequest({ base: 'main', headRepository: 'o/r', cwd: root });
      // A fork's PR must not be returned just because no head branch was given.
      assert.deepEqual(
        found.map((pull) => pull.number),
        [2]
      );
    });
  });

  it('refuses a VERSION that is not a regular file', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('version-symlink');
    git(['checkout', '-q', 'develop'], root);
    fs.rmSync(path.join(root, 'VERSION'));
    // A symlink whose stored target looks like a version is not a VERSION file.
    fs.symlinkSync('1.1.0', path.join(root, 'VERSION'));
    git(['add', '-A'], root);
    git(['commit', '-qm', 'chore: symlink VERSION'], root);
    git(['push', '-q', 'origin', 'develop'], root);
    const mergeSha = git(['rev-parse', 'develop'], root);
    await withEnv({ GH_PHASE1_MERGE: mergeSha }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, dryRun: true });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /not a regular file/);
    });
  });

  it('refuses a checkout with an active Git graft', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('grafted-history');
    // A graft rewrites parents for every ancestry walk, so drift checks would
    // read a history the repository does not have.
    fs.mkdirSync(path.join(root, '.git', 'info'), { recursive: true });
    fs.writeFileSync(
      path.join(root, '.git', 'info', 'grafts'),
      `${git(['rev-parse', 'develop'], root)} ${git(['rev-parse', 'main'], root)}\n`
    );
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, dryRun: true });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /active Git graft/);
  });

  it('keeps local-only tags when fetching branches', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('fetch-prune-tags');
    git(['config', 'fetch.prune', 'true'], root);
    git(['config', 'fetch.pruneTags', 'true'], root);
    git(['tag', 'local-only'], root);
    const result = await agent.releasePhase2({
      repoRoot: root,
      prNumber: 10,
      repo: 'o/r',
      dryRun: true,
    });
    assert.equal(result.status, 'success', result.message);
    // The preview fetches branches; it must not prune tags against the remote.
    assert.equal(git(['tag', '--list', 'local-only'], root), 'local-only');
  });

  it('refuses conflicting local and remote tags before merging production', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('tag-conflict');
    // The remote tag is on the first release, the local tag on the new one.
    git(['tag', '-a', 'v1.1.0', '-m', 'remote', 'v1.0.0^{commit}'], root);
    git(['push', '-q', 'origin', 'v1.1.0'], root);
    git(['tag', '-d', 'v1.1.0'], root);
    git(['tag', '-a', 'v1.1.0', '-m', 'local', 'origin/develop'], root);

    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /refusing to merge production/);
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('previews a no-op promotion PR instead of judging the tag against null', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('dry-noop-pr');
    // Production already contains the integration, a PR is still open, and the
    // release tag already exists on production: the preview must defer the tag
    // decision to the merge, not refuse with "not at the release commit null".
    git(['push', '-q', 'origin', 'develop:main'], root);
    // The remote production tip, not the stale local main: the no-op promotion
    // keeps production where it is, so the tag must sit on that commit.
    const production = git(['rev-parse', 'origin/main'], root);
    git(['tag', '-a', 'v1.1.0', '-m', 'release', production], root);
    assert.equal(git(['rev-parse', 'v1.1.0^{}'], root), production);
    git(['push', '-q', 'origin', 'v1.1.0'], root);
    const openPr = JSON.stringify([
      {
        number: 11,
        url: 'https://github.com/x/y/pull/11',
        title: 'Release',
        state: 'open',
        mergeCommit: null,
        mergedAt: null,
        baseRefName: 'main',
        headRefName: 'develop',
        headRepository: { nameWithOwner: 'x/y' },
        headRepositoryOwner: { login: 'x' },
      },
    ]);
    await withEnv({ GH_PULLS_OPEN: openPr }, async () => {
      // Merging the open PR would create a commit the existing tag cannot
      // point at: both modes refuse before the merge, not with a null tag.
      for (const dryRun of [true, false]) {
        const result = await agent.releasePhase2({
          repoRoot: root,
          prNumber: 10,
          repo: 'o/r',
          dryRun,
        });
        assert.equal(result.status, 'failed', result.message);
        assert.match(result.message, /refusing to merge production/);
        assert.doesNotMatch(result.message, /release commit null/);
      }
    });
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('refuses to report a draft release as published', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('draft-release');
    await withEnv({ GH_RELEASE_EXISTS: '1', GH_RELEASE_DRAFT: '1' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /exists as a draft/);
      assert.match(result.message, /publishDraft: true/);
    });
  });

  it('refuses to publish a draft another operator already published', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('draft-published-elsewhere');
    // The first three release reads see a draft; another operator then publishes it.
    await withEnv(
      { GH_RELEASE_EXISTS: '1', GH_RELEASE_DRAFT: '1', GH_RELEASE_DRAFT_READS: '3' },
      async () => {
        const result = await agent.releasePhase2({
          repoRoot: root,
          prNumber: 10,
          repo: 'o/r',
          publishDraft: true,
        });
        assert.equal(result.status, 'failed');
        assert.match(result.message, /no longer a draft/);
      }
    );
    assert.doesNotMatch(ghCalls(), /release edit/);
  });

  it('dryRun reports a draft release instead of refusing it', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('draft-dry-run');
    await withEnv({ GH_RELEASE_EXISTS: '1', GH_RELEASE_DRAFT: '1' }, async () => {
      const result = await agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        dryRun: true,
      });
      assert.equal(result.status, 'success', result.message);
      assert.equal(result.release.draft, true);
      assert.ok(
        result.steps.some((entry) => /Draft release v1\.1\.0 exists/.test(entry.step)),
        'a step reports the draft release'
      );
    });
  });

  it('dryRun refuses a vanished release when no promotion verifies it', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('dry-run-vanished-release');
    // Nothing to promote: main already contains develop, so no production PR exists.
    git(['push', '-q', 'origin', 'develop:main'], root);
    const githubOps = require('../githubOps.cjs');
    let reads = 0;
    const deps = {
      githubOps: {
        ...githubOps,
        // Present for the preflight and the tag decision, gone at publication.
        getRelease: () =>
          ++reads <= 2
            ? {
                tagName: 'v1.1.0',
                isDraft: false,
                url: 'https://github.com/x/y/releases/tag/v1.1.0',
              }
            : null,
      },
    };
    const result = await agent.releasePhase2({
      repoRoot: root,
      prNumber: 10,
      repo: 'o/r',
      dryRun: true,
      deps,
    });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /refusing to recreate/);
    assert.doesNotMatch(result.message, /Would publish/);
  });

  it('refuses to create a release when the tag moved after the tag step', async () => {
    // The last tag read before creation sees a moved tag: the pre-create check
    // must refuse rather than let --verify-tag accept the existing tag.
    resetGhLog();
    const { root } = makeReleaseRepo('tag-moved-before-release');
    const gitOps = require('../gitOps.cjs');
    let reads = 0;
    const deps = {
      gitOps: {
        ...gitOps,
        // Reads 1-3 are the pre-merge and tag-step checks; the 4th is the pre-create one.
        remoteTagInfo: (...args) =>
          ++reads >= 4
            ? { commit: '0'.repeat(40), annotated: true }
            : gitOps.remoteTagInfo(...args),
      },
    };
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r', deps });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /refusing to create the release/);
    assert.doesNotMatch(ghCalls(), /release create/);
  });

  it('refuses to publish a draft another operator already published', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('draft-raced');
    const githubOps = require('../githubOps.cjs');
    let reads = 0;
    const deps = {
      githubOps: {
        ...githubOps,
        // The preflight, the tag-step re-check and the release read see the
        // draft; by the re-read before the edit another operator has published it.
        getRelease: (...args) => {
          const release = githubOps.getRelease(...args);
          return ++reads >= 4 && release ? { ...release, isDraft: false } : release;
        },
      },
    };
    await withEnv({ GH_RELEASE_EXISTS: '1', GH_RELEASE_DRAFT: '1' }, async () => {
      const result = await agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        publishDraft: true,
        deps,
      });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /no longer a draft/);
    });
    assert.doesNotMatch(ghCalls(), /release edit/);
  });

  it('refuses to publish a draft whose tag moved during the lookups', async () => {
    resetGhLog();
    const { root, bare } = makeReleaseRepo('draft-tag-moved');
    const githubOps = require('../githubOps.cjs');
    let reads = 0;
    const deps = {
      githubOps: {
        ...githubOps,
        // The first tag check passes; while the draft is re-read the tag moves.
        getRelease: (...args) => {
          const release = githubOps.getRelease(...args);
          if (++reads >= 3 && release) {
            cp.execFileSync(
              'git',
              [
                '--git-dir',
                bare,
                '-c',
                'user.name=T',
                '-c',
                'user.email=t@example.com',
                'tag',
                '-f',
                '-a',
                '-m',
                'moved',
                'v1.1.0',
                'main^',
              ],
              { cwd: root }
            );
          }
          return release;
        },
      },
    };
    await withEnv({ GH_RELEASE_EXISTS: '1', GH_RELEASE_DRAFT: '1' }, async () => {
      const result = await agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        publishDraft: true,
        deps,
      });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /refusing to publish it/);
    });
    assert.doesNotMatch(ghCalls(), /release edit/);
  });

  it('publishes a draft release when asked', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('draft-publish');
    // The draft is flagged pre-release: only an edit that sends
    // --prerelease=false can make the verification read agree.
    await withEnv(
      { GH_RELEASE_EXISTS: '1', GH_RELEASE_DRAFT: '1', GH_RELEASE_PRERELEASE: 'true' },
      async () => {
        const result = await agent.releasePhase2({
          repoRoot: root,
          prNumber: 10,
          repo: 'o/r',
          publishDraft: true,
        });
        assert.equal(result.status, 'success', result.message);
        assert.match(ghCalls(), /release edit v1\.1\.0 --draft=false/);
        // Explicit in the edit: the draft was seeded as a pre-release.
        assert.match(ghCalls(), /--prerelease=false/);
        assert.equal(result.release.published, true);
        assert.equal(result.release.verified, true);
        assert.equal(fs.readFileSync(`${ghLog}.notes`, 'utf8'), result.releaseNotes.body);
      }
    );
  });

  it('previews a draft publication without editing it', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('draft-publish-preview');
    await withEnv({ GH_RELEASE_EXISTS: '1', GH_RELEASE_DRAFT: '1' }, async () => {
      const result = await agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        publishDraft: true,
        dryRun: true,
      });
      assert.equal(result.status, 'success', result.message);
      assert.match(result.message, /Dry run/);
      // The valid draft edit path is previewed, never executed.
      assert.doesNotMatch(ghCalls(), /release edit/);
      assert.ok(
        result.steps.some((entry) => /Would publish draft release v1\.1\.0/.test(entry.step)),
        'the preview plans the draft publication'
      );
      assert.equal(result.release.published, undefined);
    });
  });

  it('builds release links for the repository receiving the release', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('fork-links');
    const githubOps = require('../githubOps.cjs');
    const deps = {
      githubOps: {
        ...githubOps,
        remoteRepo: () => 'upstream-owner/upstream-repo',
        originRepo: () => 'fork-owner/fork-repo',
        createPullRequest: () => ({ number: 11, url: 'https://github.com/x/y/pull/11' }),
      },
    };
    await withEnv({ GH_REPO: 'upstream-owner/upstream-repo' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, deps });
      assert.equal(result.status, 'success', result.message);
      assert.match(
        result.releaseNotes.compareLink,
        /^https:\/\/github\.com\/upstream-owner\/upstream-repo\/compare\//
      );
    });
  });

  it('resolves fetched branches by full ref names, not local tags', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('ref-shadow');
    // refs/tags wins over refs/remotes for a short name; the branch must still win.
    git(['tag', 'origin/develop', 'v1.0.0^{commit}'], root);
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
    assert.equal(result.status, 'success', result.message);
    assert.equal(result.version, '1.1.0');
  });

  it('dryRun merges, tags and releases nothing', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('dry-run');
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, dryRun: true });

    assert.equal(result.status, 'success', result.message);
    assert.match(result.message, /Dry run/);
    const log = ghCalls();
    assert.doesNotMatch(log, /pr create/);
    assert.doesNotMatch(log, /pr merge/);
    assert.doesNotMatch(log, /release create/);
    assert.equal(git(['tag', '--list', 'v1.1.0'], root), '');
    assert.equal(result.tag.created, false);
    assert.equal(result.productionPr.planned, true);
    assert.equal(result.mergeCommit, null);
  });

  it('dryRun after the production merge creates and pushes no tag and publishes no release', async () => {
    resetGhLog();
    const { root, bare } = makeReleaseRepo('dry-run-merged-no-tag');
    // The production merge has landed (main merged develop) but nothing is tagged yet.
    git(['fetch', '-q', 'origin'], root);
    git(['checkout', '-q', 'main'], root);
    git(['merge', '-q', '--no-ff', 'origin/develop', '-m', 'Merge develop'], root);
    git(['push', '-q', 'origin', 'main'], root);
    git(['checkout', '-q', 'develop'], root);
    git(['merge', '-q', '--ff-only', 'origin/main'], root);
    git(['push', '-q', 'origin', 'develop'], root);
    assert.equal(git(['tag', '--list', 'v1.1.0'], root), '');

    const result = await withEnv({ GH_PRODUCTION_PR_STATE: 'MERGED' }, async () =>
      agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        productionPrNumber: 11,
        dryRun: true,
      })
    );
    assert.equal(result.status, 'success', result.message);
    assert.equal(result.tag.created, false);
    assert.equal(git(['tag', '--list', 'v1.1.0'], root), '', 'no local tag');
    assert.equal(git(['--git-dir', bare, 'tag', '--list', 'v1.1.0'], root), '', 'no remote tag');
    assert.doesNotMatch(ghCalls(), /release create/);
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('refuses before merging when the production branch requires linear history', async () => {
    // The promotion is a merge commit (never a squash): a branch that requires
    // linear history would reject it only after the agent had started merging.
    for (const [label, env] of [
      ['ruleset', { GH_MERGE_QUEUE_RULES: '[{"type":"required_linear_history"}]' }],
      ['classic protection', { GH_PROTECTION_LINEAR: 'true' }],
    ]) {
      resetGhLog();
      const { root } = makeReleaseRepo(`linear-history-${label.replace(' ', '-')}`);
      const result = await withEnv(env, async () =>
        agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' })
      );
      assert.equal(result.status, 'failed', `${label}: ${result.message}`);
      assert.match(result.message, /linear history/i, label);
      assert.match(result.message, /merge commit/i, label);
      assert.doesNotMatch(ghCalls(), /pr merge/, label);
      assert.doesNotMatch(ghCalls(), /pr create/, label);
      assert.equal(git(['tag', '--list', 'v1.1.0'], root), '', label);
    }
  });

  it('promotes when GitHub says rulesets are unavailable for the repository', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('rules-unavailable');
    // A private repository on a plan without rulesets answers 403 "Upgrade to
    // GitHub Pro": no rule can exist, so it is not a failure.
    const result = await withEnv({ GH_RULES_UNAVAILABLE: '1' }, async () =>
      agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' })
    );
    assert.equal(result.status, 'success', result.message);
  });

  it('promotes on a free-plan repository where branch protection is unavailable too', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('free-plan');
    const error =
      'Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)';
    const result = await withEnv(
      { GH_RULES_UNAVAILABLE: '1', GH_PROTECTION_ERROR: error },
      async () => agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' })
    );
    assert.equal(result.status, 'success', result.message);
  });

  it('still promotes when the production branch does not require linear history', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('linear-history-off');
    const result = await withEnv({ GH_PROTECTION_LINEAR: 'false' }, async () =>
      agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' })
    );
    assert.equal(result.status, 'success', result.message);
  });

  it('leaves GH_REPO and GH_HOST as they were after concurrent calls', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('concurrent-bind');
    const gitOps = require('../gitOps.cjs');
    const seen = [];
    const deps = {
      gitOps: {
        ...gitOps,
        fetchBranch: () => {
          seen.push(process.env.GH_REPO);
          throw new Error('stop after binding');
        },
      },
    };
    git(['remote', 'set-url', 'origin', 'https://github.com/fork/y.git'], root);
    assert.equal(process.env.GH_REPO, undefined);
    assert.equal(process.env.GH_HOST, undefined);
    // Two overlapping calls: the second must not capture the first one's temporary binding.
    const results = await Promise.all([
      agent.releasePhase2({ repoRoot: root, prNumber: 10, deps }),
      agent.releasePhase2({ repoRoot: root, prNumber: 10, deps }),
    ]);
    assert.deepEqual(seen, ['github.com/fork/y', 'github.com/fork/y']);
    for (const result of results) assert.equal(result.status, 'failed');
    assert.equal(process.env.GH_REPO, undefined, 'GH_REPO restored');
    assert.equal(process.env.GH_HOST, undefined, 'GH_HOST restored');
  });

  it('refuses to merge when no check actually succeeded after readiness', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('premerge-skipped');
    const githubOps = require('../githubOps.cjs');
    let calls = 0;
    const deps = {
      githubOps: {
        ...githubOps,
        // Readiness sees a success; every later read sees only a skipped check.
        getCommitChecks: () =>
          ++calls === 1
            ? [{ name: 'tests', status: 'COMPLETED', conclusion: 'SUCCESS' }]
            : [{ name: 'tests', status: 'COMPLETED', conclusion: 'SKIPPED' }],
      },
    };
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r', deps });
    assert.equal(result.status, 'failed');
    assert.match(result.message, /no check actually succeeded/);
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('reports a changelog read failure instead of a missing section', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('changelog-read-error');
    const gitOps = require('../gitOps.cjs');
    const deps = {
      gitOps: {
        ...gitOps,
        executeGit: (args, ...rest) => {
          // The object cannot be read, though the tree still names it.
          if (
            (args.includes('cat-file') || args.includes('show')) &&
            String(args[args.length - 1]).endsWith(':CHANGELOG.md')
          ) {
            throw new Error('object is corrupt');
          }
          return gitOps.executeGit(args, ...rest);
        },
      },
    };
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r', deps });
    assert.equal(result.status, 'failed');
    // The Git error reaches the operator; it is not reported as a missing section.
    assert.match(result.message, /object is corrupt/);
    assert.doesNotMatch(result.message, /No changelog section/);
  });

  it('refuses to re-tag a published release whose tag is missing', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('published-no-tag');
    await withEnv({ GH_RELEASE_EXISTS: '1' }, async () => {
      // The preview reports the same blocked promotion as the live run.
      const preview = await agent.releasePhase2({
        repoRoot: root,
        prNumber: 10,
        repo: 'o/r',
        dryRun: true,
      });
      assert.equal(preview.status, 'failed');
      assert.match(preview.message, /tag is missing/);

      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r' });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /tag is missing/);
    });
    assert.doesNotMatch(ghCalls(), /pr merge/);
  });

  it('uses SemVer order for the local previous-tag fallback', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('local-tag-order');
    // The fixture already tags v1.0.0 on production; git's version sort would
    // rank this prerelease above it, but SemVer puts it below.
    git(['tag', 'v1.0.0-rc.1', 'v1.0.0^{commit}'], root);
    const gitOps = require('../gitOps.cjs');
    const deps = {
      gitOps: {
        ...gitOps,
        // The remote listing is unavailable: the local fallback decides.
        executeGit: (args, ...rest) => {
          if (args.includes('ls-remote')) throw new Error('offline');
          return gitOps.executeGit(args, ...rest);
        },
      },
    };
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r', deps });
    assert.equal(result.status, 'success', result.message);
    assert.match(
      result.releaseNotes.body,
      /compare\/refs\/tags\/v1\.0\.0\.\.\.refs\/tags\/v1\.1\.0/
    );
  });

  it('ignores an invalid SemVer tag as the compare base', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('invalid-semver-tag');
    // A leading zero is not valid SemVer: the tag must not become the base.
    git(['tag', 'v1.1.0-rc.01', 'v1.0.0^{commit}'], root);
    const gitOps = require('../gitOps.cjs');
    const deps = {
      gitOps: {
        ...gitOps,
        // The remote listing is unavailable: the local fallback decides.
        executeGit: (args, ...rest) => {
          if (args.includes('ls-remote')) throw new Error('offline');
          return gitOps.executeGit(args, ...rest);
        },
      },
    };
    const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10, repo: 'o/r', deps });
    assert.equal(result.status, 'success', result.message);
    assert.match(
      result.releaseNotes.body,
      /compare\/refs\/tags\/v1\.0\.0\.\.\.refs\/tags\/v1\.1\.0/
    );
  });

  it('reports a real helper error in the workflow result', async () => {
    resetGhLog();
    const { root } = makeReleaseRepo('merge-fails');
    await withEnv({ GH_MERGE_FAIL: '1' }, async () => {
      const result = await agent.releasePhase2({ repoRoot: root, prNumber: 10 });
      assert.equal(result.status, 'failed');
      assert.match(result.message, /boom from gh merge/);
    });
    assert.equal(git(['tag', '--list', 'v1.1.0'], root), '');
  });
});
