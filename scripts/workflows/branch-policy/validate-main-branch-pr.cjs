#!/usr/bin/env node
/**
 * Validate that pull requests targeting main originate from release or hotfix
 * branches.
 */

const fs = require('fs');

const allowedPrefixes = ['release/', 'hotfix/'];

/**
 * The pull request head repository from the GitHub event payload, used when the
 * invoking workflow does not pass HEAD_REPO (Actions writes the event to
 * GITHUB_EVENT_PATH).
 * @returns {string}
 */
function headRepoFromEvent() {
  const eventPath = process.env.GITHUB_EVENT_PATH || '';
  if (!eventPath) return '';
  try {
    const event = JSON.parse(fs.readFileSync(eventPath, 'utf8'));
    const repo =
      event && event.pull_request && event.pull_request.head && event.pull_request.head.repo;
    return String((repo && repo.full_name) || '').trim();
  } catch {
    return '';
  }
}

function normaliseBranchName(value) {
  return String(value || '')
    .trim()
    .replace(/^refs\/heads\//, '');
}

function isAllowedBranch(branchName, baseBranch = '', headRepo = '', currentRepo = '') {
  const normalised = normaliseBranchName(branchName);
  // A fork can carry the same branch names, so every accepted head branch is
  // allowed only when the pull request comes from this repository. An unknown
  // identity cannot be proven same-repository: fail closed.
  const head = String(headRepo || '')
    .trim()
    .toLowerCase();
  const current = String(currentRepo || '')
    .trim()
    .toLowerCase();
  if (!head || !current || head !== current) {
    return false;
  }
  // The Phase 2 promotion is the one develop-headed route: releasePhase2()
  // opens develop -> main. Requiring the main base keeps every other
  // develop-headed pull request blocked.
  if (normalised === 'develop' && normaliseBranchName(baseBranch) === 'main') {
    return true;
  }
  return allowedPrefixes.some((prefix) => normalised.startsWith(prefix));
}

function extractReleaseVersion(branchName) {
  const normalised = normaliseBranchName(branchName);
  const match = normalised.match(/^release\/v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/);
  return match ? match[1] : null;
}

function isReleaseBranch(branchName) {
  return extractReleaseVersion(branchName) !== null;
}

function isHotfixBranch(branchName) {
  const normalised = normaliseBranchName(branchName);
  return /^hotfix\/.+/.test(normalised);
}

function validatePullRequestMetadata(pullRequest, branchName) {
  const findings = [];
  if (!pullRequest || typeof pullRequest !== 'object') {
    return ['Missing pull request payload.'];
  }

  const normalised = normaliseBranchName(branchName);
  const release = normalised.startsWith('release/');
  const hotfix = normalised.startsWith('hotfix/');
  const { draft = false, title = '', body = '' } = pullRequest;

  if (release && !isReleaseBranch(normalised)) {
    findings.push(`Release branch must match release/vX.Y.Z format. Received '${normalised}'.`);
  }

  // The title must name the exact version from the branch: a prefix-only
  // check would accept extra text or a mismatched version.
  const branchVersion = release ? extractReleaseVersion(normalised) : null;
  if (release && title !== `chore(release): v${branchVersion}`) {
    findings.push(
      `PR title must exactly match "chore(release): v${branchVersion}" for branch '${normalised}'. Received '${title}'.`
    );
  }

  if (hotfix && !/^hotfix:/i.test(title)) {
    findings.push(`PR title must start with "hotfix:" for hotfix branches. Received '${title}'.`);
  }

  if (draft) {
    findings.push('Pull request must be ready for review (not a draft).');
  }

  const requiredSections =
    release || !hotfix
      ? ['Linked issues', 'Changelog', 'Checklist']
      : ['Linked issues', 'Incident / Root Cause', 'Changelog', 'Checklist'];
  // Match standalone Markdown headings (allowing suffixes such as
  // "### Checklist (Global DoD / PR)"), not passing mentions in prose:
  // only lines that actually carry heading markers count.
  const headings = body.split('\n').flatMap((line) => {
    const match = line.trim().match(/^#+\s+(.*)$/);
    return match ? [match[1]] : [];
  });
  for (const section of requiredSections) {
    if (!headings.some((heading) => heading.startsWith(section))) {
      findings.push(`Missing "${section}" section in PR body.`);
    }
  }

  return findings;
}

function main() {
  const headRef = process.env.GITHUB_HEAD_REF || process.env.HEAD_REF || '';
  const baseRef = process.env.GITHUB_BASE_REF || process.env.BASE_REF || '';
  const eventName = process.env.GITHUB_EVENT_NAME || '';

  if (eventName !== 'pull_request') {
    console.error('This guard only runs on pull_request events.');
    process.exit(1);
  }

  if (baseRef && baseRef !== 'main') {
    console.error(`This guard only protects PRs targeting main, not '${baseRef}'.`);
    process.exit(1);
  }

  const branchName = normaliseBranchName(headRef);
  if (!branchName) {
    console.error('Missing pull request head branch name.');
    process.exit(1);
  }

  // The invoking workflow may pass the PR head repository; otherwise it is read
  // from the event payload. GITHUB_REPOSITORY is the repository the guard runs
  // in. Without both, forks could not be told apart, so the guard refuses.
  const headRepo = (
    process.env.HEAD_REPO ||
    process.env.PR_HEAD_REPO ||
    headRepoFromEvent()
  ).trim();
  const currentRepo = (process.env.GITHUB_REPOSITORY || '').trim();
  if (!headRepo || !currentRepo) {
    console.error(
      'Missing pull request head repository or current repository identity; cannot reject fork pull requests.'
    );
    process.exit(1);
  }

  if (!isAllowedBranch(branchName, baseRef, headRepo, currentRepo)) {
    console.error(
      headRepo.toLowerCase() !== currentRepo.toLowerCase()
        ? `Pull request head repository '${headRepo}' is not '${currentRepo}': forks cannot merge into main.`
        : `Only release/* or hotfix/* branches (or the develop -> main promotion) may merge into main. Received '${branchName}'.`
    );
    process.exit(1);
  }

  console.log(`Branch guard passed for '${branchName}'.`);
}

if (require.main === module) {
  main();
}

module.exports = {
  main,
  extractReleaseVersion,
  isAllowedBranch,
  isHotfixBranch,
  isReleaseBranch,
  normaliseBranchName,
  validatePullRequestMetadata,
};
