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

    const pushed = gitOps.push(currentBranch, 'origin', repoRoot);
    if (!pushed) {
      throw new Error(
        `Failed to push branch '${currentBranch}' to origin before creating PR. ` +
          `The version bump commit remains on '${currentBranch}': retry the push and open the PR manually ` +
          'instead of re-running the agent (a rerun would bump the version again).'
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
 * Version held by the checkout: VERSION when present, otherwise the first valid
 * version among the detected plugin/theme files.
 * @param {string} repoRoot
 * @returns {string|null}
 */
function readRepoVersion(repoRoot) {
  const versionFile = path.join(repoRoot, 'VERSION');
  if (fs.existsSync(versionFile)) {
    return (versionManager.readVersionFile(versionFile) || '').trim() || null;
  }
  try {
    const repoConfig = repoDetector.detectRepoType(repoRoot);
    return versionManager.getCurrentVersion(versionManager.detectAllVersionFiles(repoConfig));
  } catch {
    return null;
  }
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
 * Group a statusCheckRollup into passing, pending and failing check names.
 * @param {Array} checks
 * @returns {{ pass: string[], pending: string[], fail: string[] }}
 */
function summariseChecks(checks = []) {
  const summary = { pass: [], pending: [], fail: [] };
  for (const check of checks) {
    const name = check.name || check.context || 'unnamed check';
    summary[classifyCheck(check)].push(name);
  }
  return summary;
}

/**
 * Decide whether Phase 2 may run. Pure: takes the PR details and versions.
 * @param {Object} input
 * @param {Object} input.pr - gh pr view JSON (state, mergedAt, number, statusCheckRollup)
 * @param {string} input.version - Version being released
 * @param {string|null} input.repoVersion - Version in the checkout
 * @returns {{ ready: boolean, errors: string[], checks: Object }}
 */
function decidePhase2Readiness({ pr, version, repoVersion } = {}) {
  const errors = [];
  const checks = summariseChecks((pr && pr.statusCheckRollup) || []);

  if (!pr) {
    errors.push('The Phase 1 release PR could not be read.');
  } else {
    const merged = String(pr.state || '').toUpperCase() === 'MERGED' || Boolean(pr.mergedAt);
    if (!merged) {
      errors.push(`The Phase 1 release PR #${pr.number} is not merged (state: ${pr.state}).`);
    }
    if (checks.fail.length) {
      errors.push(`CI is red on the release head: ${checks.fail.join(', ')}.`);
    }
    if (checks.pending.length) {
      errors.push(`CI is still running on the release head: ${checks.pending.join(', ')}.`);
    }
  }

  if (!repoVersion) {
    errors.push('VERSION could not be read from the checkout.');
  } else if (version && repoVersion !== version) {
    errors.push(`VERSION is ${repoVersion} but the version being released is ${version}.`);
  }

  return { ready: errors.length === 0, errors, checks };
}

/**
 * Decide what commits on production that integration lacks mean. Pure.
 * @param {Object} input - { productionAhead, commits, integrationBranch, productionBranch }
 * @returns {{ drifted: boolean, message: string, resolution: string }}
 */
function decideDrift({
  productionAhead = 0,
  commits = [],
  integrationBranch = 'develop',
  productionBranch = 'main',
} = {}) {
  if (!productionAhead) {
    return { drifted: false, message: '', resolution: '' };
  }
  const listed = commits.length ? `: ${commits.join('; ')}` : '';
  return {
    drifted: true,
    message: `${productionBranch} has ${productionAhead} commit(s) that ${integrationBranch} does not${listed}.`,
    resolution:
      `Merge ${productionBranch} into ${integrationBranch} (git checkout ${integrationBranch} && ` +
      `git merge origin/${productionBranch}), resolve any conflicts, push ${integrationBranch}, ` +
      'then run Phase 2 again. Do not tag or release until both branches agree.',
  };
}

/**
 * Decide what to do about a tag that may already exist. Never moves a tag.
 * @param {Object} input - { tag, targetCommit, existingCommit }
 * @returns {{ action: 'create'|'report'|'refuse', message: string }}
 */
function decideTagAction({ tag, targetCommit, existingCommit } = {}) {
  if (!existingCommit) {
    return { action: 'create', message: `Create annotated tag ${tag} at ${targetCommit}.` };
  }
  if (existingCommit === targetCommit) {
    return {
      action: 'report',
      message: `Tag ${tag} already exists at the production merge commit ${targetCommit}; not moving it.`,
    };
  }
  return {
    action: 'refuse',
    message:
      `Tag ${tag} already exists at ${existingCommit}, not at the production merge commit ` +
      `${targetCommit}; refusing to move it. Delete it deliberately if it is wrong.`,
  };
}

/**
 * Latest version-like tag reachable from a ref, newest first.
 * @param {Object} git - gitOps (or a stub)
 * @param {string} repoRoot
 * @param {string} ref
 * @param {string} excludeTag
 * @returns {string}
 */
function latestVersionTag(git, repoRoot, ref, excludeTag) {
  try {
    return (
      git
        .executeGit(['tag', '--merged', ref, '--sort=-v:refname'], repoRoot)
        .split('\n')
        .map((tag) => tag.trim())
        .find((tag) => tag && tag !== excludeTag && /^v?\d+\.\d+\.\d+/.test(tag)) || ''
    );
  } catch {
    return '';
  }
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
 * @param {Object} [options.deps] - Test injection: { githubOps, gitOps }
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
    if (!prNumber) {
      throw new Error('prNumber is required: pass the merged Phase 1 release PR number.');
    }

    // 1. Version
    step('Read and validate VERSION');
    const repoVersion = readRepoVersion(repoRoot);
    const version = releaseNotes.plainVersion(requestedVersion || repoVersion);
    if (!version) {
      throw new Error('No version to release: set VERSION or pass options.version.');
    }
    if (!versionManager.isValidSemVer(version)) {
      throw new Error(`Invalid release version '${version}': expected SemVer MAJOR.MINOR.PATCH.`);
    }
    result.version = version;
    result.tag = `v${version}`;
    completeLastStep(result.steps);

    // 2. Readiness: merged PR, green CI on the release head, matching VERSION
    step(`Verify release PR #${prNumber} is merged with green CI`);
    const pr = gh.getPullRequestState(prNumber, { cwd: repoRoot });
    const readiness = decidePhase2Readiness({ pr, version, repoVersion });
    if (!readiness.ready) {
      throw new Error(`Phase 2 refused: ${readiness.errors.join(' ')}`);
    }
    completeLastStep(result.steps);

    // 3. Drift: production must not hold commits integration lacks
    step(`Check ${productionBranch} for commits missing from ${integrationBranch}`);
    git.fetchBranch(integrationBranch, remote, repoRoot);
    git.fetchBranch(productionBranch, remote, repoRoot);
    const range = `${remote}/${integrationBranch}..${remote}/${productionBranch}`;
    const productionAhead = Number(
      git.executeGit(['rev-list', '--count', range], repoRoot).trim() || 0
    );
    const driftCommits =
      productionAhead > 0
        ? git
            .executeGit(['log', '--oneline', '--no-decorate', '-n', '5', range], repoRoot)
            .split('\n')
            .filter(Boolean)
        : [];
    result.drift = decideDrift({
      productionAhead,
      commits: driftCommits,
      integrationBranch,
      productionBranch,
    });
    if (result.drift.drifted) {
      throw new Error(`${result.drift.message} ${result.drift.resolution}`);
    }
    completeLastStep(result.steps);

    // 4. Merge integration into production: merge commit, keep the branch
    step(`Merge ${integrationBranch} into ${productionBranch} with a merge commit`);
    let productionPr = null;
    if (productionPrNumber) {
      productionPr = gh.getPullRequestState(productionPrNumber, { cwd: repoRoot });
    } else {
      productionPr =
        gh.findOpenPullRequest({
          base: productionBranch,
          head: integrationBranch,
          cwd: repoRoot,
        })[0] || null;
    }

    if (productionPr) {
      result.productionPr = {
        number: productionPr.number,
        url: productionPr.url,
        existing: true,
      };
    } else if (dryRun) {
      result.productionPr = { number: null, url: null, planned: true };
      step(`Would open a PR from ${integrationBranch} to ${productionBranch}`, 'pending');
    } else {
      productionPr = gh.createPullRequest(
        {
          title: `chore: Release ${result.tag}`,
          body: `Release ${result.tag} from ${integrationBranch} to ${productionBranch}.`,
          base: productionBranch,
          head: integrationBranch,
        },
        { cwd: repoRoot }
      );
      result.productionPr = { number: productionPr.number, url: productionPr.url };
    }

    const productionMerged =
      productionPr &&
      (String(productionPr.state || '').toUpperCase() === 'MERGED' ||
        Boolean(productionPr.mergedAt));
    if (productionPr && !productionMerged) {
      if (dryRun) {
        step(`Would merge PR #${productionPr.number} with --merge (no branch deletion)`, 'pending');
      } else {
        gh.mergePullRequest(productionPr.number, {
          method: 'merge',
          deleteAfter: false,
          cwd: repoRoot,
        });
        completeLastStep(result.steps);
      }
    } else if (productionMerged) {
      step(`Production PR #${productionPr.number} is already merged`, 'complete');
    } else {
      completeLastStep(result.steps);
    }

    git.fetchBranch(productionBranch, remote, repoRoot);
    const productionSha = git.revParse(`${remote}/${productionBranch}`, repoRoot);
    result.mergeCommit = productionSha;

    // 5. Annotated tag on the production merge commit; an existing tag is never moved
    step(`Create annotated tag ${result.tag}`);
    let existingTagCommit = null;
    if (git.tagExists(result.tag, repoRoot)) {
      existingTagCommit = git.revParse(`refs/tags/${result.tag}^{commit}`, repoRoot);
    } else if (git.remoteTagExists(result.tag, remote, repoRoot)) {
      git.executeGit(
        ['fetch', remote, `refs/tags/${result.tag}:refs/tags/${result.tag}`],
        repoRoot
      );
      existingTagCommit = git.revParse(`refs/tags/${result.tag}^{commit}`, repoRoot);
    }

    const tagDecision = decideTagAction({
      tag: result.tag,
      targetCommit: productionSha,
      existingCommit: existingTagCommit,
    });
    result.tag = {
      name: result.tag,
      commit: existingTagCommit || productionSha,
      created: false,
      existing: Boolean(existingTagCommit),
      message: tagDecision.message,
    };

    if (tagDecision.action === 'refuse') {
      throw new Error(tagDecision.message);
    }
    if (tagDecision.action === 'create') {
      if (dryRun) {
        step(`Would create and push annotated tag ${result.tag.name}`, 'pending');
      } else {
        git.createTag(result.tag.name, `Release ${result.tag.name}`, repoRoot, productionSha);
        git.pushTag(result.tag.name, remote, repoRoot);
        result.tag.created = true;
        completeLastStep(result.steps);
      }
    } else {
      step(tagDecision.message, 'complete');
    }

    // 6. Release notes from the version's changelog section plus a compare link
    step('Compile release notes');
    const changelogPath = path.join(repoRoot, 'CHANGELOG.md');
    const changelog = fs.existsSync(changelogPath) ? fs.readFileSync(changelogPath, 'utf8') : '';
    const repoSlug = repo || (gh.originRepo ? gh.originRepo(repoRoot) : '') || '';
    const previousTag =
      requestedPreviousTag ||
      latestVersionTag(git, repoRoot, `${remote}/${productionBranch}`, result.tag.name);
    const notes = releaseNotes.compileReleaseNotes({
      changelog,
      version,
      tag: result.tag.name,
      repo: repoSlug,
      previousTag,
    });
    result.releaseNotes = {
      condensed: notes.condensed,
      originalLength: notes.originalLength,
      length: notes.length,
      compareLink: notes.compareLink,
      body: notes.body,
    };
    completeLastStep(result.steps);

    // 7. GitHub release; an existing release is reported, not duplicated
    step(`Publish GitHub release ${result.tag.name}`);
    const existingRelease = gh.getRelease(result.tag.name, { cwd: repoRoot });
    if (existingRelease) {
      result.release = {
        id: existingRelease.tagName,
        url: existingRelease.url,
        existing: true,
      };
      step(`Release ${result.tag.name} already exists; leaving it unchanged`, 'complete');
    } else if (dryRun) {
      step(
        `Would publish release ${result.tag.name} with ${result.releaseNotes.length}-character notes`,
        'pending'
      );
    } else {
      result.release = gh.createGitHubRelease(
        {
          tag: result.tag.name,
          title: `Release ${result.tag.name}`,
          body: result.releaseNotes.body,
        },
        { cwd: repoRoot }
      );
      completeLastStep(result.steps);
    }

    const summary = [];
    summary.push(
      dryRun ? 'Dry run: nothing was merged, tagged or released.' : `Released ${result.tag.name}.`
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
    if (result.release && result.release.existing) {
      summary.push(`Release ${result.tag.name} already existed and was left unchanged.`);
    }
    result.status = 'success';
    result.message = summary.join(' ');
    return result;
  } catch (error) {
    result.status = 'failed';
    result.message = error.message;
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
};
