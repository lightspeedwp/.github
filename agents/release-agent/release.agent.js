/**
 * Release Agent
 * Portable agent for multi-repo release management and version automation
 */

const fs = require('fs');
const path = require('path');
const repoDetector = require('./includes/repoDetector.cjs');
const versionManager = require('./includes/versionManager.cjs');
const gitOps = require('./includes/gitOps.cjs');
const githubOps = require('./includes/githubOps.cjs');
const releaseNotes = require('./includes/releaseNotes.cjs');

/**
 * Mark the most recent step as complete
 * @param {Array} steps - Steps array
 */
function completeLastStep(steps) {
  if (steps.length > 0) {
    steps[steps.length - 1].status = 'complete';
  }
}

/**
 * Give the last in-progress step its outcome instead of appending a new record.
 * @param {Array} steps - Steps array
 * @param {string} status - 'complete' or 'pending'
 * @param {string} [message] - Replacement step text
 */
function finishLastStep(steps, status = 'complete', message = '') {
  const last = [...steps].reverse().find((entry) => entry.status === 'in-progress');
  if (!last) {
    return;
  }
  last.status = status;
  if (message) {
    last.step = message;
  }
}

/**
 * Main release workflow orchestrator
 * Handles: version detection, bumping, PR creation, merging, and release
 *
 * @param {Object} options - Release configuration
 * @param {string} options.scope - 'major', 'minor', or 'patch' (default: 'patch')
 * @param {boolean} options.dryRun - Don't create PRs or commits (default: false)
 * @param {string} options.message - Release message (optional)
 * @param {string} options.repoRoot - Repository root (default: cwd)
 * @param {string} options.baseBranch - PR base branch (default: the repo's default branch on GitHub)
 * @returns {Promise<Object>} Release result with versions, PRs, tag, release
 */
async function releaseWorkflow(options = {}) {
  const {
    scope = 'patch',
    dryRun = false,
    message = '',
    repoRoot = process.cwd(),
    baseBranch: requestedBase = '',
  } = options;

  const result = {
    currentVersion: null,
    newVersion: null,
    prDevelop: null,
    prMain: null,
    tag: null,
    release: null,
    status: 'pending',
    message: '',
    steps: [],
  };

  try {
    // Step 1: Detect repository type
    result.steps.push({ step: 'Detect repo type', status: 'in-progress' });
    const repoConfig = repoDetector.detectRepoType(repoRoot);
    completeLastStep(result.steps);
    result.steps.push({
      step: `Detected: ${repoConfig.type}`,
      status: 'complete',
    });

    // Step 2: Get all version files
    result.steps.push({ step: 'Detect version files', status: 'in-progress' });
    const versionMap = versionManager.detectAllVersionFiles(repoConfig);
    completeLastStep(result.steps);

    // Step 3: Validate version consistency
    result.steps.push({
      step: 'Validate version consistency',
      status: 'in-progress',
    });
    const consistency = versionManager.validateVersionConsistency(versionMap);

    if (!consistency.isConsistent) {
      throw new Error(`Version check failed: ${consistency.mismatches.join('; ')}`);
    }
    completeLastStep(result.steps);

    // Step 4: Get current and new versions
    result.currentVersion = versionManager.getCurrentVersion(versionMap);
    result.newVersion = versionManager.getNextVersion(result.currentVersion, scope);

    result.steps.push({
      step: `Version: ${result.currentVersion} → ${result.newVersion}`,
      status: 'complete',
    });

    if (dryRun) {
      // Report the same constant-ownership refusal a real run would hit.
      if (versionMap.plugin) {
        try {
          versionManager.findPluginVersionConstant(
            versionMap.plugin.fullPath,
            versionMap.plugin.current
          );
        } catch (error) {
          throw new Error(`Dry run would fail: ${error.message}`, { cause: error });
        }
      }
      result.message = 'Dry run: No commits or PRs created';
      result.status = 'success';
      return result;
    }

    // Step 5: Check working tree is clean
    result.steps.push({ step: 'Check working tree', status: 'in-progress' });
    if (!gitOps.isWorkingTreeClean(repoRoot)) {
      throw new Error('Working tree has uncommitted changes');
    }
    completeLastStep(result.steps);

    // Step 5b: Resolve the PR base and refuse to release from it, before anything is changed
    result.steps.push({ step: 'Resolve PR base branch', status: 'in-progress' });
    const baseBranch = githubOps.resolveBaseBranch({ base: requestedBase, cwd: repoRoot });
    const currentBranch = gitOps.getCurrentBranch(repoRoot);
    if (!currentBranch || currentBranch === 'HEAD') {
      throw new Error(
        'Refusing to release from a detached HEAD: check out a branch first (nothing was changed).'
      );
    }
    if (currentBranch === baseBranch) {
      throw new Error(
        `Refusing to release from the base branch '${baseBranch}': create a release branch first (nothing was changed).`
      );
    }
    completeLastStep(result.steps);

    // Step 6: Apply version bump
    result.steps.push({
      step: 'Apply version bump',
      status: 'in-progress',
    });
    const bumpResult = versionManager.applyVersionBump(versionMap, result.newVersion);

    if (!bumpResult.success) {
      throw new Error(
        `Failed to bump versions: ${bumpResult.failed.join(', ')}. Some version files may already be written; ` +
          'inspect the working tree before re-running.'
      );
    }
    completeLastStep(result.steps);

    // Step 7: Stage and commit version bump
    result.steps.push({
      step: 'Commit version bump',
      status: 'in-progress',
    });

    const versionFiles = Object.values(versionMap).map((v) => v.path);
    if (!gitOps.stageFiles(versionFiles, repoRoot)) {
      throw new Error(
        'Failed to stage every version file; no commit was made. The bumped files remain in the working tree: ' +
          'fix the staging error and commit them manually, or discard the edits with `git restore --staged --worktree <files>` before re-running.'
      );
    }

    const commitMsg = `chore: Bump version to ${result.newVersion}`;
    const commitResult = gitOps.commitChanges(commitMsg, {
      name: 'Release Bot',
      email: 'bot@lightspeedwp.agency',
      workDir: repoRoot,
    });

    if (!commitResult) {
      throw new Error(
        'Failed to commit version bump: the bumped files are staged in the working tree; ' +
          'inspect them with `git status` and commit or restore them before re-running.'
      );
    }
    completeLastStep(result.steps);

    // Step 8: Resolve base, push branch, create PR
    result.steps.push({
      step: 'Push branch and create PR',
      status: 'in-progress',
    });

    try {
      gitOps.push(currentBranch, 'origin', repoRoot);
    } catch (error) {
      throw new Error(
        `Failed to push branch '${currentBranch}' to origin before creating PR: ${error.message}. ` +
          `The version bump commit remains on '${currentBranch}': retry the push and open the PR manually ` +
          'instead of re-running the agent (a rerun would bump the version again).',
        { cause: error }
      );
    }

    const prTitle = `chore: Release v${result.newVersion}`;
    const prBody = message
      ? `${message}\n\nVersion: ${result.currentVersion} → ${result.newVersion}`
      : `Version: ${result.currentVersion} → ${result.newVersion}`;

    try {
      result.prDevelop = githubOps.createPullRequest(
        {
          title: prTitle,
          body: prBody,
          base: baseBranch,
          head: currentBranch,
        },
        { cwd: repoRoot }
      );
    } catch (error) {
      throw new Error(
        `Branch '${currentBranch}' was pushed to origin but the PR could not be created: ${error.message}. ` +
          'Open the PR from that branch without re-running. If you must re-run, delete both the local ' +
          'and remote release branches first (a rerun would bump the version again).',
        { cause: error }
      );
    }

    if (!result.prDevelop) {
      throw new Error(`PR creation returned no result for ${baseBranch}`);
    }
    completeLastStep(result.steps);

    // Step 9: (Manual) User merges PR
    result.steps.push({
      step: 'PR created - manual merge required',
      status: 'pending',
    });

    result.status = 'success';
    result.message = `Release v${result.newVersion} ready. PR: ${result.prDevelop?.url || `from ${currentBranch} to ${baseBranch}`}`;

    return result;
  } catch (error) {
    result.status = 'failed';
    result.message = error.message;
    result.steps.push({
      step: `Error: ${error.message}`,
      status: 'failed',
    });
    return result;
  }
}

/**
 * Validate that a release can proceed
 * @param {Object} options - { repoRoot, scope }
 * @returns {Object} Validation result
 */
async function validateRelease(options = {}) {
  const { repoRoot = process.cwd() } = options;

  const validation = {
    isValid: true,
    errors: [],
    warnings: [],
    repo: null,
    versions: null,
  };

  try {
    // Detect repo
    validation.repo = repoDetector.detectRepoType(repoRoot);

    // Check structure
    if (!repoDetector.isValidRepoStructure(validation.repo)) {
      validation.isValid = false;
      validation.errors.push('Repository structure is invalid');
      return validation;
    }

    // Check version files
    const versionMap = versionManager.detectAllVersionFiles(validation.repo);
    validation.versions = versionMap;

    // Check consistency
    const consistency = versionManager.validateVersionConsistency(versionMap);
    if (!consistency.isConsistent) {
      validation.isValid = false;
      validation.errors.push(`Version check failed: ${consistency.mismatches.join('; ')}`);
    }

    // Check working tree
    if (!gitOps.isWorkingTreeClean(repoRoot)) {
      validation.warnings.push('Working tree has uncommitted changes');
    }

    // Check GitHub auth
    if (!githubOps.isAuthenticated()) {
      validation.warnings.push('Not authenticated with GitHub');
    }
  } catch (error) {
    validation.isValid = false;
    validation.errors.push(error.message);
  }

  return validation;
}

/**
 * Classify one CI check from `gh pr view --json statusCheckRollup`.
 * @param {Object} check - CheckRun ({ status, conclusion }) or StatusContext ({ state })
 * @returns {'pass'|'pending'|'fail'}
 */
function classifyCheck(check = {}) {
  if (check.state) {
    const state = String(check.state).toUpperCase();
    if (state === 'SUCCESS') return 'pass';
    if (['PENDING', 'EXPECTED'].includes(state)) return 'pending';
    return 'fail';
  }
  const status = String(check.status || '').toUpperCase();
  const conclusion = String(check.conclusion || '').toUpperCase();
  if (['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(conclusion)) return 'pass';
  if (
    ['FAILURE', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'ERROR'].includes(
      conclusion
    )
  ) {
    return 'fail';
  }
  return status && status !== 'COMPLETED' ? 'pending' : 'fail';
}

/**
 * Whether one CI check actually succeeded. A skipped or neutral check did not
 * run, so it cannot satisfy an explicitly required check name.
 * @param {Object} check - CheckRun ({ status, conclusion }) or StatusContext ({ state })
 * @returns {boolean}
 */
function isSuccessfulCheck(check = {}) {
  if (check.state) return String(check.state).toUpperCase() === 'SUCCESS';
  return String(check.conclusion || '').toUpperCase() === 'SUCCESS';
}

/**
 * Required check names that reported a non-success conclusion: a skipped or
 * neutral check did not run. Missing and pending names are reported separately.
 * @param {Array} checks
 * @param {string[]} requiredChecks
 * @returns {string[]}
 */
function requiredChecksNotSuccessful(checks = [], requiredChecks = []) {
  const required = new Set(requiredChecks);
  return checks
    .filter((check) => required.has(check.name || check.context))
    .filter((check) => classifyCheck(check) === 'pass' && !isSuccessfulCheck(check))
    .map((check) => check.name || check.context);
}

/**
 * Checks every release must report as completed and successful on the
 * integration head, in addition to the ones it already reports there.
 * Maintainers set these for their repository; empty means none extra.
 */
const REQUIRED_RELEASE_CHECKS = Object.freeze([]);

/**
 * Expected check names for this release: the configured required checks plus
 * every check the integration head already reported. A check that only runs on
 * the release PR is not required on the integration commit.
 * @param {string[]} [requiredChecks] - Explicitly required check names
 * @param {Array} [integrationChecks] - Checks reported on the integration head
 * @returns {string[]} Unique check names
 */
function expectedReleaseChecks(requiredChecks = [], integrationChecks = []) {
  const names = new Set(requiredChecks);
  for (const check of integrationChecks) {
    const name = check.name || check.context;
    if (name) names.add(String(name));
  }
  return [...names];
}

/**
 * Group a statusCheckRollup into passing, pending and failing check names.
 * @param {Array} checks
 * @param {string[]} [expected] - Check names that must be present
 * @returns {{ pass: string[], pending: string[], fail: string[], missing: string[] }}
 */
function summariseChecks(checks = [], expected = []) {
  const summary = { pass: [], pending: [], fail: [], missing: [] };
  const seen = new Set();
  for (const check of checks) {
    const name = check.name || check.context || 'unnamed check';
    seen.add(name);
    summary[classifyCheck(check)].push(name);
  }
  // An expected check with no entry has not reported: that is a blocker.
  summary.missing = expected.filter((name) => !seen.has(name));
  return summary;
}

/**
 * Decide whether Phase 2 may run. Pure: takes the PR details and versions.
 * @param {Object} input
 * @param {Object} input.pr - gh pr view JSON (state, mergedAt, number, statusCheckRollup)
 * @param {string} input.version - Version being released
 * @param {string|null} input.repoVersion - Version in the checkout
 * @param {Array} [input.integrationChecks] - Checks reported on the integration head
 * @param {string[]} [input.requiredChecks] - Check names every release must report
 * @returns {{ ready: boolean, errors: string[], checks: Object }}
 */
function decidePhase2Readiness({
  pr,
  version,
  repoVersion,
  integrationChecks,
  requiredChecks = REQUIRED_RELEASE_CHECKS,
} = {}) {
  const errors = [];
  // The summary reported is the one the gate evaluated (integration head when
  // it is given), never another source's.
  let checks = summariseChecks((pr && pr.statusCheckRollup) || []);

  if (!pr) {
    errors.push('The Phase 1 release PR could not be read.');
  } else {
    const merged = String(pr.state || '').toUpperCase() === 'MERGED' || Boolean(pr.mergedAt);
    if (!merged) {
      errors.push(`The Phase 1 release PR #${pr.number} is not merged (state: ${pr.state}).`);
    }
  }

  // One gate for both CI sources: the integration head when it is given,
  // otherwise the release PR's own rollup. Required names apply either way.
  if (pr || integrationChecks !== undefined) {
    const source = integrationChecks !== undefined ? integrationChecks : pr.statusCheckRollup || [];
    const label = integrationChecks !== undefined ? 'integration head' : 'release head';
    const head = summariseChecks(source, expectedReleaseChecks(requiredChecks, source));
    checks = head;
    if (!source.length) {
      errors.push(`No CI results were found for the ${label}; cannot confirm it is green.`);
    }
    if (head.fail.length) {
      errors.push(`CI is red on the ${label}: ${head.fail.join(', ')}.`);
    }
    if (head.pending.length) {
      errors.push(`CI is still running on the ${label}: ${head.pending.join(', ')}.`);
    }
    if (head.missing.length) {
      errors.push(`Expected CI checks are missing on the ${label}: ${head.missing.join(', ')}.`);
    }
    // Skipped and neutral checks count as passing, as they do for GitHub's own
    // required checks - but a head where nothing actually ran is not green.
    if (
      source.length &&
      !head.fail.length &&
      !head.pending.length &&
      !source.some(isSuccessfulCheck)
    ) {
      errors.push(`No CI check actually succeeded on the ${label}; cannot confirm it is green.`);
    }
    // A name that only reported SKIPPED or NEUTRAL did not run: an explicitly
    // required check must succeed. Checks merely expected because the head
    // reported them keep the repository's own policy.
    const notSuccessful = requiredChecksNotSuccessful(source, requiredChecks);
    if (notSuccessful.length) {
      errors.push(
        `Required CI checks did not succeed on the ${label}: ${notSuccessful.join(', ')}.`
      );
    }
  }

  if (!repoVersion) {
    errors.push('VERSION could not be read from the integration head.');
  } else if (version && repoVersion !== version) {
    errors.push(`VERSION is ${repoVersion} but the version being released is ${version}.`);
  }

  return { ready: errors.length === 0, errors, checks };
}

/**
 * Base revision of a rebased Phase 1 PR, or null when the first-parent chain
 * is not that PR. A rebase preserves each commit's subject, author and author
 * date; a squash message can be edited to look like one, so all three match.
 * @param {Object} git - gitOps (or a stub)
 * @param {Array} commits - The PR's commits, oldest first
 * @param {string} mergeOid
 * @param {string} repoRoot
 * @returns {string|null}
 */
function rebasedBaseRevision(git, commits, mergeOid, repoRoot) {
  if (!Array.isArray(commits) || commits.length < 2) return null;
  // GitHub's rebase drops commits that replay to nothing, and an originally
  // empty commit always does. Verified empty (readable, empty patch) commits
  // leave the sequence; an unreadable one stays, so the length check refuses.
  const isEmptyCommit = (oid) => {
    try {
      return (
        git
          .executeGit(
            ['--no-replace-objects', 'diff-tree', '--no-commit-id', '-p', '--no-renames', oid],
            repoRoot
          )
          .trim() === ''
      );
    } catch {
      return false;
    }
  };
  const replayLength = commits.filter((commit) => !isEmptyCommit(commit.oid)).length;
  if (replayLength < 2) return null;
  const chain = git
    .executeGit(
      [
        '--no-replace-objects',
        'log',
        '--first-parent',
        `-n${replayLength}`,
        // The hash comes first: executeGit() trims the whole output, which
        // would otherwise eat the first subject's leading whitespace.
        '--format=%H%x00%s%x00%ae%x00%at',
        mergeOid,
      ],
      repoRoot
    )
    .split('\n')
    .filter(Boolean)
    .map((entry) => {
      const [oid, subject, email, at] = entry.split('\u0000');
      return { oid, subject, email, at };
    });
  const expected = [...commits]
    .reverse()
    .filter((commit) => !isEmptyCommit(commit.oid))
    .map((commit) => ({
      oid: commit.oid,
      subject: commit.messageHeadline,
      email: commit.authors && commit.authors[0] ? commit.authors[0].email : '',
      at: commit.authoredDate
        ? String(Math.floor(new Date(commit.authoredDate).getTime() / 1000))
        : '',
    }));
  const replayed =
    chain.length === expected.length &&
    chain.every(
      (entry, index) =>
        entry.subject === expected[index].subject &&
        entry.email &&
        entry.email === expected[index].email &&
        entry.at === expected[index].at
    );
  if (!replayed) return null;
  // Every commit must be readable before the patch comparison means anything: a
  // missing object is unavailable evidence, not a mismatch.
  const available = (oids) => oids.every((oid) => hasCommit(git, oid, repoRoot));
  if (
    !available(chain.map((entry) => entry.oid)) ||
    !available(expected.map((commit) => commit.oid))
  ) {
    throw new Error(
      'Cannot verify whether the PR was rebase-merged: its original commits could not be ' +
        'read locally (fetch the PR head and retry).'
    );
  }
  // Metadata alone can be imitated by an edited squash message, so compare the
  // replayed patches with the PR's own too. A rebase changes the parent, the blob
  // hashes and the hunk line numbers; the patch text itself is what survives.
  const patches = (oids) => {
    try {
      return git.executeGit(
        // --no-commit-id: no oid line per commit (they differ after a rebase, and
        // would be 64 hex in a SHA-256 repository).
        // --binary: a binary edit has no +/- lines, so its payload must be in the output.
        [
          '--no-replace-objects',
          'diff-tree',
          '--stdin',
          '--no-commit-id',
          '-p',
          '--binary',
          '--no-renames',
        ],
        repoRoot,
        // Base85 binary payloads are ~1.25x their content.
        // trim: false - trailing whitespace inside a patch line is content.
        { input: `${oids.join('\n')}\n`, maxBuffer: 128 * 1024 * 1024, trim: false }
      );
    } catch {
      return null;
    }
  };
  // Compare only the file headers, the changed lines, the mode records and the
  // binary payloads: a clean rebase onto a moved base changes the surrounding
  // context lines and the hunk positions, not the edits themselves. File
  // headers keep the file identity, and a mode change is an edit (a replay
  // changing the mode the other way must not compare equal).
  // Deliberately lenient: two patches that differ only in context compare
  // equal, which is the right trade for metadata-gated evidence.
  const normalise = (text) => {
    const kept = [];
    let binary = false;
    for (const line of text.split('\n')) {
      if (line.startsWith('diff --git ')) {
        binary = false;
        kept.push(line);
      } else if (line === 'GIT binary patch') {
        binary = true;
        kept.push(line);
      } else if (binary) {
        kept.push(line);
      } else if (line.startsWith('\\ No newline at end of file')) {
        // A difference only in the final newline is a real content difference.
        kept.push(line);
      } else if (
        line.startsWith('new file mode ') ||
        line.startsWith('deleted file mode ') ||
        line.startsWith('old mode ') ||
        line.startsWith('new mode ') ||
        line.startsWith('rename ') ||
        line.startsWith('+') ||
        line.startsWith('-')
      ) {
        kept.push(line);
      }
    }
    // Drop only empty framing lines: trailing whitespace inside a kept line is
    // part of the edit and must stay comparable.
    let start = 0;
    let end = kept.length;
    while (start < end && !kept[start]) start++;
    while (end > start && !kept[end - 1]) end--;
    return kept.slice(start, end).join('\n');
  };
  const patchOf = (oid) => {
    const text = patches([oid]);
    return text === null ? null : normalise(text);
  };
  // Per commit: the same edits redistributed between commits are a different
  // replay, even when the combined patch text is identical.
  const seenPatches = chain.map((entry) => patchOf(entry.oid));
  const wantedPatches = expected.map((commit) => patchOf(commit.oid));
  if (seenPatches.includes(null) || wantedPatches.includes(null)) {
    // Metadata matched but the patches cannot be read: report it rather than
    // letting the caller treat the version as already present in the base.
    throw new Error(
      'Cannot verify whether the PR was rebase-merged: its original commits could not be ' +
        'read locally (fetch the PR head and retry).'
    );
  }
  if (!seenPatches.every((text, index) => text === wantedPatches[index])) return null;
  // The chain is the rebased PR: its parent is the integration revision.
  try {
    return git.revParse(`${mergeOid}~${expected.length}`, repoRoot);
  } catch {
    return null;
  }
}

/**
 * Whether a commit object exists locally.
 * @param {Object} git - gitOps (or a stub)
 * @param {string} oid
 * @param {string} repoRoot
 * @returns {boolean}
 */
function hasCommit(git, oid, repoRoot) {
  if (!oid) return false;
  try {
    git.executeGit(['--no-replace-objects', 'cat-file', '-e', `${oid}^{commit}`], repoRoot);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether the merged Phase 1 PR introduced the released version.
 * For a merge commit or a squash the first parent is the integration revision
 * at merge time. A rebase can already carry the bump on its first parent, so
 * the replayed range is identified from the PR's full commit list.
 * @param {Object} git - gitOps (or a stub)
 * @param {Object} pr - gh pr view JSON
 * @param {string} mergeOid
 * @param {string} mergedVersion
 * @param {string} repoRoot
 * @param {Function} readCommits - Returns the full PR commit list, or null when unavailable
 * @param {string} [remote=''] - Remote to fetch the PR head from when its commits are absent
 * @returns {boolean}
 */
function introducedVersion(git, pr, mergeOid, mergedVersion, repoRoot, readCommits, remote = '') {
  const parents = git
    .executeGit(['--no-replace-objects', 'rev-list', '--parents', '-n', '1', mergeOid], repoRoot)
    .trim()
    .split(/\s+/)
    .slice(1);
  const baseVersion = (sha) => releaseNotes.plainVersion(readVersionAt(git, sha, repoRoot) || '');
  if (parents.length >= 2) {
    // A merge commit: the first parent is the integration tip at merge time.
    return baseVersion(parents[0]) !== mergedVersion;
  }
  // A rebase rewrites the PR commits, so they may be absent from the fetched
  // branches: fetch the PR head when an object is missing, before the patch
  // evidence is read (it is reported if that still leaves them unavailable).
  // Returns whether every commit is readable afterwards: a failed fetch is
  // unavailable evidence, not a confirmed non-rebase.
  const ensureCommitsFetched = (commits) => {
    if (!(remote && commits.some((commit) => !hasCommit(git, commit.oid, repoRoot)))) {
      return true;
    }
    try {
      // --refmap= and --no-write-fetch-head: write no branch and no FETCH_HEAD, like
      // fetchBranch; no submodule recursion.
      git.executeGit(
        [
          'fetch',
          '--no-tags',
          // A configured fetch.pruneTags would delete local-only tags here too.
          '--no-prune',
          '--no-prune-tags',
          // No automatic maintenance: evidence gathering must not gc.
          '--no-auto-maintenance',
          '--refmap=',
          '--recurse-submodules=no',
          '--no-write-fetch-head',
          remote,
          `pull/${pr.number}/head`,
        ],
        repoRoot
      );
    } catch {
      // The verification below reports the missing evidence.
    }
    return commits.every((commit) => hasCommit(git, commit.oid, repoRoot));
  };
  if (baseVersion(parents[0]) !== mergedVersion) {
    // The immediate parent is the pre-PR base only for a squash or a
    // single-commit merge. A multi-commit rebase replays the PR commits, so the
    // parent can be one of them: a version change on it is not evidence that
    // the PR introduced the version. Establish the replayed base first.
    const commits = readCommits();
    if (!commits) {
      throw new Error(
        `Cannot verify whether PR #${pr.number} introduced ${mergedVersion}: its complete ` +
          'commit list is unavailable. Fetch it and retry.'
      );
    }
    if (commits.length <= 1) {
      return true;
    }
    const complete = ensureCommitsFetched(commits);
    const rebasedBase = rebasedBaseRevision(git, commits, mergeOid, repoRoot);
    if (!rebasedBase && !complete) {
      throw new Error(
        `Cannot verify whether PR #${pr.number} introduced ${mergedVersion}: its original ` +
          'commits are unavailable in this checkout. Fetch them and retry.'
      );
    }
    // No rebase found: keep the shortcut, as the parent suggests.
    return !rebasedBase || baseVersion(rebasedBase) !== mergedVersion;
  }
  // The first parent already carries it: a rebase may still have introduced it.
  const commits = readCommits();
  if (!commits) {
    throw new Error(
      `Cannot verify whether PR #${pr.number} was rebase-merged: its complete commit list ` +
        'is unavailable. Fetch it and retry.'
    );
  }
  const complete = ensureCommitsFetched(commits);
  const rebasedBase = rebasedBaseRevision(git, commits, mergeOid, repoRoot);
  if (!rebasedBase) {
    if (!complete) {
      throw new Error(
        `Cannot verify whether PR #${pr.number} was rebase-merged: its original commits are ` +
          'unavailable in this checkout. Fetch them and retry.'
      );
    }
    // A squash: the merge itself did not introduce it.
    return false;
  }
  return baseVersion(rebasedBase) !== mergedVersion;
}

/**
 * Full commit list of the Phase 1 PR, or null when it may be incomplete.
 * @param {Object} gh - githubOps (or a stub)
 * @param {Object} pr - gh pr view JSON
 * @param {number|string} prNumber
 * @param {string} repoRoot
 * @returns {Array|null}
 */
function readPhase1Commits(gh, pr, prNumber, repoRoot) {
  try {
    if (typeof gh.getPullRequestCommits === 'function') {
      const commits = gh.getPullRequestCommits(prNumber, { cwd: repoRoot });
      // The REST list caps at 250 commits: a full list may be truncated, and an
      // empty one is not evidence of a commit-less PR - it is no evidence at all.
      return Array.isArray(commits) && commits.length > 0 && commits.length < 250 ? commits : null;
    }
  } catch (error) {
    throw new Error(`Could not read the commits of Phase 1 PR #${prNumber}: ${error.message}`, {
      cause: error,
    });
  }
  const commits = Array.isArray(pr.commits) ? pr.commits : [];
  // gh pr view pages at 100, and getPullRequestState() no longer requests
  // commits: an absent or full page cannot prove a complete list.
  return commits.length > 0 && commits.length < 100 ? commits : null;
}

/**
 * Read VERSION at a git revision.
 * @param {Object} git - gitOps (or a stub)
 * @param {string} sha
 * @param {string} repoRoot
 * @returns {string|null}
 */
function readVersionAt(git, sha, repoRoot) {
  let commit;
  try {
    commit = git.revParse(sha, repoRoot);
  } catch (error) {
    throw new Error(`Could not resolve ${sha} to read VERSION: ${error.message}`, { cause: error });
  }
  const revision = `${commit}:VERSION`;
  let entry;
  try {
    // A tree lookup decides presence; Git's diagnostic text does not.
    entry = git.executeGit(['--no-replace-objects', 'ls-tree', commit, '--', 'VERSION'], repoRoot);
  } catch (error) {
    throw new Error(`Could not check VERSION at ${sha}: ${error.message}`, { cause: error });
  }
  if (!entry) {
    // The path is absent from this commit: confirmed absence.
    return null;
  }
  // A tree entry is `<mode> <type> <object>\t<path>`: a symlink or submodule is
  // not a readable VERSION file, even when its stored target looks like one.
  const [mode, type] = entry.split('\t')[0].split(' ');
  if (type !== 'blob' || (mode !== '100644' && mode !== '100755')) {
    throw new Error(
      `VERSION at ${sha} is a ${type} with mode ${mode}, not a regular file; refusing to read it.`
    );
  }
  try {
    return (
      git
        .executeGit(['--no-replace-objects', 'show', revision], repoRoot)
        .trim()
        .replace(/^v/i, '') || null
    );
  } catch (error) {
    throw new Error(`Could not read VERSION at ${sha}: ${error.message}`, { cause: error });
  }
}

/**
 * Decide what commits on production that integration lacks mean. Pure.
 * @param {Object} input - { productionAhead, commits, integrationBranch, productionBranch, remote }
 * @returns {{ drifted: boolean, message: string, resolution: string }}
 */
function decideDrift({
  productionAhead = 0,
  commits = [],
  integrationBranch = 'develop',
  productionBranch = 'main',
  remote = 'origin',
} = {}) {
  if (!productionAhead) {
    return { drifted: false, message: '', resolution: '' };
  }
  const listed = commits.length ? `: ${commits.join('; ')}` : '';
  return {
    drifted: true,
    message: `${productionBranch} has ${productionAhead} commit(s) that ${integrationBranch} does not${listed}.`,
    resolution:
      `Merge ${productionBranch} into ${integrationBranch} (git checkout -b ` +
      `chore/sync-${productionBranch}-into-${integrationBranch} ` +
      `refs/remotes/${remote}/${integrationBranch} && ` +
      `git merge refs/remotes/${remote}/${productionBranch}), resolve any conflicts, ` +
      `open a pull request to ${integrationBranch} and merge it with a merge commit ` +
      `(never squash: it must keep ${productionBranch}'s commits in ${integrationBranch}'s ancestry), ` +
      'then run Phase 2 again. Do not tag or release until both branches agree.',
  };
}

/**
 * Decide what to do about a tag that may already exist. Never moves a tag.
 * @param {Object} input - { tag, targetCommit, existingCommit, remoteCommit, remoteAnnotated }
 * @returns {{ action: 'create'|'report'|'refuse'|'push', message: string }}
 */
function decideTagAction({
  tag,
  targetCommit,
  existingCommit,
  remoteCommit,
  remoteAnnotated = true,
} = {}) {
  const local = existingCommit || null;
  const remote = remoteCommit || null;
  if (local && remote && local !== remote) {
    return {
      action: 'refuse',
      message: `Tag ${tag} is at ${local} locally but ${remote} on the remote; refusing to guess.`,
    };
  }
  if (remote && remoteAnnotated === false) {
    return {
      action: 'refuse',
      message: `Tag ${tag} exists on the remote as a lightweight tag at ${remote}; refusing to reuse it. Delete it and let the release create an annotated tag.`,
    };
  }
  if (remote && remote !== targetCommit) {
    return {
      action: 'refuse',
      message: `Tag ${tag} already exists on the remote at ${remote}, not at the release commit ${targetCommit}; refusing to move it.`,
    };
  }
  if (local && local !== targetCommit) {
    return {
      action: 'refuse',
      message: `Tag ${tag} already exists at ${local}, not at the release commit ${targetCommit}; refusing to move it.`,
    };
  }
  if (local && remote) {
    return {
      action: 'report',
      message: `Tag ${tag} already exists at ${targetCommit} locally and on the remote; not moving it.`,
    };
  }
  if (local) {
    return {
      action: 'push',
      message: `Tag ${tag} exists locally at ${targetCommit}; pushing it to the remote.`,
    };
  }
  if (remote) {
    return {
      action: 'report',
      message: `Tag ${tag} already exists on the remote at ${targetCommit}; not moving it.`,
    };
  }
  return { action: 'create', message: `Create annotated tag ${tag} at ${targetCommit}.` };
}

/**
 * Compare two version strings by SemVer precedence, including pre-releases.
 * Build metadata is ignored; a pre-release ranks before its release.
 * @param {string} a
 * @param {string} b
 * @returns {number} Negative when a < b, positive when a > b, 0 when equal
 */
function compareSemVer(a, b) {
  // Exact decimal comparison: Number would round large identifiers together.
  const compareNumeric = (p, q) => {
    const x = String(p).replace(/^0+(?=\d)/, '');
    const y = String(q).replace(/^0+(?=\d)/, '');
    if (x.length !== y.length) return x.length - y.length;
    if (x === y) return 0;
    return x < y ? -1 : 1;
  };
  const parse = (value) => {
    const [core, ...pre] = String(value).replace(/^v/i, '').split('+')[0].split('-');
    return {
      core: core.split('.'),
      pre: pre.length ? pre.join('-').split('.') : [],
    };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 3; i++) {
    const order = compareNumeric(x.core[i] || '0', y.core[i] || '0');
    if (order) return order;
  }
  if (!x.pre.length || !y.pre.length) {
    // A release ranks after any of its pre-releases; both releases are equal.
    return y.pre.length - x.pre.length;
  }
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i];
    const q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    const pNumeric = /^\d+$/.test(p);
    const qNumeric = /^\d+$/.test(q);
    if (pNumeric && qNumeric) {
      const order = compareNumeric(p, q);
      if (order) return order;
    } else if (pNumeric !== qNumeric) {
      return pNumeric ? -1 : 1; // numeric identifiers rank lower
    } else if (p !== q) {
      return p < q ? -1 : 1;
    }
  }
  return 0;
}

/**
 * Commit a local tag points at, or null when there is no such tag.
 * @param {Object} git - gitOps (or a stub)
 * @param {string} tag
 * @param {string} repoRoot
 * @returns {string|null}
 * @throws {Error} When the tag exists but does not point at a commit
 */
function readLocalTagCommit(git, tag, repoRoot) {
  if (!git.tagExists(tag, repoRoot)) return null;
  try {
    return git.revParse(`refs/tags/${tag}`, repoRoot);
  } catch (error) {
    throw new Error(
      `The local tag ${tag} does not point at a commit; delete it before releasing.`,
      {
        cause: error,
      }
    );
  }
}

/**
 * True when ancestor is contained in descendant.
 * @param {Object} git - gitOps (or a stub)
 * @param {string} ancestor
 * @param {string} descendant
 * @param {string} repoRoot
 * @returns {boolean}
 */
function isAncestor(git, ancestor, descendant, repoRoot) {
  if (!ancestor || !descendant) return false;
  try {
    git.executeGit(
      ['--no-replace-objects', 'merge-base', '--is-ancestor', ancestor, descendant],
      repoRoot
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Latest version-like tag reachable from a ref, newest first. The remote is the
 * source of truth when one is given (fetches no longer import tags); local tags
 * are only a fallback when the remote cannot be listed.
 * @param {Object} git - gitOps (or a stub)
 * @param {string} repoRoot
 * @param {string} ref
 * @param {string} excludeTag
 * @param {string} [remote] - Remote whose published tags are authoritative
 * @returns {string}
 * @throws {Error} When a remote tag cannot be verified because the clone is shallow
 */
function latestVersionTag(git, repoRoot, ref, excludeTag, remote = '') {
  // A maintenance release (v1.9.1 after v2.0.0) must not use the newer tag as
  // its previous release: the compare link would run backwards. Only tags
  // below the release being cut qualify.
  const releaseVersion = /^v?\d+\.\d+\.\d+/.test(excludeTag || '') ? excludeTag : '';
  const versionLike = (tag) => {
    if (!tag || tag === excludeTag) return false;
    // The whole tag must be valid SemVer (no leading zeros, no empty
    // identifiers): a malformed tag must not become the compare base.
    if (!versionManager.isValidSemVer(tag.replace(/^v/i, ''))) {
      return false;
    }
    return !releaseVersion || compareSemVer(tag, releaseVersion) < 0;
  };
  const localTag = () => {
    try {
      // The remote listing's SemVer order, not git's version sort: the latter
      // can rank a prerelease above its stable release.
      return (
        git
          .executeGit(['--no-replace-objects', 'tag', '--merged', ref], repoRoot)
          .split('\n')
          .map((tag) => tag.trim())
          .filter(versionLike)
          .sort((a, b) => compareSemVer(b, a))[0] || ''
      );
    } catch {
      return '';
    }
  };
  const isShallow = () => {
    try {
      return (
        git
          .executeGit(['--no-replace-objects', 'rev-parse', '--is-shallow-repository'], repoRoot)
          .trim() === 'true'
      );
    } catch {
      // Unknown history depth: treat it as complete.
      return false;
    }
  };
  if (!remote) {
    return localTag();
  }
  let listed = false;
  let unverified = '';
  let shallowBlock = '';
  try {
    // The peeled refs name commits that are present without importing tags;
    // maxBuffer bounds a large tag history.
    const lines = git
      .executeGit(['--no-replace-objects', 'ls-remote', '--tags', remote], repoRoot, {
        maxBuffer: 64 * 1024 * 1024,
      })
      .split('\n')
      .filter(Boolean);
    listed = true;
    const direct = new Map();
    const peeled = new Map();
    for (const line of lines) {
      const [sha, tagRef] = line.split('\t');
      if (!tagRef || !tagRef.startsWith('refs/tags/')) {
        continue;
      }
      if (tagRef.endsWith('^{}')) {
        peeled.set(tagRef.slice('refs/tags/'.length, -3), sha);
      } else {
        direct.set(tagRef.slice('refs/tags/'.length), sha);
      }
    }
    // Newest first, by full SemVer precedence (pre-releases included).
    const tags = [...direct.keys()].filter(versionLike).sort((a, b) => compareSemVer(b, a));
    for (const tag of tags) {
      // Prefer the peeled commit: a tag-object ID is not available locally
      // when tags were never fetched. cat-file then confirms availability.
      const sha = peeled.get(tag) || direct.get(tag);
      try {
        // Production was fetched, so a tag on its history is already present locally.
        git.executeGit(['--no-replace-objects', 'cat-file', '-e', `${sha}^{commit}`], repoRoot);
      } catch {
        // Not available locally (a shallow boundary or unfetched tags): keep it
        // as the highest candidate that could not be ruled out.
        unverified = unverified || tag;
        continue;
      }
      try {
        git.executeGit(['--no-replace-objects', 'merge-base', '--is-ancestor', sha, ref], repoRoot);
      } catch {
        // A shallow clone cannot prove non-ancestry: the tag commit may lie
        // beyond the boundary. Keep it as unverified instead of going lower.
        if (isShallow()) {
          unverified = unverified || tag;
          continue;
        }
        // Not reachable from production: not a previous release; try the next.
        continue;
      }
      // A higher-ranked tag could not be ruled out: a lower one is not safe to use.
      if (unverified && isShallow()) {
        shallowBlock = unverified;
        break;
      }
      return tag;
    }
  } catch {
    // The remote listing failed: fall back to the tags in the checkout.
  }
  if (shallowBlock || (unverified && isShallow())) {
    throw new Error(
      `Cannot verify the previous release tag ${shallowBlock || unverified} against ${ref} in a ` +
        'shallow clone; pass previousTag explicitly.'
    );
  }
  return listed ? '' : localTag();
}

/**
 * Phase 2: execute the release after the Phase 1 release PR is merged.
 *
 * Verifies the merged PR, green CI and a matching VERSION, refuses on drift,
 * merges integration into production with a merge commit (never squash, never
 * deleting the integration branch), tags the production merge commit and
 * publishes the GitHub release with compiled notes.
 *
 * @param {Object} options
 * @param {string} options.repoRoot - Repository root (default: cwd)
 * @param {number|string} options.prNumber - Merged Phase 1 release PR (required)
 * @param {string} [options.version] - Version being released (default: VERSION)
 * @param {string} [options.integrationBranch='develop'] - Branch the Phase 1 PR merged into
 * @param {string} [options.productionBranch='main'] - Production branch (main or master)
 * @param {string} [options.remote='origin']
 * @param {boolean} [options.dryRun=false] - Check and report only: nothing is merged, tagged or released
 * @param {string} [options.repo] - owner/name override for links (default: origin)
 * @param {string} [options.previousTag] - Compare base (default: latest tag on production)
 * @param {number|string} [options.productionPrNumber] - Reuse an integration → production PR
 * @param {string[]} [options.requiredChecks] - Check names every release must report on the integration head
 * @param {Object} [options.deps] - Test injection: { githubOps, gitOps }
 * @param {boolean} [options.publishDraft=false] - Publish a draft release found for the tag
 * @returns {Promise<Object>} Result with version, tag, productionPr, mergeCommit,
 *   release, releaseNotes, drift, status, message and steps
 */
async function releasePhase2(options = {}) {
  const {
    repoRoot = process.cwd(),
    prNumber,
    version: requestedVersion = '',
    integrationBranch = 'develop',
    productionBranch = 'main',
    remote = 'origin',
    dryRun = false,
    repo = '',
    previousTag: requestedPreviousTag = '',
    productionPrNumber,
    publishDraft = false,
    requiredChecks = REQUIRED_RELEASE_CHECKS,
    deps = {},
  } = options;

  const gh = deps.githubOps || githubOps;
  const git = deps.gitOps || gitOps;

  const result = {
    dryRun,
    version: null,
    tag: null,
    integrationBranch,
    productionBranch,
    productionPr: null,
    mergeCommit: null,
    release: null,
    releaseNotes: null,
    drift: null,
    status: 'pending',
    message: '',
    steps: [],
  };
  const step = (text, status = 'in-progress') => result.steps.push({ step: text, status });

  try {
    // A legacy graft rewrites parents for every ancestry walk, and
    // --no-replace-objects does not disable it: a grafted checkout is not
    // release evidence.
    const graftsPath = git.executeGit(['rev-parse', '--git-path', 'info/grafts'], repoRoot).trim();
    const graftsFile = path.resolve(repoRoot, graftsPath);
    if (fs.existsSync(graftsFile) && fs.statSync(graftsFile).size > 0) {
      throw new Error(
        `The checkout has an active Git graft (${graftsPath}); refusing to use its history as ` +
          'release evidence.'
      );
    }
    // A remote name reaches git as a positional argument: refuse one that
    // could be read as an option (git allows remotes named `-x`).
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(String(remote))) {
      throw new Error(
        `Invalid remote name '${remote}': use a plain git remote name ` +
          '(letters, digits, dot, underscore or hyphen, not starting with a dash).'
      );
    }
    if (!prNumber) {
      throw new Error('prNumber is required: pass the merged Phase 1 release PR number.');
    }
    // A PR number reaches gh as a positional argument: refuse one that could
    // be read as an option (`--repo=...`, `--web`).
    if (!/^[1-9]\d*$/.test(String(prNumber))) {
      throw new Error(`prNumber must be a positive pull request number, not '${prNumber}'.`);
    }
    if (
      productionPrNumber !== undefined &&
      productionPrNumber !== null &&
      productionPrNumber !== '' &&
      !/^[1-9]\d*$/.test(String(productionPrNumber))
    ) {
      throw new Error(
        `productionPrNumber must be a positive pull request number, not '${productionPrNumber}'.`
      );
    }

    // One repository identity for git and the GitHub CLI. gh follows
    // `gh repo set-default`, which can differ from origin, so its own resolution
    // is used for the identity check when GH_REPO is unset.
    const gitRepo = typeof gh.remoteRepo === 'function' ? gh.remoteRepo(remote, repoRoot) : null;
    const cliRepo = process.env.GH_REPO
      ? process.env.GH_REPO.split('/').slice(-2).join('/')
      : typeof gh.originRepo === 'function'
        ? gh.originRepo(repoRoot)
        : null;
    const ghTargetRepo =
      !process.env.GH_REPO && typeof gh.ghDefaultRepo === 'function'
        ? gh.ghDefaultRepo(repoRoot)
        : null;
    const cliIdentity = ghTargetRepo || cliRepo;
    if (gitRepo && cliIdentity && gitRepo.toLowerCase() !== cliIdentity.toLowerCase()) {
      throw new Error(
        `The '${remote}' remote is ${gitRepo} but the GitHub CLI targets ${cliIdentity}; ` +
          'use the same repository for git and gh.'
      );
    }
    // The same owner/name on another host is another repository: an explicit
    // GH_REPO host must match the remote's host too.
    const cliHostParts = process.env.GH_REPO ? process.env.GH_REPO.split('/') : [];
    if (gitRepo && cliHostParts.length === 3 && typeof gh.remoteIdentity === 'function') {
      const gitIdentity = gh.remoteIdentity(remote, repoRoot);
      const gitHost = gitIdentity ? gitIdentity.split('/')[0] : '';
      if (gitHost && gitHost.toLowerCase() !== cliHostParts[0].toLowerCase()) {
        throw new Error(
          `The '${remote}' remote is ${gitIdentity} but the GitHub CLI targets ` +
            `${process.env.GH_REPO}; use the same repository for git and gh.`
        );
      }
    }
    // A two-part GH_REPO carries no host: the CLI resolves it on its default
    // host (GH_HOST, else its configured default, else github.com), while the
    // REST helpers use the remote's.
    if (gitRepo && cliHostParts.length === 2 && typeof gh.remoteIdentity === 'function') {
      const gitIdentity = gh.remoteIdentity(remote, repoRoot);
      const gitHost = gitIdentity ? gitIdentity.split('/')[0] : '';
      const cliHost = String(
        process.env.GH_HOST ||
          (typeof gh.ghDefaultHost === 'function' && gh.ghDefaultHost(repoRoot)) ||
          'github.com'
      ).toLowerCase();
      if (gitHost && gitHost.toLowerCase() !== cliHost) {
        throw new Error(
          `The '${remote}' remote is ${gitIdentity} but GH_REPO=${process.env.GH_REPO} ` +
            `resolves on ${cliHost}; add the host to GH_REPO or use the same host for git and gh.`
        );
      }
    }
    // gh fills {owner}/{repo} from its selected repository: if that repository
    // is the same owner/name on another host, the preflight reads would check a
    // different repository than the one released. Refuse unless the hosts agree.
    if (gitRepo && !process.env.GH_REPO && typeof gh.ghDefaultHost === 'function') {
      const gitIdentity =
        typeof gh.remoteIdentity === 'function' ? gh.remoteIdentity(remote, repoRoot) : null;
      const gitHost = gitIdentity ? gitIdentity.split('/')[0] : '';
      const ghHost = gh.ghDefaultHost(repoRoot);
      if (gitHost && ghHost && gitHost.toLowerCase() !== ghHost.toLowerCase()) {
        throw new Error(
          `The '${remote}' remote is ${gitIdentity} but the GitHub CLI's default repository is ` +
            `on ${ghHost}; use the same repository host for git and gh.`
        );
      }
    }
    // The REST helpers bind to origin when GH_REPO is unset, whatever the
    // release remote is: origin must agree with the repository the CLI selects,
    // or reads go to another host. (The release remote may be a local mirror.)
    if (!process.env.GH_REPO && typeof gh.ghDefaultHost === 'function') {
      // Only the host matters here, and only the one the REST helpers use: a
      // split origin (fetch one repository, push another) is not a reason to
      // stop a release that never pushes through origin.
      const originHost = typeof gh.githubHost === 'function' ? gh.githubHost(repoRoot) || '' : '';
      const ghHost = gh.ghDefaultHost(repoRoot);
      if (originHost && ghHost && originHost.toLowerCase() !== ghHost.toLowerCase()) {
        throw new Error(
          `The 'origin' remote is on ${originHost} but the GitHub CLI's default repository is ` +
            `on ${ghHost}; use the same repository host for git and gh.`
        );
      }
    }
    // With GH_REPO unset the CLI resolves origin, and the gh helpers bind their
    // API calls to origin's host: a release remote on another host would push
    // the tag to one repository while gh reads another.
    if (gitRepo && !process.env.GH_REPO && typeof gh.remoteIdentity === 'function') {
      const identityParts = (identity) => (identity ? identity.split('/') : []);
      const gitIdentity = gh.remoteIdentity(remote, repoRoot);
      const gitHost = identityParts(gitIdentity).length === 3 ? identityParts(gitIdentity)[0] : '';
      // Origin only supplies the host the REST calls bind to: its push
      // destinations are not validated here (nothing is pushed through it).
      const originHost = typeof gh.githubHost === 'function' ? gh.githubHost(repoRoot) || '' : '';
      if (gitHost && originHost && gitHost.toLowerCase() !== originHost.toLowerCase()) {
        throw new Error(
          `The '${remote}' remote is ${gitIdentity} but origin is on ${originHost}; ` +
            `use the same repository host for git and gh.`
        );
      }
    }

    // Only PRs whose head is the configured integration repository are used.
    // When the remote identity is unknown (e.g. a local path remote), the
    // GitHub CLI's resolved repository is the identity to compare against, so a
    // fork PR is still refused; with neither known there is nothing to compare.
    const integrationRepo = gitRepo ? gitRepo.toLowerCase() : '';
    const expectedHeadRepo = integrationRepo || (cliIdentity ? cliIdentity.toLowerCase() : '');
    const inIntegrationRepo = (pull) => {
      if (!expectedHeadRepo) return true;
      const head =
        pull && pull.headRepository && pull.headRepository.nameWithOwner
          ? String(pull.headRepository.nameWithOwner).toLowerCase()
          : '';
      return head === expectedHeadRepo;
    };
    // Links belong to the repository that receives the release (the selected
    // remote), not to origin, which may be a fork. An explicit repo wins, then
    // the remote, then the CLI's resolved identity (the same one used to
    // verify the PRs), then its GH_REPO slug, then origin. Both the preflight
    // compile and the final one use the same slug.
    const cliSlug = process.env.GH_REPO ? process.env.GH_REPO.split('/').slice(-2).join('/') : '';
    const repoSlug =
      repo ||
      gitRepo ||
      (gh.ghDefaultRepo ? gh.ghDefaultRepo(repoRoot) : '') ||
      cliSlug ||
      (gh.originRepo ? gh.originRepo(repoRoot) : '') ||
      '';
    const webBaseUrl =
      typeof gh.webBaseUrl === 'function' ? gh.webBaseUrl(remote, repoRoot) : undefined;

    // 1. Version: the integration head is the revision being promoted
    step('Read and validate VERSION');
    git.fetchBranch(integrationBranch, remote, repoRoot);
    const integrationSha = git.revParse(`refs/remotes/${remote}/${integrationBranch}`, repoRoot);
    // VERSION is read after the readiness revision is selected: a completed
    // promotion releases its recorded parent, not the current tip.
    completeLastStep(result.steps);

    // 2. Readiness: merged PR, green CI on the integration head, matching VERSION
    step(`Verify release PR #${prNumber} is merged with green CI`);
    const pr = gh.getPullRequestState(prNumber, { cwd: repoRoot });
    if (pr && pr.baseRefName && pr.baseRefName !== integrationBranch) {
      throw new Error(
        `Phase 1 PR #${prNumber} targets ${pr.baseRefName}, not ${integrationBranch}; ` +
          `pass the release PR that merged into ${integrationBranch}.`
      );
    }
    // The promotion candidate is selected before readiness: a completed
    // promotion is validated at its recorded integration parent, whose CI
    // gated the release, not at a tip that may be a sync merge with CI still
    // pending. A new promotion validates the current integration head.
    let readinessSha = integrationSha;
    let readinessRepoVersion = null;
    let productionPr = null;
    git.fetchBranch(productionBranch, remote, repoRoot);
    // Full ref names: a local tag such as origin/main must not shadow the branch.
    const productionHead = git.revParse(`refs/remotes/${remote}/${productionBranch}`, repoRoot);
    const commitsToPromote = Number(
      git
        .executeGit(
          ['--no-replace-objects', 'rev-list', '--count', `${productionHead}..${integrationSha}`],
          repoRoot
        )
        .trim() || 0
    );
    if (productionPrNumber) {
      productionPr = gh.getPullRequestState(productionPrNumber, { cwd: repoRoot });
      if (!productionPr) {
        throw new Error(`Production PR #${productionPrNumber} could not be read.`);
      }
      if (!inIntegrationRepo(productionPr)) {
        throw new Error(
          `PR #${productionPrNumber} head repository is ` +
            `${(productionPr.headRepository && productionPr.headRepository.nameWithOwner) || 'unknown'}, ` +
            `not ${expectedHeadRepo || 'the repository gh targets'}; refusing to use it.`
        );
      }
      if (
        productionPr.baseRefName !== productionBranch ||
        productionPr.headRefName !== integrationBranch
      ) {
        throw new Error(
          `PR #${productionPrNumber} is ${productionPr.headRefName} → ${productionPr.baseRefName}, ` +
            `not ${integrationBranch} → ${productionBranch}; refusing to use it.`
        );
      }
    } else {
      productionPr =
        gh
          .findOpenPullRequest({
            base: productionBranch,
            head: integrationBranch,
            headRepository: expectedHeadRepo,
            cwd: repoRoot,
          })
          .find(inIntegrationRepo) || null;
      if (!productionPr && commitsToPromote === 0 && typeof gh.findPullRequest === 'function') {
        // Recover the completed production PR instead of trusting the branch tip.
        productionPr =
          gh
            .findPullRequest({
              base: productionBranch,
              head: integrationBranch,
              headRepository: expectedHeadRepo,
              state: 'merged',
              cwd: repoRoot,
            })
            .find(inIntegrationRepo) || null;
      }
    }
    // A PR selected for merging must be open or already merged: a closed,
    // unmerged one would fail only at the merge call, after a preview planned it.
    if (productionPr) {
      const productionState = String(productionPr.state || '').toUpperCase();
      if (productionState === 'CLOSED' && !productionPr.mergedAt) {
        throw new Error(
          `PR #${productionPr.number} is closed without being merged; ` +
            'reopen it or pass an open replacement PR.'
        );
      }
      if (
        (productionState === 'MERGED' || Boolean(productionPr.mergedAt)) &&
        productionPr.mergeCommit &&
        productionPr.mergeCommit.oid
      ) {
        let parents = [];
        try {
          parents = git
            .executeGit(
              [
                '--no-replace-objects',
                'rev-list',
                '--parents',
                '-n',
                '1',
                productionPr.mergeCommit.oid,
              ],
              repoRoot
            )
            .trim()
            .split(/\s+/)
            .slice(1);
        } catch {
          parents = [];
        }
        // The recorded integration parent is the revision this promotion released.
        if (parents[1]) {
          readinessSha = parents[1];
          const recordedVersion = readVersionAt(git, parents[1], repoRoot);
          if (recordedVersion) {
            // Resume the recorded release even when develop has advanced (or
            // dropped VERSION); it is validated below.
            readinessRepoVersion = recordedVersion;
          }
        }
      }
    }
    if (!readinessRepoVersion) {
      // A new promotion reads the current integration tip; a completed one was
      // already read at its recorded parent.
      readinessRepoVersion = readVersionAt(git, readinessSha, repoRoot);
    }
    if (!readinessRepoVersion) {
      throw new Error(
        `No VERSION at ${integrationBranch} (${readinessSha}); refusing to promote an unversioned revision.`
      );
    }
    const version = releaseNotes.plainVersion(requestedVersion || readinessRepoVersion);
    if (!versionManager.isValidSemVer(version)) {
      throw new Error(`Invalid release version '${version}': expected SemVer MAJOR.MINOR.PATCH.`);
    }
    result.version = version;
    result.tag = `v${version}`;

    const prMerged =
      pr && (String(pr.state || '').toUpperCase() === 'MERGED' || Boolean(pr.mergedAt));
    if (prMerged) {
      const mergeOid = pr.mergeCommit && pr.mergeCommit.oid;
      if (!mergeOid) {
        throw new Error(
          `Phase 1 PR #${prNumber} has no confirmed merge commit; cannot verify it belongs to this promotion.`
        );
      }
      try {
        git.executeGit(
          ['--no-replace-objects', 'cat-file', '-e', `${mergeOid}^{commit}`],
          repoRoot
        );
      } catch {
        // Without the merge commit, ancestry cannot be verified: stop instead
        // of promoting the integration head unverified.
        throw new Error(
          `Phase 1 PR #${prNumber} merge commit ${mergeOid} is not in this checkout; ` +
            `fetch ${integrationBranch} with its full history and retry.`
        );
      }
      try {
        git.executeGit(
          ['--no-replace-objects', 'merge-base', '--is-ancestor', mergeOid, integrationSha],
          repoRoot
        );
      } catch {
        throw new Error(
          `Phase 1 PR #${prNumber} merge commit ${mergeOid} is not part of ` +
            `${integrationBranch} (${integrationSha}); the PR does not belong to this promotion.`
        );
      }
      // The merge commit must carry this release's version. Ancestry (not
      // equality) stays the check, so a later notes commit can still pass.
      const mergeVersion = readVersionAt(git, mergeOid, repoRoot);
      if (releaseNotes.plainVersion(mergeVersion || '') !== version) {
        throw new Error(
          `Phase 1 PR #${prNumber} merge commit ${mergeOid}: VERSION is ` +
            `${mergeVersion || 'missing'} but the version being released is ${version}.`
        );
      }
      // The supplied PR must have introduced it: compare the version at the
      // integration revision just before the merge with the merged version.
      const introduced = introducedVersion(
        git,
        pr,
        mergeOid,
        releaseNotes.plainVersion(mergeVersion || ''),
        repoRoot,
        () => readPhase1Commits(gh, pr, prNumber, repoRoot),
        remote
      );
      if (!introduced) {
        throw new Error(
          `Phase 1 PR #${prNumber} did not introduce VERSION ${version}: its base already had it.`
        );
      }
    }
    const integrationChecks = gh.getCommitChecks(readinessSha, { cwd: repoRoot });
    const readiness = decidePhase2Readiness({
      pr,
      version,
      repoVersion: readinessRepoVersion,
      integrationChecks,
      requiredChecks,
    });
    if (!readiness.ready) {
      throw new Error(`Phase 2 refused: ${readiness.errors.join(' ')}`);
    }
    // One expected set for every later CI read: the configured checks plus the
    // ones the integration head reported when readiness passed.
    const expectedChecks = expectedReleaseChecks(requiredChecks, integrationChecks);
    completeLastStep(result.steps);

    // 3. Drift: production must not hold commits integration lacks
    step(`Check ${productionBranch} for commits missing from ${integrationBranch}`);
    // The range starts from the validated integration head, not the live ref.
    const range = `${integrationSha}..${productionHead}`;
    const productionAhead = Number(
      git.executeGit(['--no-replace-objects', 'rev-list', '--count', range], repoRoot).trim() || 0
    );
    const driftCommits =
      productionAhead > 0
        ? git
            .executeGit(
              ['--no-replace-objects', 'log', '--oneline', '--no-decorate', '-n', '5', range],
              repoRoot
            )
            .split('\n')
            .filter(Boolean)
        : [];
    // A merged production PR whose merge commit is the production head may
    // explain the drift, but only when that merge is this promotion: its
    // production parent must be an ancestor of the validated revision and its
    // integration parent must be a recorded revision of it (the release
    // version). Otherwise drift is still refused.
    let promotionHead = '';
    let promotionRevision = '';
    let promotionBase = '';
    let promotionRecovered = false;
    let promotionInvalid = '';
    if (
      productionPr &&
      (String(productionPr.state || '').toUpperCase() === 'MERGED' ||
        Boolean(productionPr.mergedAt)) &&
      productionPr.mergeCommit &&
      productionPr.mergeCommit.oid
    ) {
      const candidate = productionPr.mergeCommit.oid;
      let parents = [];
      try {
        parents = git
          .executeGit(
            ['--no-replace-objects', 'rev-list', '--parents', '-n', '1', candidate],
            repoRoot
          )
          .trim()
          .split(/\s+/)
          .slice(1);
      } catch {
        parents = [];
      }
      // The recorded integration parent carries the version being released;
      // newer integration commits stay out of this retried release.
      const recordedVersion = parents[1] ? readVersionAt(git, parents[1], repoRoot) : null;
      const phase1Merge = pr && pr.mergeCommit && pr.mergeCommit.oid;
      const recoveredSource = parents[1] ? gh.getCommitChecks(parents[1], { cwd: repoRoot }) : [];
      // Judge the recorded parent by its own expected checks. When readiness
      // already read that same revision, reuse its set so a check lost between
      // the two reads is still reported missing.
      const recoveredExpected =
        parents[1] && parents[1] === readinessSha
          ? expectedChecks
          : expectedReleaseChecks(requiredChecks, recoveredSource);
      const recoveredChecks = summariseChecks(recoveredSource, recoveredExpected);
      const recoveredNotSuccessful = requiredChecksNotSuccessful(recoveredSource, requiredChecks);
      const recoveredCiGreen =
        Boolean(parents[1]) &&
        !recoveredChecks.pending.length &&
        !recoveredChecks.fail.length &&
        !recoveredChecks.missing.length &&
        !recoveredNotSuccessful.length &&
        recoveredSource.some(isSuccessfulCheck);
      // A promotion merge adds nothing: the commit that would be tagged must carry
      // exactly the checked integration parent's tree. A conflict resolution or an
      // extra commit inside the merge changes it, and none of the checks above notice.
      const sameTree = (a, b) => {
        const tree = (rev) => {
          try {
            // revParse peels to a commit (^{commit}), so ask for the tree separately.
            const commit = git.revParse(rev, repoRoot);
            return git.executeGit(
              ['--no-replace-objects', 'rev-parse', '--verify', `${commit}^{tree}`],
              repoRoot
            );
          } catch {
            return null;
          }
        };
        const left = a ? tree(a) : null;
        return Boolean(left) && left === (b ? tree(b) : null);
      };
      const valid =
        // Production's parent must be contained in integration's parent, or
        // the promotion brought commits integration never had.
        isAncestor(git, parents[0], parents[1], repoRoot) &&
        isAncestor(git, parents[1], integrationSha, repoRoot) &&
        releaseNotes.plainVersion(recordedVersion || '') === version &&
        // The merge commit that would be tagged must carry the release version too.
        releaseNotes.plainVersion(readVersionAt(git, candidate, repoRoot) || '') === version &&
        sameTree(candidate, parents[1]) &&
        recoveredCiGreen &&
        (!phase1Merge || isAncestor(git, phase1Merge, parents[1], repoRoot));
      if (valid) {
        if (candidate === productionHead) {
          promotionRecovered = true;
          promotionRevision = parents[1];
          promotionBase = parents[0];
          // Only this exact head explains production drift.
          promotionHead = candidate;
        } else {
          // A production commit landed after this promotion (for example a
          // hotfix synced back into integration): the existing tag must be
          // reconciled manually rather than published for an older merge.
          promotionInvalid =
            `The production PR #${productionPr.number} merged as ${candidate}, but ` +
            `${productionBranch} has advanced to ${productionHead}; reconcile the existing ` +
            'tag with the production drift manually.';
        }
      } else {
        promotionInvalid =
          `The recovered production merge ${candidate} for PR #${productionPr.number} failed ` +
          'validation (parents, VERSION, CI or Phase 1 ancestry); refusing to tag it.';
        if (candidate !== productionHead) {
          // Not this head: drift cannot explain it, so stop now.
          throw new Error(promotionInvalid);
        }
      }
    }
    result.drift = decideDrift({
      productionAhead: promotionHead ? 0 : productionAhead,
      commits: driftCommits,
      integrationBranch,
      productionBranch,
      remote,
    });
    if (result.drift.drifted) {
      // The unvalidated recovered merge is named too: a sync cycle alone would
      // not fix a merge that is not this promotion.
      throw new Error(
        `${result.drift.message} ${result.drift.resolution}` +
          (promotionInvalid ? ` ${promotionInvalid}` : '')
      );
    }
    // Even with no drift, an unvalidated recovered merge is never tagged.
    if (promotionInvalid) {
      throw new Error(promotionInvalid);
    }
    // Settle the drift step before recording the recovered promotion.
    completeLastStep(result.steps);
    if (promotionRecovered) {
      step(
        `PR #${productionPr.number} already promoted ${promotionRevision} as ${productionPr.mergeCommit.oid}`,
        'complete'
      );
    }
    // A missing changelog section must stop the release before production changes.
    // A verified promotion is checked at its confirmed merge instead.
    let integrationChangelog = '';
    if (!promotionRecovered) {
      let hasIntegrationChangelog = false;
      let integrationChangelogEntry;
      try {
        // A tree lookup decides presence; Git's diagnostic text does not. A
        // failed lookup keeps its error instead of reading as an absent file.
        integrationChangelogEntry = git.executeGit(
          ['--no-replace-objects', 'ls-tree', '--name-only', integrationSha, '--', 'CHANGELOG.md'],
          repoRoot
        );
        hasIntegrationChangelog = Boolean(integrationChangelogEntry);
      } catch (error) {
        throw new Error(`Could not check CHANGELOG.md at ${integrationSha}: ${error.message}`, {
          cause: error,
        });
      }
      if (hasIntegrationChangelog) {
        integrationChangelog = git.executeGit(
          ['--no-replace-objects', 'show', `${integrationSha}:CHANGELOG.md`],
          repoRoot,
          {
            maxBuffer: 64 * 1024 * 1024,
            trim: false, // the file's own leading indentation is data
          }
        );
      }
    }

    // Resolve the compare base against the checked production head before any
    // production change: missing tag history must stop the release here.
    const previousTag =
      requestedPreviousTag ||
      latestVersionTag(
        git,
        repoRoot,
        promotionRecovered && promotionBase ? promotionBase : productionHead,
        result.tag,
        remote
      );

    if (!promotionRecovered) {
      // Compile exactly as the final step will, so a deterministic failure
      // (for example an oversized footer) stops before production changes.
      // The final compilation still runs at the confirmed merge commit.
      try {
        const preflight = releaseNotes.compileReleaseNotes({
          changelog: integrationChangelog,
          version,
          tag: result.tag,
          repo: repoSlug,
          previousTag,
          webBaseUrl,
        });
        if (!preflight.sectionFound) {
          throw new Error(`No changelog section for ${version} at ${integrationSha}.`);
        }
      } catch (error) {
        throw new Error(
          `Release notes for ${result.tag} do not compile at ${integrationSha}: ${error.message} ` +
            `Fix them before promoting to ${productionBranch}.`,
          { cause: error }
        );
      }
    }

    let productionMerged =
      productionPr &&
      (String(productionPr.state || '').toUpperCase() === 'MERGED' ||
        Boolean(productionPr.mergedAt));
    // An open production PR is merged even with nothing to promote: the merge
    // still creates a commit on production. The later guards must know.
    const willMergeProductionPr = Boolean(productionPr && !productionMerged);

    // A tag that already exists cannot point at the merge commit this run will
    // create: refuse before the production PR is planned, opened or merged, in
    // preview and live runs alike. The final tag decision handles recovered
    // merges.
    const preMergeLocalTag = readLocalTagCommit(git, result.tag, repoRoot);
    const preMergeRemote = git.remoteTagInfo(result.tag, remote, repoRoot);
    const preMergeRemoteTag = preMergeRemote
      ? preMergeRemote.commit || preMergeRemote.object
      : null;
    if (
      (commitsToPromote > 0 || willMergeProductionPr) &&
      !promotionRecovered &&
      (preMergeLocalTag || preMergeRemoteTag)
    ) {
      throw new Error(
        `Tag ${result.tag} already exists at ${preMergeLocalTag || preMergeRemoteTag} but this ` +
          'run would create a new production merge commit; refusing to merge production ' +
          'until the tag is removed or moved.'
      );
    }
    // A draft release would only block publication after production changed:
    // refuse it before the merge. The release step keeps its own draft check.
    // A dry run merges nothing, so it reports a draft later instead of refusing.
    const preflightRelease = gh.getRelease(result.tag, { cwd: repoRoot });
    if (!dryRun && preflightRelease && preflightRelease.isDraft && !publishDraft) {
      throw new Error(
        `Release ${result.tag} exists as a draft, not a published release; ` +
          're-run Phase 2 with publishDraft: true to publish it.'
      );
    }

    // The Latest lookup decides whether the release may become Latest. It is
    // read-only, so a failure must stop the run here rather than after the
    // merge and the tag push (the final read before publication still runs).
    if (
      !version.split('+')[0].includes('-') &&
      !(preflightRelease && !preflightRelease.isDraft) &&
      typeof gh.getLatestRelease === 'function'
    ) {
      gh.getLatestRelease({ cwd: repoRoot });
    }

    // 4. Merge integration into production: merge commit, keep the branch
    step(`Merge ${integrationBranch} into ${productionBranch} with a merge commit`);

    if (productionMerged && commitsToPromote > 0 && !promotionRecovered) {
      throw new Error(
        `PR #${productionPr.number} is already merged but ${integrationBranch} has ` +
          `${commitsToPromote} commit(s) ${productionBranch} does not; it is not this release's ` +
          `production PR. Pass the right PR or sync ${productionBranch} back into ${integrationBranch}.`
      );
    }

    // The repository setting can delete the head branch even without --delete-branch.
    // These guards protect the merge itself, so they also apply when an open
    // production PR will be merged while production already contains the
    // integration (zero commits to promote).

    // A published release whose tag is gone would be re-tagged at a new merge
    // commit and still reported as the existing release: consumers of the
    // version name would silently get different content. Only the report-only
    // path creates no tag, so only it is exempt - a recovered promotion tags
    // too. A local tag is no evidence either: the release is served from the
    // remote, and the local tag may point somewhere else.
    const reportsOnly = !productionPr && !promotionRecovered && commitsToPromote === 0;
    if (preflightRelease && !preflightRelease.isDraft && !preMergeRemoteTag && !reportsOnly) {
      throw new Error(
        `Release ${result.tag} is published but its tag is missing on ${remote}; a new or ` +
          'restored tag could point the existing release at different content. Restore the ' +
          'original tag or delete the release before promoting.'
      );
    }
    if (
      (commitsToPromote > 0 || willMergeProductionPr) &&
      !promotionRecovered &&
      typeof gh.getBranchMergeSafety === 'function'
    ) {
      const safety = gh.getBranchMergeSafety(integrationBranch, { cwd: repoRoot });
      if (safety.deleteOnMerge && !safety.blocksDeletion) {
        throw new Error(
          `${integrationBranch} could be deleted when the production PR merges: ` +
            'delete_branch_on_merge is enabled and branch protection does not confirm it ' +
            'blocks deletions. Protect the branch or disable the setting first.'
        );
      }
      if (safety.allowMergeCommit !== true) {
        throw new Error(
          safety.allowMergeCommit === false
            ? 'The repository does not allow merge commits, but the production promotion ' +
                'requires one; enable merge commits first.'
            : 'Cannot confirm that the repository allows merge commits (the token may lack ' +
                'contents:write, so GitHub omits the setting); the production promotion ' +
                'requires one.'
        );
      }
      if (
        typeof gh.branchRequiresLinearHistory === 'function' &&
        gh.branchRequiresLinearHistory(productionBranch, { cwd: repoRoot }) === true
      ) {
        throw new Error(
          `The ${productionBranch} branch requires linear history, which rejects the merge commit ` +
            'the production promotion needs (never a squash). Allow merge commits on ' +
            `${productionBranch} for the release, or promote it by hand, then re-run Phase 2 ` +
            'with productionPrNumber.'
        );
      }
      const queueMethod =
        typeof gh.getMergeQueueMethod === 'function'
          ? gh.getMergeQueueMethod(productionBranch, { cwd: repoRoot })
          : '';
      if (queueMethod) {
        // With a merge queue, `gh pr merge` only enqueues and returns; the queue
        // merges later, and the agent cannot verify the commit it produces.
        // A squash or rebase queue lands the changes without the merge commit
        // the retry requires, so only a merge-commit queue is offered.
        const method = String(queueMethod).toUpperCase();
        throw new Error(
          `The ${productionBranch} branch uses a merge queue (${method.toLowerCase()}); ` +
            'the release agent cannot verify the merge commit it would produce. ' +
            (method === 'MERGE'
              ? 'Merge the promotion PR through the queue, then re-run Phase 2 with productionPrNumber.'
              : 'The queue does not produce a merge commit; change the queue method to a merge ' +
                'commit or use an approved merge-commit path, then re-run Phase 2.')
        );
      }
    }

    if (productionPr) {
      result.productionPr = {
        number: productionPr.number,
        url: productionPr.url,
        existing: true,
      };
    } else if (commitsToPromote === 0) {
      // A previous run already promoted this revision: go on to tag and release.
      result.productionPr = { number: null, url: null, alreadyPromoted: true };
      finishLastStep(
        result.steps,
        'complete',
        `Nothing to promote: ${productionBranch} already contains ${integrationSha}`
      );
    } else if (dryRun) {
      result.productionPr = { number: null, url: null, planned: true };
      step(`Would open a PR from ${integrationBranch} to ${productionBranch}`, 'pending');
      step('Would merge it with --merge (no branch deletion)', 'pending');
    } else {
      productionPr = gh.createPullRequest(
        {
          title: `chore: Release ${result.tag}`,
          body: [
            `Release ${result.tag} from ${integrationBranch} to ${productionBranch}.`,
            '',
            '## Linked issues & merged PRs',
            '',
            `N/A - promotes the merged Phase 1 release PR #${prNumber}.`,
            '',
            '## Changelog',
            '',
            `See the ${result.tag} section in CHANGELOG.md; the GitHub Release carries the compiled notes.`,
          ].join('\n'),
          base: productionBranch,
          head: integrationBranch,
          // The head is the repository this release validated, not origin.
          headRepository: expectedHeadRepo || '',
        },
        { cwd: repoRoot }
      );
      result.productionPr = { number: productionPr.number, url: productionPr.url };
    }

    let mergedThisRun = false;
    // A dry run cannot merge a draft PR: later plans say the action waits for it.
    let draftBlocked = false;
    if (productionPr && !productionMerged) {
      if (dryRun) {
        draftBlocked = Boolean(productionPr.draft);
        finishLastStep(
          result.steps,
          'pending',
          productionPr.draft
            ? `PR #${productionPr.number} is a draft; it must be marked ready for review before merging`
            : `Would merge PR #${productionPr.number} with --merge (no branch deletion)`
        );
      } else {
        // Pin both heads: the merge must promote exactly the validated revision.
        git.fetchBranch(integrationBranch, remote, repoRoot);
        const current = git.revParse(`refs/remotes/${remote}/${integrationBranch}`, repoRoot);
        if (current !== integrationSha) {
          throw new Error(
            `${integrationBranch} moved from ${integrationSha} to ${current} after validation; ` +
              're-run Phase 2 to validate the new head.'
          );
        }
        git.fetchBranch(productionBranch, remote, repoRoot);
        const currentProduction = git.revParse(
          `refs/remotes/${remote}/${productionBranch}`,
          repoRoot
        );
        if (currentProduction !== productionHead) {
          throw new Error(
            `${productionBranch} moved from ${productionHead} to ${currentProduction} after the ` +
              'drift check; re-run Phase 2 to inspect the new production head.'
          );
        }
        // The merge request carries no base guard: re-read and refuse a wrong PR.
        const refreshedPr = gh.getPullRequestState(productionPr.number, { cwd: repoRoot });
        if (
          !refreshedPr ||
          refreshedPr.baseRefName !== productionBranch ||
          refreshedPr.headRefName !== integrationBranch
        ) {
          throw new Error(
            `PR #${productionPr.number} is ` +
              `${refreshedPr ? `${refreshedPr.headRefName} → ${refreshedPr.baseRefName}` : 'unreadable'}, ` +
              `not ${integrationBranch} → ${productionBranch}; refusing to merge it.`
          );
        }
        // A same-named branch in another repository is not this promotion: the
        // created PR must come from the validated integration repository.
        if (expectedHeadRepo) {
          const refreshedHead =
            refreshedPr.headRepository && refreshedPr.headRepository.nameWithOwner
              ? String(refreshedPr.headRepository.nameWithOwner).toLowerCase()
              : '';
          if (refreshedHead !== expectedHeadRepo) {
            throw new Error(
              `PR #${productionPr.number} head repository is ` +
                `${refreshedHead || 'unknown'}, not ${expectedHeadRepo}; refusing to merge it.`
            );
          }
        }
        if (refreshedPr.draft) {
          throw new Error(
            `PR #${productionPr.number} is a draft; mark it ready for review and re-run Phase 2.`
          );
        }
        // CI must still be green on the pinned head, as readiness required.
        // Each field is encoded, so no name or state can forge a boundary.
        const checkSignature = (list) =>
          JSON.stringify(
            list
              .map((check) =>
                JSON.stringify([
                  check.name || check.context || '',
                  check.status || '',
                  check.conclusion || check.state || '',
                ])
              )
              .sort()
          );
        const currentChecks = gh.getCommitChecks(integrationSha, { cwd: repoRoot });
        const currentSummary = summariseChecks(currentChecks, expectedChecks);
        const currentNotSuccessful = requiredChecksNotSuccessful(currentChecks, requiredChecks);
        // Skipped and neutral checks count as passing, but a head where none
        // actually succeeded is not green - the same rule as readiness.
        const currentSucceeded = currentChecks.some(isSuccessfulCheck);
        if (
          !currentChecks.length ||
          !currentSucceeded ||
          currentSummary.fail.length ||
          currentSummary.pending.length ||
          currentSummary.missing.length ||
          currentNotSuccessful.length
        ) {
          throw new Error(
            `CI on ${integrationBranch} (${integrationSha}) is no longer green: ` +
              `${
                [
                  ...(currentChecks.length && !currentSucceeded
                    ? ['no check actually succeeded']
                    : []),
                  ...currentSummary.missing.map((name) => `${name} (missing)`),
                  ...currentSummary.fail,
                  ...currentSummary.pending,
                  ...currentNotSuccessful.map((name) => `${name} (not successful)`),
                ].join(', ') || 'no results'
              }; refusing to merge production.`
          );
        }
        // Both sources are read again: a changed observation cannot be trusted.
        const recheck = gh.getCommitChecks(integrationSha, { cwd: repoRoot });
        if (checkSignature(currentChecks) !== checkSignature(recheck)) {
          throw new Error(
            `CI results for ${integrationBranch} (${integrationSha}) changed between reads; ` +
              'refusing to merge production.'
          );
        }
        gh.mergePullRequest(productionPr.number, {
          method: 'merge',
          deleteAfter: false,
          matchHeadCommit: integrationSha,
          cwd: repoRoot,
        });
        mergedThisRun = true;
        productionPr = gh.getPullRequestState(productionPr.number, { cwd: repoRoot });
        const mergedState = String((productionPr && productionPr.state) || '').toUpperCase();
        const mergedOid = productionPr && productionPr.mergeCommit && productionPr.mergeCommit.oid;
        if (mergedState !== 'MERGED' || !mergedOid) {
          // Never fall back to the production tip: it may include unrelated commits.
          throw new Error(
            `PR #${productionPr && productionPr.number} is not merged yet; refusing to tag ` +
              `${productionBranch}'s tip. Re-run Phase 2 once the merge completes, or pass ` +
              'productionPrNumber to resume the recorded promotion.'
          );
        }
        completeLastStep(result.steps);
      }
    } else if (productionMerged) {
      finishLastStep(
        result.steps,
        'complete',
        `Production PR #${productionPr.number} is already merged`
      );
    } else if (dryRun && commitsToPromote > 0) {
      // A merge is planned but no PR exists yet: its step stays pending.
      finishLastStep(result.steps, 'pending');
    } else {
      completeLastStep(result.steps);
    }

    // The tag targets the confirmed PR merge commit, not a later production head.
    git.fetchBranch(productionBranch, remote, repoRoot);
    const productionSha = git.revParse(`refs/remotes/${remote}/${productionBranch}`, repoRoot);
    const productionPrMerged =
      productionPr &&
      (String(productionPr.state || '').toUpperCase() === 'MERGED' ||
        Boolean(productionPr.mergedAt));
    const confirmedMerge =
      productionPrMerged && productionPr.mergeCommit && productionPr.mergeCommit.oid
        ? productionPr.mergeCommit.oid
        : null;
    // A merge during this run is expected to move production exactly to the
    // confirmed merge commit. Drift beyond it must still be detected rather
    // than exempted by mergedThisRun.
    if (
      productionHead &&
      productionSha !== productionHead &&
      !(mergedThisRun && confirmedMerge && productionSha === confirmedMerge)
    ) {
      // Unrelated production commits landed after the drift exemption.
      throw new Error(
        `${productionBranch} moved from ${productionHead} to ${productionSha} after validation; ` +
          're-run Phase 2 to inspect the new production commits.'
      );
    }
    // In a dry run the future merge commit does not exist yet.
    const promotionPending =
      dryRun && !productionMerged && (commitsToPromote > 0 || willMergeProductionPr);
    const mergeSha = confirmedMerge || (productionPr || promotionPending ? null : productionSha);
    if (!mergeSha && !dryRun) {
      throw new Error(
        `Production PR #${productionPr && productionPr.number} has no merge commit; refusing to tag ${productionBranch}'s tip.`
      );
    }
    if (mergeSha) {
      try {
        git.executeGit(
          ['--no-replace-objects', 'cat-file', '-e', `${mergeSha}^{commit}`],
          repoRoot
        );
      } catch {
        throw new Error(
          `The production merge commit ${mergeSha} is not in this checkout; fetch ${productionBranch} and retry.`
        );
      }
      // Also for a recovered commit: production may have advanced or dropped it.
      try {
        git.executeGit(
          ['--no-replace-objects', 'merge-base', '--is-ancestor', mergeSha, productionSha],
          repoRoot
        );
      } catch {
        throw new Error(
          `The production merge commit ${mergeSha} is not contained in ${productionBranch} ` +
            `(${productionSha}); refusing to tag it.`
        );
      }
      if (mergedThisRun) {
        // The merge must have joined exactly the validated heads, even when
        // branch protection required the branches to be up to date.
        const parents = git
          .executeGit(
            ['--no-replace-objects', 'rev-list', '--parents', '-n', '1', mergeSha],
            repoRoot
          )
          .trim()
          .split(/\s+/)
          .slice(1);
        // A merge of identical heads is a no-op: git may record one parent.
        const noOpMerge =
          commitsToPromote === 0 &&
          productionHead === integrationSha &&
          parents.length === 1 &&
          parents[0] === productionHead;
        if (
          !noOpMerge &&
          (parents[0] !== productionHead ||
            parents[1] !== integrationSha ||
            !isAncestor(git, parents[0], parents[1], repoRoot))
        ) {
          throw new Error(
            `The production merge commit ${mergeSha} has parents ${parents.join(', ') || 'none'}, ` +
              `not ${productionHead} (${productionBranch}) contained in ${integrationSha} ` +
              `(${integrationBranch}); refusing to tag it.`
          );
        }
      }
    }
    result.mergeCommit = mergeSha;

    // 5. Release notes first: a missing section stops before any tag is created.
    step('Compile release notes');
    // The immutable release revision, not the checkout. In a dry run the merge commit
    // may not exist yet, so the revision being promoted is the one to read.
    const releaseRevision = dryRun && !productionMerged ? integrationSha : mergeSha;
    let changelog = '';
    let hasChangelog = false;
    try {
      // A tree lookup decides presence: only an absent path is an absent
      // section, never a failed Git read.
      const changelogEntry = git.executeGit(
        ['--no-replace-objects', 'ls-tree', '--name-only', releaseRevision, '--', 'CHANGELOG.md'],
        repoRoot
      );
      hasChangelog = Boolean(changelogEntry);
    } catch (error) {
      throw new Error(`Could not check CHANGELOG.md at ${releaseRevision}: ${error.message}`, {
        cause: error,
      });
    }
    if (hasChangelog) {
      // A large changelog exceeds Node's 1 MiB execFileSync default.
      changelog = git.executeGit(
        ['--no-replace-objects', 'show', `${releaseRevision}:CHANGELOG.md`],
        repoRoot,
        {
          maxBuffer: 64 * 1024 * 1024,
          trim: false, // the file's own leading indentation is data
        }
      );
    }
    const notes = releaseNotes.compileReleaseNotes({
      changelog,
      version,
      tag: result.tag,
      repo: repoSlug,
      previousTag,
      webBaseUrl,
    });
    if (!notes.sectionFound) {
      throw new Error(
        `No changelog section for ${version} at ${releaseRevision}; ` +
          'add it before publishing the release.'
      );
    }
    result.releaseNotes = {
      condensed: notes.condensed,
      originalLength: notes.originalLength,
      length: notes.length,
      compareLink: notes.compareLink,
      body: notes.body,
    };
    completeLastStep(result.steps);

    // 6. Annotated tag on the production merge commit; an existing tag is never moved
    let noPromotionPath = false;
    step(`Create annotated tag ${result.tag}`);
    const localTagCommit = readLocalTagCommit(git, result.tag, repoRoot);
    // The remote's peeled target and annotation status decide reuse or refusal.
    const remoteTag = git.remoteTagInfo(result.tag, remote, repoRoot);
    if (remoteTag && !remoteTag.commit) {
      throw new Error(
        remoteTag.target === 'non-commit'
          ? `The remote tag ${result.tag} points at ${remoteTag.object}, which is not a commit; ` +
              'refusing to use it.'
          : `The remote tag ${result.tag} exists but its commit could not be verified in this ` +
              'checkout; fetch tags and retry.'
      );
    }
    const remoteTagCommit = remoteTag ? remoteTag.commit : null;
    // The latest remote observation: the pre-push read, then the verified post-push one.
    let observedTagCommit = remoteTagCommit;
    let tagDecision;
    if (promotionPending) {
      tagDecision = {
        action: 'defer',
        message:
          localTagCommit || remoteTagCommit
            ? `Tag ${result.tag} exists at ${localTagCommit || remoteTagCommit}; its target is checked after the merge.`
            : `Tag ${result.tag} will be created on the merge commit after the merge.`,
      };
    } else {
      // An existing remote tag is not proof of a verified promotion: without a
      // completed promotion, only an existing release is reported untouched.
      const noPromotion = reportsOnly;
      noPromotionPath = noPromotion;
      // The preflight read the release before the merge, and the remote tag can
      // be deleted meanwhile: re-read the release against this fresh remote
      // observation before a tag could be (re)created on the merge commit.
      // Reusing an existing tag is not affected.
      const releaseNow =
        noPromotion || !remoteTagCommit ? gh.getRelease(result.tag, { cwd: repoRoot }) : null;
      if (!noPromotion && !remoteTagCommit && releaseNow && !releaseNow.isDraft) {
        throw new Error(
          `Release ${result.tag} is published but its tag is missing on ${remote}; a new or ` +
            'restored tag could point the existing release at different content. Restore the ' +
            'original tag or delete the release before promoting.'
        );
      }
      const existingRelease = noPromotion ? releaseNow : null;
      if (noPromotion && !existingRelease) {
        throw new Error(
          localTagCommit
            ? `Tag ${result.tag} exists only locally and no production PR verifies the promotion; ` +
                'pass productionPrNumber or remove the tag.'
            : 'No production PR could be recovered and no completed promotion verifies this release; ' +
                'pass productionPrNumber to identify the merge commit.'
        );
      }
      tagDecision = existingRelease
        ? {
            action: 'report',
            message: `Release ${result.tag} already exists; leaving its tag and release unchanged.`,
          }
        : decideTagAction({
            tag: result.tag,
            targetCommit: mergeSha,
            existingCommit: localTagCommit,
            remoteCommit: remoteTagCommit,
            remoteAnnotated: remoteTag ? remoteTag.annotated : undefined,
          });
    }
    result.tag = {
      name: result.tag,
      commit: localTagCommit || remoteTagCommit || mergeSha,
      created: false,
      existing: Boolean(localTagCommit || remoteTagCommit),
      message: tagDecision.message,
    };

    if (tagDecision.action === 'refuse') {
      throw new Error(tagDecision.message);
    }
    if (tagDecision.action === 'create' || tagDecision.action === 'push') {
      // Validate before the dry-run branch, so a preview reports the same refusal.
      if (tagDecision.action === 'push') {
        // A push-only retry may reuse an annotated tag left by a failed push;
        // a lightweight tag is refused rather than pushed or moved.
        const type = git
          .executeGit(
            ['--no-replace-objects', 'cat-file', '-t', `refs/tags/${result.tag.name}`],
            repoRoot
          )
          .trim();
        if (type !== 'tag') {
          throw new Error(
            `Tag ${result.tag.name} exists locally as a lightweight ${type}; refusing to push it. ` +
              'Recreate it as an annotated tag.'
          );
        }
      }
      if (dryRun) {
        finishLastStep(
          result.steps,
          'pending',
          `Would ${tagDecision.action === 'create' ? 'create and push annotated' : 'push existing'} tag ${result.tag.name}`
        );
      } else {
        if (tagDecision.action === 'create') {
          git.createTag(result.tag.name, `Release ${result.tag.name}`, repoRoot, mergeSha);
          // Record the creation immediately: a later push failure must not hide it.
          result.tag.created = true;
        }
        // Pin the object that was validated: read the tag object once, prove it
        // carries the merge commit, and push exactly it, not the mutable ref.
        const tagObject = git
          .executeGit(
            [
              '--no-replace-objects',
              'rev-parse',
              '--verify',
              '--end-of-options',
              `refs/tags/${result.tag.name}`,
            ],
            repoRoot
          )
          .trim();
        // The ref is mutable: read the object once, then judge that exact object.
        // A lightweight tag replaced in between would otherwise pass the peeled
        // commit check and be pushed.
        const tagObjectType = git
          .executeGit(['--no-replace-objects', 'cat-file', '-t', tagObject], repoRoot)
          .trim();
        if (tagObjectType !== 'tag') {
          throw new Error(
            `Tag ${result.tag.name} is ${tagObjectType} at ${tagObject}, not an annotated tag; ` +
              'refusing to push it.'
          );
        }
        if (git.revParse(tagObject, repoRoot) !== mergeSha) {
          throw new Error(
            `Tag ${result.tag.name} resolves to ${tagObject}, which does not carry ${mergeSha}; ` +
              'refusing to push it.'
          );
        }
        const pushedObject = git.pushTag(result.tag.name, remote, repoRoot, tagObject);
        result.tag.object = pushedObject;
        // The tag must carry the production merge commit validated here; a
        // re-read of the mutable local ref is not the source of truth.
        const pushedTag = git.remoteTagInfo(result.tag.name, remote, repoRoot);
        if (!pushedTag || !pushedTag.annotated || pushedTag.commit !== mergeSha) {
          throw new Error(
            `The pushed tag ${result.tag.name} is ` +
              `${pushedTag ? `${pushedTag.annotated ? '' : 'lightweight at '}${pushedTag.commit}` : 'missing'}, ` +
              `not an annotated tag at ${mergeSha}; refusing the release.`
          );
        }
        observedTagCommit = pushedTag.commit;
        completeLastStep(result.steps);
      }
    } else {
      finishLastStep(result.steps, dryRun ? 'pending' : 'complete', tagDecision.message);
    }

    // 7. GitHub release; a published release is reported, a draft is handled
    step(`Publish GitHub release ${result.tag.name}`);
    // A SemVer pre-release component (1.2.0-rc.1) marks the release as a
    // pre-release; build metadata (1.2.0+build.1) does not.
    const prerelease = version.split('+')[0].includes('-');
    const existingRelease = gh.getRelease(result.tag.name, { cwd: repoRoot });
    // GitHub's Latest is a published release, not the highest tag: publishing
    // an older version must not replace a newer one, creation or draft alike.
    // Read lazily, only where a release is created or published.
    const isOlderThanLatest = () => {
      if (prerelease) return false;
      const latestRelease =
        typeof gh.getLatestRelease === 'function' ? gh.getLatestRelease({ cwd: repoRoot }) : null;
      const latestVersion = releaseNotes.plainVersion(
        (latestRelease && latestRelease.tagName) || ''
      );
      // An unknown or non-SemVer Latest is left to GitHub's normal selection.
      if (!latestVersion || !versionManager.isValidSemVer(latestVersion)) return false;
      return compareSemVer(latestVersion, result.tag.name) > 0;
    };
    if (existingRelease && !existingRelease.isDraft) {
      // The release is left unchanged, but the reported commit is re-read so a
      // stale observation is never reported.
      const currentTag = git.remoteTagInfo(result.tag.name, remote, repoRoot);
      if (currentTag && !currentTag.commit) {
        throw new Error(
          currentTag.target === 'non-commit'
            ? `The remote tag ${result.tag.name} points at ${currentTag.object}, which is not a ` +
                'commit; refusing to report it.'
            : `The remote tag ${result.tag.name} exists but its commit could not be verified; ` +
                'fetch tags and retry.'
        );
      }
      const currentCommit = currentTag ? currentTag.commit : null;
      if (observedTagCommit && currentCommit !== observedTagCommit) {
        throw new Error(
          currentCommit
            ? `Remote tag ${result.tag.name} moved from ${observedTagCommit} to ` +
                `${currentCommit}; refusing to report a stale commit.`
            : `Remote tag ${result.tag.name} disappeared after being observed at ` +
                `${observedTagCommit}; refusing to report it.`
        );
      }
      // A completed promotion's tag must stay an annotated tag on the merge
      // commit: a lightweight replacement at the same commit is not the
      // verified tag. A report-only run without promotion evidence is left
      // read-only (its null commit is reported, never invented).
      if (
        mergeSha &&
        !noPromotionPath &&
        (!currentTag || !currentTag.annotated || currentCommit !== mergeSha)
      ) {
        throw new Error(
          `Release ${result.tag.name} exists but its remote tag is ` +
            `${
              currentTag
                ? `${currentTag.annotated ? '' : 'lightweight '}at ${currentCommit}`
                : 'missing'
            }, not an annotated tag at ${mergeSha}; refusing to report it as verified.`
        );
      }
      result.tag.commit = currentCommit;
      result.release = {
        id: existingRelease.tagName,
        url: existingRelease.url,
        existing: true,
      };
      finishLastStep(
        result.steps,
        'complete',
        `Release ${result.tag.name} already exists; leaving it unchanged`
      );
    } else if (existingRelease) {
      // A draft matching the tag is not a published release.
      if (publishDraft && noPromotionPath) {
        // Nothing verifies this draft's tag as a promotion: publishing it
        // would make an unchecked release public. The preview refuses alike.
        throw new Error(
          `Release ${result.tag.name} is a draft and no production promotion verifies it; ` +
            'pass productionPrNumber for the verified production promotion.'
        );
      }
      if (dryRun) {
        result.release = {
          id: existingRelease.tagName,
          url: existingRelease.url,
          existing: true,
          draft: true,
        };
        finishLastStep(
          result.steps,
          'pending',
          publishDraft
            ? draftBlocked
              ? `Draft release ${result.tag.name} would be published after PR #${productionPr.number} is marked ready`
              : `Would publish draft release ${result.tag.name}`
            : `Draft release ${result.tag.name} exists; re-run Phase 2 with publishDraft: true ` +
                'to publish it'
        );
      } else if (publishDraft) {
        // The tag step ran first, but never un-draft a release onto an
        // unchecked target: the remote tag must be the commit this run
        // validated (mergeSha), not merely the tag's own recorded commit.
        const assertPublishTag = () => {
          const tag = git.remoteTagInfo(result.tag.name, remote, repoRoot);
          if (!tag || !tag.annotated || tag.commit !== mergeSha) {
            throw new Error(
              `Release ${result.tag.name} is a draft but its remote tag is ` +
                `${tag ? `${tag.annotated ? '' : 'lightweight at '}${tag.commit}` : 'missing'}, ` +
                `not an annotated tag at ${mergeSha}; refusing to publish it.`
            );
          }
        };
        assertPublishTag();
        // Resolve Latest before the final draft read: that lookup is another
        // chance for the release to change.
        const latest = isOlderThanLatest() ? false : undefined;
        // Another operator may have published it since the first read: never
        // overwrite a published release with this draft's notes. This narrows,
        // but cannot close, the window (only serialising publication would).
        const currentRelease = gh.getRelease(result.tag.name, { cwd: repoRoot });
        if (!currentRelease || !currentRelease.isDraft) {
          throw new Error(
            `Release ${result.tag.name} is no longer a draft (another operator may have ` +
              'published it); refusing to overwrite it.'
          );
        }
        // The lookups above gave the tag another chance to move: repeat the
        // check immediately before the irreversible publish. This narrows the
        // window; it cannot close it (publish accepts no expected tag commit).
        assertPublishTag();
        const published = gh.publishRelease(result.tag.name, {
          body: result.releaseNotes.body,
          prerelease,
          latest,
          // Constrain any recreated tag to the checked commit.
          target: mergeSha,
          cwd: repoRoot,
        });
        // Record the completed edit before checking the tag, so a failed
        // verification still leaves the publication visible in the result.
        result.release = {
          id: (published && published.release && published.release.tagName) || result.tag.name,
          // The edit's own output is the fallback when the read failed.
          url:
            (published && published.release && published.release.url) ||
            (published && published.url) ||
            '',
          existing: true,
          published: Boolean(published && published.edited),
          verified: false,
        };
        if (published && published.verificationError) {
          result.release.verificationError = published.verificationError;
        }
        // The edit and the verification read are separate outcomes, and the
        // published release must still name the checked merge commit.
        const publishedTag = git.remoteTagInfo(result.tag.name, remote, repoRoot);
        if (!publishedTag || !publishedTag.annotated || publishedTag.commit !== mergeSha) {
          throw new Error(
            `Release ${result.tag.name} was un-drafted but its remote tag is ` +
              `${publishedTag ? `${publishedTag.annotated ? '' : 'lightweight at '}${publishedTag.commit}` : 'missing'}, ` +
              `not an annotated tag at ${mergeSha}; refusing to report success.`
          );
        }
        // Both checks passed: only a confirmed read marks it verified.
        const verified = Boolean(published && published.verified && published.release);
        result.release.verified = verified;
        if (verified) {
          result.release.id = published.release.tagName;
          result.release.url = published.release.url;
        }
        if (published && published.verificationError) {
          // The edit succeeded; only the follow-up read failed.
          result.release.verificationError = published.verificationError;
        }
        finishLastStep(
          result.steps,
          verified ? 'complete' : 'pending',
          verified
            ? `Published draft release ${result.tag.name}`
            : `Un-drafted release ${result.tag.name}, but the verification read was inconclusive; confirm it on GitHub`
        );
      } else {
        throw new Error(
          `Release ${result.tag.name} exists as a draft, not a published release; ` +
            're-run Phase 2 with publishDraft: true to publish it.'
        );
      }
    } else if (noPromotionPath) {
      // The same refusal in both modes: the release existed at the first read,
      // vanished, and no production merge verifies it.
      throw new Error(
        `Release ${result.tag.name} existed at the first read but is gone now, and no ` +
          'production merge verifies it; refusing to recreate it.'
      );
    } else if (dryRun) {
      finishLastStep(
        result.steps,
        'pending',
        draftBlocked
          ? `Release ${result.tag.name} would be published after PR #${productionPr.number} is marked ready (${result.releaseNotes.length}-character notes)`
          : `Would publish release ${result.tag.name} with ${result.releaseNotes.length}-character notes`
      );
    } else {
      // The Latest lookup can take time: resolve it first, then confirm the tag
      // is still the annotated tag at mergeSha immediately before creating.
      // --verify-tag/--target do not pin an existing tag, so this is the only
      // pre-write check (the post-write one below stays).
      const latest = isOlderThanLatest() ? false : undefined;
      const preTag = git.remoteTagInfo(result.tag.name, remote, repoRoot);
      if (!preTag || !preTag.annotated || preTag.commit !== mergeSha) {
        throw new Error(
          `The remote tag ${result.tag.name} is ` +
            `${preTag ? `${preTag.annotated ? '' : 'lightweight at '}${preTag.commit}` : 'missing'}, ` +
            `not an annotated tag at ${mergeSha}; refusing to create the release.`
        );
      }
      result.release = gh.createGitHubRelease(
        {
          tag: result.tag.name,
          title: `Release ${result.tag.name}`,
          body: result.releaseNotes.body,
          // The tag is pushed already: fail instead of creating another, and
          // never recreate it somewhere other than the checked merge commit.
          verifyTag: true,
          target: mergeSha,
          prerelease,
          latest,
        },
        { cwd: repoRoot }
      );
      // verifyTag/target cannot pin an existing tag: confirm it after creation.
      const publishedTag = git.remoteTagInfo(result.tag.name, remote, repoRoot);
      if (!publishedTag || !publishedTag.annotated || publishedTag.commit !== mergeSha) {
        // A lightweight tag at the same commit is a mismatch too; the release
        // is not undone, it is reported.
        throw new Error(
          `The release ${result.tag.name} was created but its remote tag is ` +
            `${publishedTag ? `${publishedTag.annotated ? '' : 'lightweight at '}${publishedTag.commit}` : 'missing'}, ` +
            `not an annotated tag at ${mergeSha}; check it on GitHub.`
        );
      }
      completeLastStep(result.steps);
    }

    const summary = [];
    const unverifiedPublication =
      result.release && result.release.published && result.release.verified === false;
    // An existing published release that was only verified is not "released"
    // by this run: automation reads the first line, so it must be accurate.
    const unchangedRelease =
      result.release &&
      result.release.existing &&
      !result.release.published &&
      !result.release.draft;
    summary.push(
      dryRun
        ? 'Dry run: nothing was merged, tagged or released.'
        : unverifiedPublication
          ? `Un-drafted ${result.tag.name}, but its publication could not be verified.`
          : unchangedRelease
            ? `${confirmedMerge || promotionRecovered ? 'Verified' : 'Found'} ${result.tag.name}: its release already existed and was left unchanged.`
            : `Released ${result.tag.name}.`
    );
    if (result.releaseNotes.condensed) {
      summary.push(
        `Release notes were condensed from ${result.releaseNotes.originalLength} to ` +
          `${result.releaseNotes.length} characters (GitHub's limit is ` +
          `${releaseNotes.GITHUB_RELEASE_BODY_LIMIT}).`
      );
    }
    if (result.tag.existing) {
      summary.push(`Tag ${result.tag.name} already existed and was not moved.`);
    }
    if (result.release && result.release.published && result.release.verified) {
      summary.push(`Draft release ${result.tag.name} was published.`);
    }
    result.status = 'success';
    result.message = summary.join(' ');
    return result;
  } catch (error) {
    result.status = 'failed';
    result.message = error.message;
    // Do not leave a step in-progress when the workflow returns failed.
    finishLastStep(result.steps, 'failed');
    result.steps.push({ step: `Error: ${error.message}`, status: 'failed' });
    return result;
  }
}

module.exports = {
  releaseWorkflow,
  releasePhase2,
  validateRelease,
  decidePhase2Readiness,
  decideDrift,
  decideTagAction,
  classifyCheck,
  summariseChecks,
  expectedReleaseChecks,
  REQUIRED_RELEASE_CHECKS,
  // Exposed for the rebase-evidence tests with a real repository.
  rebasedBaseRevision,
  introducedVersion,
};
