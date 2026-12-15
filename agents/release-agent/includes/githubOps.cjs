/**
 * GitHub Operations
 * Handles GitHub API interactions: PRs, releases, etc.
 */

const { execFileSync } = require('child_process');

/**
 * Environment for git lookups: as gitOps.gitEnv(), so the preflight inspects
 * the checkout the write commands use, not one an inherited GIT_DIR names.
 * @returns {Object}
 */
function gitEnv() {
  const env = { ...process.env };
  for (const key of [
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_COMMON_DIR',
    'GIT_INDEX_FILE',
    'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES',
    'GIT_NAMESPACE',
    // A shallow boundary from the caller would override the selected checkout's own.
    'GIT_SHALLOW_FILE',
  ]) {
    delete env[key];
  }
  return env;
}
const fs = require('fs');
const os = require('os');
const path = require('path');

/**
 * Execute gh (GitHub CLI) command with arguments array
 * Prevents command injection by using execFileSync with array args
 * @param {string[]} args - Array of arguments to pass to gh
 * @param {Object} options - Optional { cwd }
 * @returns {string} Command output
 * @throws {Error} If command fails
 */
function executeGhSafe(args, options = {}) {
  try {
    // Machine-readable reads: no terminal colours or forced TTY formatting.
    // gh runs git itself: an inherited GIT_DIR would point it at another
    // checkout, as it would the lookups below.
    const env = { ...gitEnv(), NO_COLOR: '1', FORCE_COLOR: '0', CLICOLOR: '0' };
    delete env.GH_FORCE_TTY;
    const execOpts = { encoding: 'utf8', env };
    if (options.cwd) execOpts.cwd = options.cwd;
    if (options.maxBuffer) execOpts.maxBuffer = options.maxBuffer;
    return execFileSync('gh', args, execOpts).trim();
  } catch (error) {
    // A release-notes body can be 100k+ characters: keep the failing
    // subcommand readable instead of echoing the whole payload into logs.
    const shown = args
      .map((arg) => (String(arg).length > 200 ? `${String(arg).slice(0, 200)}…` : arg))
      .join(' ');
    // execFileSync's own message repeats the full command line (and any
    // payload in it): keep the exit status and GitHub's diagnostic instead.
    // A spawn error has status null (not a number): it never started.
    const status = Number.isInteger(error.status) ? ` (exit ${error.status})` : '';
    // A spawn error has no stderr or status, only a code (ENOENT, EACCES): keep
    // it, or the operator is not told that gh could not start at all.
    const reason = String(error.stderr || '').trim() || (status ? '' : String(error.code || ''));
    throw new Error(`GitHub CLI command failed${status}: ${shown}${reason ? `\n${reason}` : ''}`, {
      cause: error,
    });
  }
}

/**
 * One-line reason from an error, keeping the text after the first newline.
 * @param {Error} error
 * @returns {string}
 */
function errorReason(error) {
  return String(error && error.message ? error.message : error)
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * True when a gh error is the API's "not found" answer (HTTP 404), such as a
 * branch without protection. The status comes from the response, never from
 * text that a branch name (maintenance/404) could fake.
 * @param {Error} error
 * @returns {boolean}
 */
function isNotFoundError(error) {
  const message = String(error && error.message ? error.message : error);
  const status = message.match(/HTTP (\d{3})/);
  if (status) return status[1] === '404';
  // Older gh output may lack the status: keep the textual forms.
  return /not protected|not found/i.test(message);
}

/**
 * True when GitHub says a feature is not available for the repository (HTTP
 * 403 "Upgrade to GitHub Pro or make this repository public"), such as rulesets
 * or branch protection on a private repository on a plan without them. No rule
 * of that kind can exist there, so it reads as absent, like a 404.
 * @param {Error} error
 * @returns {boolean}
 */
function isFeatureUnavailableError(error) {
  const message = String(error && error.message ? error.message : error);
  return (
    /HTTP 403/.test(message) &&
    /Upgrade to GitHub Pro or make this repository public/i.test(message)
  );
}

/** A 404 or an unavailable feature: the setting is absent, not unreadable. */
function isAbsentSettingError(error) {
  return isNotFoundError(error) || isFeatureUnavailableError(error);
}

/**
 * Real host behind an SSH alias such as `github-work` (HostName in ~/.ssh/config).
 * @param {string} host
 * @returns {string}
 */
function resolveApiHost(host) {
  // A host parsed from a remote URL or GH_REPO could look like an ssh option:
  // never pass anything but a plain host name to ssh. The first character must
  // not be a hyphen, so it can never be read as an option.
  if (!/^[A-Za-z0-9._][A-Za-z0-9._-]*$/.test(host)) return host;
  try {
    const out = execFileSync('ssh', ['-G', host], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const match = out.match(/^hostname[ \t]+(\S+)/im);
    return match ? match[1] : host;
  } catch {
    return host;
  }
}

/**
 * GitHub host for a checkout: GH_REPO's host, else the selected remote's.
 * SSH aliases are resolved only for SSH remotes; ssh.github.com maps to github.com.
 * @param {string} [cwd]
 * @param {string} [remote='origin']
 * @returns {string|null}
 */
function githubHost(cwd, remote = 'origin') {
  let host = '';
  let ssh = false;
  // GH_REPO may select a repository on another host: [HOST/]OWNER/REPO.
  const envRepo = process.env.GH_REPO;
  if (envRepo) {
    const parts = envRepo.split('/');
    if (parts.length === 3) host = parts[0];
    // A two-part GH_REPO carries no host: the CLI resolves it on GH_HOST,
    // else its configured default host, else github.com - never on the git
    // remote's host. Ask the CLI for that host so both agree.
    else host = process.env.GH_HOST || ghDefaultHost(cwd) || 'github.com';
  }
  if (!host) {
    const parts = remoteParts(remote, cwd);
    if (parts) {
      host = parts.host;
      ssh = parts.ssh;
    }
  }
  if (!host) return null;
  // An HTTPS host is already real; only an SSH alias needs resolving.
  const resolved = ssh ? resolveApiHost(host) : host;
  return resolved.toLowerCase() === 'ssh.github.com' ? 'github.com' : resolved;
}

/**
 * API host for the checkout, following {@link githubHost}.
 * @param {string} [cwd]
 * @returns {string|null}
 */
function apiHostname(cwd) {
  // With no host on the git remote the CLI still resolves a repository (its
  // default, e.g. via `gh repo set-default`): follow the host it would use so
  // REST calls, {owner}/{repo} placeholders and release links agree.
  return githubHost(cwd) || ghDefaultHost(cwd);
}

/**
 * Append --hostname when the checkout resolves to a GitHub host.
 * @param {string[]} args
 * @param {string} [cwd]
 * @returns {string[]}
 */
function withHost(args, cwd) {
  const host = apiHostname(cwd);
  // ssh.github.com is the SSH transport endpoint for github.com, not a host.
  const apiHost = host && host.toLowerCase() === 'ssh.github.com' ? 'github.com' : host;
  return apiHost ? [...args, '--hostname', apiHost] : args;
}

/**
 * Verify a branch exists on origin, or on the repository gh targets for the PR.
 * @param {string} base
 * @param {string} [cwd]
 * @throws {Error} If the ref is absent or git cannot be queried
 */
function verifyBaseBranch(base, cwd) {
  const opts = cwd ? { cwd } : {};
  let repo;
  try {
    repo = executeGhSafe(['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'], opts);
  } catch (error) {
    throw new Error(
      `Could not determine the PR target repository to verify base branch '${base}' (${errorReason(error)}).`,
      { cause: error }
    );
  }
  try {
    const host = apiHostname(cwd);
    const apiArgs = ['api', `repos/${repo}/branches/${encodeURIComponent(base)}`, '-q', '.name'];
    if (host) apiArgs.push('--hostname', host);
    const actual = executeGhSafe(apiArgs, opts).trim();
    if (actual !== base) {
      throw new Error(
        `Base branch '${base}' resolved to '${actual}' on ${repo}: it may have been renamed. ` +
          'Pass the current name.'
      );
    }
  } catch (error) {
    if (error.message.startsWith(`Base branch '${base}' resolved`)) throw error;
    throw new Error(
      `Base branch '${base}' was not found on ${repo} (${errorReason(error)}). ` +
        'Pass `baseBranch` explicitly or run `gh repo set-default`.',
      { cause: error }
    );
  }
}

/**
 * Resolve the branch a release PR should target.
 *
 * Order: explicit `base` option → the repository's default branch from GitHub.
 * There is deliberately no silent fallback to a hard-coded branch name: a repo
 * with only `master` or `main` must not be sent to a non-existent `develop`.
 * @param {Object} options - { base, cwd }
 * @returns {string} Base branch name
 * @throws {Error} If no base can be determined
 */
function resolveBaseBranch(options = {}) {
  if (options.base && String(options.base).trim()) {
    const base = String(options.base).trim();
    verifyBaseBranch(base, options.cwd);
    return base;
  }
  let name;
  try {
    name = executeGhSafe(
      ['repo', 'view', '--json', 'defaultBranchRef', '-q', '.defaultBranchRef.name'],
      options.cwd ? { cwd: options.cwd } : {}
    ).trim();
  } catch (error) {
    throw new Error(
      `Could not determine the PR base branch (${errorReason(error)}). ` +
        'Pass `baseBranch` explicitly or run `gh auth login`.',
      { cause: error }
    );
  }
  if (!name) {
    throw new Error(
      'Could not determine the PR base branch: GitHub returned no default branch. Pass `baseBranch` explicitly.'
    );
  }
  // In a fork clone gh can report the upstream default, so check the branch on origin too.
  verifyBaseBranch(name, options.cwd);
  return name;
}

/**
 * GitHub repository that origin points at, as owner/name.
 * @param {string} [cwd]
 * @returns {string|null}
 */
function originParts(cwd) {
  return remoteParts('origin', cwd);
}

/**
 * Canonical GitHub host: ssh.github.com is the SSH endpoint for github.com,
 * and a port never changes the repository identity.
 * @param {string} host
 * @returns {string}
 */
function canonicalHost(host) {
  const lower = String(host || '')
    .toLowerCase()
    .replace(/:\d+$/, '');
  return lower === 'ssh.github.com' ? 'github.com' : lower;
}

/**
 * Parse a git remote URL into host, owner, repo and whether it is SSH.
 * One parser serves the remote identity, the PR head filter and the web host.
 * @param {string} url
 * @returns {{host: string, owner: string, repo: string, ssh: boolean}|null}
 */
function parseRemoteUrl(url) {
  // A pasted web URL may keep its trailing slash: it names the same repository.
  const value = String(url || '')
    .trim()
    .replace(/\/+$/, '');
  // A remote is a URL (a scheme) or scp-style (host:path). A bare relative path
  // such as mirrors/team/project.git is a local directory to git, however many
  // segments it has, so it is never given a made-up host.
  const scheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value);
  // A file:// URL is a local path to git, never a hosted repository.
  if (/^file:\/\//i.test(value)) return null;
  // scp-style needs no user name (host:path); a URL scheme is not scp-style.
  // git+ssh and ssh+git are the same SSH transport as ssh://.
  const ssh = /^(ssh:\/\/|git\+ssh:\/\/|ssh\+git:\/\/|(?:[^@/]+@)?[^:/]+:(?!\/\/))/i.test(value);
  if (!value || (!scheme && !ssh)) return null;
  // Covers https, git@host:owner/repo, ssh://host:port/owner/repo and GHES hosts.
  const match = value.match(
    /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^@/]+@)?([^:/]+)(?::\d+)?[:/]([^/]+)\/([^/]+?)(?:\.git)?$/i
  );
  return match ? { host: match[1], owner: match[2], repo: match[3], ssh } : null;
}

/**
 * Parse a remote URL into host, owner, repo and whether it is SSH.
 * @param {string} remote
 * @param {string} [cwd]
 * @returns {{host: string, owner: string, repo: string, ssh: boolean}|null}
 */
function remoteParts(remote, cwd) {
  try {
    const url = execFileSync('git', ['remote', 'get-url', '--push', remote], {
      env: gitEnv(),
      cwd,
      encoding: 'utf8',
    }).trim();
    return parseRemoteUrl(url);
  } catch {
    return null;
  }
}

/**
 * GitHub repository that origin points at, as owner/name.
 * @param {string} [cwd]
 * @returns {string|null}
 */
function originRepo(cwd) {
  const parts = originParts(cwd);
  return parts ? `${parts.owner}/${parts.repo}` : null;
}

/**
 * owner/name of the repository the GitHub CLI targets by default here.
 * `gh repo set-default` can point elsewhere than origin, and gh commands follow it.
 * @param {string} [cwd]
 * @returns {string|null}
 */
function ghDefaultRepo(cwd) {
  const opts = cwd ? { cwd } : {};
  try {
    const name = executeGhSafe(
      ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'],
      opts
    );
    return name || null;
  } catch {
    return null;
  }
}

/**
 * Host of the repository the GitHub CLI targets by default here.
 * `gh repo set-default` can point at another host than origin, and gh commands follow it.
 * @param {string} [cwd]
 * @returns {string|null}
 */
function ghDefaultHost(cwd) {
  const opts = cwd ? { cwd } : {};
  try {
    const url = executeGhSafe(['repo', 'view', '--json', 'url', '-q', '.url'], opts);
    return url ? new URL(url).hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * Create a pull request
 * @param {Object} options - { title, body, base, head, draft, headRepository }
 * @param {Object} execOptions - Optional { cwd }
 * @returns {Object} { number, url, id }
 * @throws {Error} With the underlying reason if the base cannot be resolved or `gh pr create` fails
 */
function createPullRequest(options = {}, execOptions = {}) {
  const base = resolveBaseBranch({ base: options.base, cwd: execOptions.cwd });
  const { title = '', body = '', head = '', draft = false } = options;
  const opts = execOptions.cwd ? { cwd: execOptions.cwd } : {};

  // In a fork, gh resolves the head in the PR target (upstream), but the push went to
  // origin. The CLI rejects `--head` for organisation-owned forks, so a fork PR is
  // created through the REST API, which takes `owner:branch` for any owner.
  // The caller can name the head repository (Phase 2 releases from a selected
  // remote, not necessarily origin); Phase 1 keeps the origin default.
  const headRepo = options.headRepository || originRepo(execOptions.cwd);
  if (headRepo && !head.includes(':')) {
    let target = null;
    try {
      target = executeGhSafe(
        ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'],
        opts
      );
    } catch {
      // Keep the CLI path when the target cannot be named - unless the caller
      // named the head repository: the CLI would resolve the head itself.
      if (options.headRepository) {
        throw new Error(
          `Cannot resolve the target repository for the pull request; the head repository ` +
            `(${headRepo}) was specified, so it must not be resolved by the CLI.`
        );
      }
    }
    if (target && target.toLowerCase() !== headRepo.toLowerCase()) {
      const params = [
        `repos/${target}/pulls`,
        '-f',
        `head=${headRepo.split('/')[0]}:${head}`,
        '-f',
        `base=${base}`,
        '-f',
        `title=${title}`,
        '-f',
        `body=${body}`,
        // Required for cross-repository PRs when both repositories share an owner.
        '-f',
        `head_repo=${headRepo.split('/')[1]}`,
      ];
      if (draft) params.push('-F', 'draft=true');
      const host = apiHostname(execOptions.cwd);
      const apiArgs = ['api', ...params];
      if (host) apiArgs.push('--hostname', host);
      const output = executeGhSafe(apiArgs, execOptions);
      let json = {};
      try {
        json = JSON.parse(output);
      } catch {
        // Rejected below: a PR was created, so its number must be read.
      }
      const created = json.number ?? null;
      if (created === null) {
        throw new Error(
          `Could not read the pull request number from gh output: ${output}\n` +
            'The pull request may already exist: check the branch on GitHub before retrying ' +
            '(a re-run bumps the version again).'
        );
      }
      return { number: created, url: json.html_url ?? output, id: created };
    }
  }

  const args = ['pr', 'create', '--title', title, '--base', base, '--head', head];
  if (body) args.push('--body', body);
  if (draft) args.push('--draft');

  const output = executeGhSafe(args, execOptions);
  // Any host: GitHub.com or GitHub Enterprise Server.
  const urlMatch = output.match(/https?:\/\/[^/\s]+\/[^/\s]+\/[^/\s]+\/pull\/(\d+)/);
  const number = urlMatch ? parseInt(urlMatch[1], 10) : null;
  if (number === null) {
    // No lifecycle-specific advice: Phase 1 and Phase 2 react differently to
    // an already-open PR, and each caller adds its own.
    throw new Error(
      `Could not read the pull request number from gh output: ${output}\n` +
        'The pull request may already exist: check the branch on GitHub before retrying.'
    );
  }
  return { number, url: output, id: number };
}

/**
 * Merge a pull request.
 * Defaults to a merge commit and keeps the source branch: a squash of a
 * develop -> main release would delete the integration branch's history.
 * @param {number|string} prNumber
 * @param {Object} options - { method, deleteAfter, cwd }
 * @returns {boolean}
 * @throws {Error} If the method is invalid, the branch is protected, or gh fails
 */
function mergePullRequest(prNumber, options = {}) {
  const { method = 'merge', deleteAfter = false, matchHeadCommit, cwd } = options;
  const execOptions = cwd ? { cwd } : {};
  if (!['merge', 'squash', 'rebase'].includes(method)) {
    throw new Error(`Invalid merge method '${method}': use merge, squash or rebase`);
  }
  const args = ['pr', 'merge', String(prNumber), `--${method}`];
  if (matchHeadCommit) {
    // Server-side precondition: GitHub rejects the merge if the head moved.
    args.push('--match-head-commit', String(matchHeadCommit));
  }
  if (deleteAfter) {
    const head = executeGhSafe(
      ['pr', 'view', String(prNumber), '--json', 'headRefName', '-q', '.headRefName'],
      execOptions
    );
    if (['develop', 'main', 'master'].includes(head)) {
      throw new Error(
        `Refusing to delete protected branch '${head}' after merging PR #${prNumber}`
      );
    }
    args.push('--delete-branch');
  }
  executeGhSafe(args, execOptions);
  return true;
}

/**
 * Get a pull request's state, merged commit, head and CI rollup.
 * Unlike getPullRequest(), a gh failure is thrown instead of hidden.
 * @param {number|string} prNumber
 * @param {Object} options - Optional { cwd }
 * @returns {Object} gh JSON: number, title, state, mergedAt, mergeCommit,
 *   headRefOid, headRefName, headRepository, headRepositoryOwner, baseRefName,
 *   isDraft, draft, url, statusCheckRollup
 * @throws {Error} With the gh error
 */
function getPullRequestState(prNumber, options = {}) {
  const fields =
    'number,title,state,mergedAt,mergeCommit,headRefOid,headRefName,headRepository,headRepositoryOwner,baseRefName,isDraft,url,statusCheckRollup';
  const output = executeGhSafe(['pr', 'view', String(prNumber), '--json', fields], {
    ...(options.cwd ? { cwd: options.cwd } : {}),
    // A large statusCheckRollup exceeds execFileSync's 1 MiB default.
    maxBuffer: 64 * 1024 * 1024,
  });
  const state = JSON.parse(output);
  // `draft` is the field the release flow reads; isDraft is gh's own name.
  return { ...state, draft: Boolean(state.isDraft) };
}

/**
 * List pull requests, optionally filtered by base, head and state.
 * The REST list filters by head repository server-side, before any page limit,
 * so a fork PR cannot crowd out the matching same-repository PR.
 * @param {Object} options - { base, head, headRepository, state, cwd }
 * @returns {Array} Array of { number, url, title, state, draft, mergeCommit, mergedAt,
 *   baseRefName, headRefName, headRepository, headRepositoryOwner }
 * @throws {Error} With the gh error
 */
function findPullRequest(options = {}) {
  const { base, head, cwd, state = 'open', headRepository = '' } = options;
  const params = new URLSearchParams({ per_page: '100' });
  params.set('state', state === 'merged' ? 'closed' : state);
  // The REST head filter is owner:branch; without a known owner a bare branch
  // is not that documented form, so no head filter is sent and the exact
  // branch is matched locally below.
  const owner = head && headRepository ? String(headRepository).split('/')[0] : '';
  if (owner) params.set('head', `${owner}:${head}`);
  if (base) params.set('base', base);
  const select = [
    '[.[]',
    state === 'merged' ? '| select(.merged_at != null)' : '',
    '| {number, url: .html_url, title, state, mergedAt: .merged_at, draft,',
    'mergeCommit: (if .merge_commit_sha then {oid: .merge_commit_sha} else null end),',
    'baseRefName: .base.ref, headRefName: .head.ref,',
    'headRepository: (if .head.repo then {nameWithOwner: .head.repo.full_name} else null end),',
    'headRepositoryOwner: (if .head.repo then {login: .head.repo.owner.login} else null end)}]',
  ]
    .filter(Boolean)
    .join(' ');
  const output = executeGhSafe(
    withHost(
      ['api', `repos/{owner}/{repo}/pulls?${params.toString()}`, '--paginate', '--jq', select],
      cwd
    ),
    cwd ? { cwd } : {}
  );
  // One JSON array per page: parse concatenated pages, never line-oriented text.
  const list = parseJsonPages(output).flat();
  // The server-side owner filter stays; the branch and the full head
  // repository are matched exactly here (two forks can share an owner).
  const byBranch = head ? list.filter((pull) => pull.headRefName === head) : list;
  // The repository filter is independent: a fork's PR must not be returned
  // just because no head branch narrowed the list.
  return headRepository
    ? byBranch.filter(
        (pull) =>
          pull.headRepository &&
          String(pull.headRepository.nameWithOwner).toLowerCase() ===
            String(headRepository).toLowerCase()
      )
    : byBranch;
}

/**
 * Find open pull requests, optionally filtered by base and head branch.
 * @param {Object} options - { base, head, cwd }
 * @returns {Array} Array of { number, url, title }
 * @throws {Error} With the gh error
 */
function findOpenPullRequest(options = {}) {
  return findPullRequest({ ...options, state: 'open' });
}

/**
 * owner/name of the repository a git remote points at.
 * @param {string} remote - Default: 'origin'
 * @param {string} [cwd]
 * @returns {string|null}
 * @throws {Error} When the remote has more than one distinct push destination,
 *   or fetches from a different repository than it pushes to
 */
function remoteRepo(remote = 'origin', cwd) {
  // A mirror remote rejects explicit refspecs, so the release tag could never
  // be pushed to it: refuse before production changes rather than after.
  let mirror = '';
  try {
    // Git's boolean type: `yes`, `1` and `on` mean the same as `true`.
    // GIT_CONFIG redirects `git config` to one file, but git push ignores it:
    // without this removal a mirror setting could be missed.
    const env = gitEnv();
    delete env.GIT_CONFIG;
    mirror = execFileSync('git', ['config', '--type=bool', '--get', `remote.${remote}.mirror`], {
      env,
      cwd,
      encoding: 'utf8',
    }).trim();
  } catch {
    // Not configured: an ordinary remote.
  }
  if (mirror === 'true') {
    throw new Error(
      `The '${remote}' remote is a mirror (remote.${remote}.mirror=true): ` +
        'git refuses explicit refspecs on a mirror, so the release tag cannot be pushed; ' +
        'use a non-mirror remote.'
    );
  }
  let urls;
  try {
    urls = execFileSync('git', ['remote', 'get-url', '--push', '--all', remote], {
      env: gitEnv(),
      cwd,
      encoding: 'utf8',
    })
      .split('\n')
      // Only the line separator is stripped: a quoted URL keeps leading or
      // trailing spaces, and a trimmed path could match a different mirror.
      .map((url) => url.replace(/\r$/, ''))
      .filter(Boolean);
  } catch {
    return null;
  }
  // One canonical identity for fetch and push URLs: an SSH alias is the same
  // host under another name, so it is resolved before the hosts are compared.
  const identity = (parts) => {
    const host = parts.ssh ? resolveApiHost(parts.host) : parts.host;
    return `${canonicalHost(host)}/${parts.owner}/${parts.repo}`.toLowerCase();
  };
  const repos = urls
    .map((url) => {
      const parts = parseRemoteUrl(url);
      // The host is kept for the duplicate check: two hosts can serve the same
      // owner/repository, and a push would go to both.
      return parts ? { name: `${parts.owner}/${parts.repo}`, identity: identity(parts) } : null;
    })
    .filter(Boolean);
  // An unidentifiable destination would be silently dropped, yet git pushes to
  // it: refuse a mix instead of validating only the destinations we can name.
  if (repos.length !== urls.length && repos.length > 0) {
    // Never echo the raw URL: it can embed credentials and ends up in logs.
    const unidentified = urls.length - repos.length;
    throw new Error(
      `The '${remote}' remote has ${unidentified} push destination` +
        `${unidentified === 1 ? '' : 's'} that cannot be identified; ` +
        'configure exactly one GitHub repository so the release tag cannot go to an unvalidated destination.'
    );
  }
  // Branches, tags and the PR head are read through the fetch URL while the
  // merge, tag push and gh calls write through the push URL: when both are
  // GitHub, one repository must serve both, or the release validates one and
  // changes another. A local fetch mirror beside a GitHub push is refused:
  // the mirror cannot be validated against the repository it would publish to.
  let fetchUrl = '';
  try {
    fetchUrl = execFileSync('git', ['remote', 'get-url', remote], {
      env: gitEnv(),
      cwd,
      encoding: 'utf8',
      // The command ends its output with a newline; the URL itself is kept
      // exactly as configured (a quoted URL may end in a space).
    }).replace(/\r?\n$/, '');
  } catch {
    // No fetch URL: keep the push-only behaviour.
  }
  const fetch = parseRemoteUrl(fetchUrl);
  // A GitHub fetch with no identifiable push destination would validate one
  // repository and push the tag to another: refuse the mix. Both sides on the
  // same local mirror (no fetch identity either) stay supported.
  if (fetch && urls.length && !repos.length) {
    throw new Error(
      `The '${remote}' remote fetches from GitHub but has no identifiable push destination; ` +
        'configure exactly one GitHub repository so the release tag cannot go to an unvalidated destination.'
    );
  }
  if (fetch && repos.length && !repos.every((parts) => parts.identity === identity(fetch))) {
    throw new Error(
      `The '${remote}' remote fetches from ${fetch.host}/${fetch.owner}/${fetch.repo} ` +
        `but pushes to ${repos.map((parts) => parts.identity).join(', ')}; ` +
        'use one repository for both so the release is validated where it is published.'
    );
  }
  // The host is part of the identity: same owner/name on two hosts is two repos.
  const distinct = [...new Set(repos.map((r) => r.identity.toLowerCase()))];
  if (distinct.length > 1) {
    // git push may use any configured destination: refuse before production changes.
    throw new Error(
      `The '${remote}' remote has multiple push destinations (${distinct.join(', ')}); ` +
        'configure exactly one so the release tag cannot go to an unvalidated repository.'
    );
  }
  // An unidentifiable fetch URL is skipped by the comparison above, yet git
  // reads every ref from it: refuse the mix instead of validating only the
  // push side (the same rule as an unidentifiable push destination).
  if (fetchUrl && !fetch && repos.length) {
    throw new Error(
      `The '${remote}' remote fetches from a URL that cannot be identified; ` +
        'configure exactly one GitHub repository so the release is validated where it is published.'
    );
  }
  // A local fetch and push destination must be the same mirror: git reads refs
  // from one URL while the tag is pushed to the other, so a release could be
  // validated in one mirror and published to another.
  const localDestination = (url) => {
    if (!url) return null;
    let text = url;
    if (url.startsWith('file://')) {
      // Git discards the authority on POSIX: file://host/path, file://localhost/path
      // and file:///path all name the local path /path.
      const afterScheme = url.slice('file://'.length);
      const slash = afterScheme.indexOf('/');
      text = slash === -1 ? '' : afterScheme.slice(slash);
    }
    // A file URL may be percent-encoded: the same mirror can be spelled both
    // ways. A plain path is taken as written.
    if (url.startsWith('file://')) {
      try {
        text = decodeURIComponent(text);
      } catch {
        // Malformed escapes: keep the path as written.
      }
    }
    // Another scheme, or an scp-like remote (with or without a user), is not
    // a local path: the parser's own transport classification decides.
    if (text.includes('://') || parseRemoteUrl(text)) return null;
    // Resolve through the filesystem before any `..` is collapsed: git follows
    // a symlink first, so `link/../x` is not the lexical `x` when link points
    // elsewhere. A destination that cannot be resolved is no evidence that the
    // fetch and push mirrors are the same: refuse rather than compare lexically.
    const absolute = path.isAbsolute(text) ? text : `${cwd || process.cwd()}${path.sep}${text}`;
    try {
      // native: the OS call, which visits each component (a symlink before ..);
      // the JS fallback normalises first.
      return fs.realpathSync.native(absolute);
    } catch {
      throw new Error(
        `The '${remote}' remote has a local destination that cannot be resolved: ${text}`
      );
    }
  };
  const fetchLocal = localDestination(fetchUrl);
  const pushLocal = urls.map(localDestination);
  // No destination is a GitHub repository and none is a verified local mirror:
  // git still pushes to them, so the release would be published unvalidated.
  if (!repos.length && urls.length && !fetchLocal) {
    throw new Error(
      `The '${remote}' remote has no identifiable push destination; ` +
        'configure exactly one GitHub repository or one local mirror so the release tag cannot go to an unvalidated destination.'
    );
  }
  if (
    fetchLocal &&
    pushLocal.every(Boolean) &&
    !pushLocal.every((destination) => destination === fetchLocal)
  ) {
    throw new Error(
      `The '${remote}' remote fetches from and pushes to different local destinations; ` +
        'use one mirror for both so the release is validated where it is published.'
    );
  }
  // Beside a local mirror, every push destination must be local too (a
  // GitHub one is refused above): a destination that still cannot be parsed
  // receives the tag from git, unvalidated.
  if (fetchLocal) {
    const unverified = urls.filter(
      (url, index) => pushLocal[index] !== fetchLocal && !parseRemoteUrl(url)
    );
    if (unverified.length) {
      throw new Error(
        `The '${remote}' remote fetches from the local mirror ${fetchLocal} but has ` +
          `${unverified.length} push destination${unverified.length === 1 ? '' : 's'} that ` +
          'cannot be identified; use one mirror or one GitHub repository so the release is ' +
          'validated where it is published.'
      );
    }
  }
  return repos[0] ? repos[0].name : null;
}

/**
 * Full identity (host/owner/repo) of the repository a git remote pushes to.
 * @param {string} remote - Default: 'origin'
 * @param {string} [cwd]
 * @returns {string|null}
 */
function remoteIdentity(remote = 'origin', cwd) {
  const repo = remoteRepo(remote, cwd);
  if (!repo) return null;
  const parts = remoteParts(remote, cwd);
  if (!parts) return repo;
  // An SSH alias is the same host under another name: resolve it like
  // githubHost() does before comparing identities.
  const host = parts.ssh ? resolveApiHost(parts.host) : parts.host;
  return `${canonicalHost(host)}/${repo}`;
}

/**
 * Web base URL of the repository a remote points at, e.g. https://github.com.
 * Falls back to GH_REPO's host, then origin's host, then GitHub.com.
 * @param {string} remote - Default: 'origin'
 * @param {string} [cwd]
 * @returns {string}
 */
function webBaseUrl(remote = 'origin', cwd) {
  // Same host decision as the API calls, so links and requests agree. A
  // mirror-backed checkout has no host in its remote: use the CLI's.
  return `https://${githubHost(cwd, remote) || ghDefaultHost(cwd) || 'github.com'}`;
}

/**
 * Parse concatenated JSON values: `gh api --paginate` emits one object per page.
 * Each page is mapped as it is parsed, so only the selected fields are kept.
 * @param {string} output
 * @param {Function} [select] - Maps one parsed page before it is collected
 * @returns {Array}
 */
function parseJsonPages(output, select = (page) => page) {
  const pages = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < output.length; i++) {
    const ch = output[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{' || ch === '[') {
      if (depth === 0) {
        start = i;
      }
      depth++;
    } else if (ch === '}' || ch === ']') {
      depth--;
      if (depth === 0 && start !== -1) {
        pages.push(select(JSON.parse(output.slice(start, i + 1))));
        start = -1;
      }
    }
  }
  return pages;
}

/**
 * Check runs and legacy statuses for one commit, shaped like a statusCheckRollup.
 * @param {string} sha - Commit SHA
 * @param {Object} options - Optional { cwd }
 * @returns {Array} Check entries: { name, status, conclusion } or { context, state }
 * @throws {Error} With the gh error
 */
function getCommitChecks(sha, options = {}) {
  const opts = options.cwd ? { cwd: options.cwd } : {};
  // A rerequested check suite is queued while its previous run keeps its old
  // conclusion: the run alone would still read as a success. The suite state
  // is the pending evidence, but the runs and the suites are separate
  // requests: a rerun requested between them can finish before the suites are
  // read, leaving a stale success. Read the suites on both sides of the runs
  // and keep a run pending when either read saw its suite queued. A rerun that
  // starts AND finishes between the two suite reads still blocks one attempt
  // (conservative) and clears on the next read.
  const readSuites = () =>
    parseJsonPages(
      executeGhSafe(
        withHost(
          [
            'api',
            `repos/{owner}/{repo}/commits/${sha}/check-suites`,
            '--paginate',
            '--jq',
            '{check_suites: [.check_suites[] | {id, status}]}',
          ],
          options.cwd
        ),
        opts
      ) || '',
      (page) => page.check_suites || []
    ).flat();
  const suitesBefore = readSuites();
  // Keep only the fields needed, page by page, instead of buffering whole API pages:
  // long check summaries would overflow the subprocess buffer before they are dropped.
  const runs = parseJsonPages(
    executeGhSafe(
      withHost(
        [
          'api',
          `repos/{owner}/{repo}/commits/${sha}/check-runs`,
          '--paginate',
          '--jq',
          '{check_runs: [.check_runs[] | {name, status, conclusion, id, app: .app.slug, suite: .check_suite.id}]}',
        ],
        options.cwd
      ),
      opts
    ) || '',
    (page) => page.check_runs || []
  ).flat();
  const suitesAfter = readSuites();
  const queuedSuites = new Map();
  for (const suite of [...suitesBefore, ...suitesAfter]) {
    if (suite.status && String(suite.status).toUpperCase() !== 'COMPLETED') {
      queuedSuites.set(String(suite.id), String(suite.status).toUpperCase());
    }
  }
  const statuses = parseJsonPages(
    executeGhSafe(
      withHost(
        [
          'api',
          `repos/{owner}/{repo}/commits/${sha}/status`,
          '--paginate',
          '--jq',
          '{statuses: [.statuses[] | {context, state, created_at}]}',
        ],
        options.cwd
      ),
      opts
    ) || '',
    (page) => page.statuses || []
  ).flat();
  // The endpoint returns every historical run for the commit, and a superseded
  // run keeps its old conclusion: one stale failure would mark a check red
  // forever. Keep the newest entry per source and name, as a statusCheckRollup
  // does (check runs by id, legacy statuses by creation time). The app and the
  // check suite are part of the key: two apps - or two workflows of one app -
  // can publish the same check name, and a passing run must not hide another
  // workflow's failure. A re-run stays in its suite, so the newest attempt
  // still supersedes its own earlier run.
  const latest = (entries, keyOf, rankOf) => {
    const byKey = new Map();
    for (const entry of entries) {
      const key = keyOf(entry);
      const current = byKey.get(key);
      if (!current || rankOf(entry) > rankOf(current)) byKey.set(key, entry);
    }
    return [...byKey.values()];
  };
  const latestRuns = latest(
    runs,
    (run) => `${run.app || ''}\u0000${run.suite || ''}\u0000${run.name || 'unnamed check'}`,
    (run) => Number(run.id) || 0
  ).map(({ name, status, conclusion, suite }) =>
    queuedSuites.has(String(suite))
      ? { name, status: queuedSuites.get(String(suite)), conclusion: null }
      : { name, status, conclusion }
  );
  const latestStatuses = latest(
    statuses,
    (status) => status.context || 'unnamed check',
    (status) => String(status.created_at || '')
  ).map(({ context, state }) => ({ context, state }));
  return [...latestRuns, ...latestStatuses];
}

/**
 * Whether merging a PR can delete its head branch, and whether that branch is protected.
 * @param {string} branch - Head branch of the production PR
 * @param {Object} options - Optional { cwd }
 * @returns {{deleteOnMerge: boolean, protectedBranch: boolean, allowMergeCommit: boolean|undefined}}
 * @throws {Error} With the gh error
 */
function getBranchMergeSafety(branch, options = {}) {
  const opts = options.cwd ? { cwd: options.cwd } : {};
  const repo = JSON.parse(
    executeGhSafe(withHost(['api', 'repos/{owner}/{repo}'], options.cwd), opts)
  );
  const branchInfo = JSON.parse(
    executeGhSafe(
      withHost(['api', `repos/{owner}/{repo}/branches/${encodeURIComponent(branch)}`], options.cwd),
      opts
    )
  );
  const protectedBranch = Boolean(branchInfo.protected);
  // Protection alone does not block deletion: it has its own allow_deletions
  // setting. Read it so the gate knows whether the branch can really survive.
  let allowsDeletion = null;
  // The caller only consults this when automatic deletion is enabled, so the
  // admin-only protection read is skipped otherwise (a token without
  // Administration: read must not fail a merge it cannot affect).
  if (protectedBranch && repo.delete_branch_on_merge) {
    try {
      const protection = JSON.parse(
        executeGhSafe(
          withHost(
            ['api', `repos/{owner}/{repo}/branches/${encodeURIComponent(branch)}/protection`],
            options.cwd
          ),
          opts
        )
      );
      // An omitted setting is unknown, not "deletion blocked": the documented
      // schema does not require allow_deletions, and the gate fails closed on
      // unknown while automatic deletion is enabled.
      allowsDeletion = protection.allow_deletions
        ? Boolean(protection.allow_deletions.enabled)
        : null;
    } catch (error) {
      // A 404 only says classic protection is absent (or unreadable).
      if (!isNotFoundError(error)) {
        throw error;
      }
      allowsDeletion = null;
    }
    // GitHub enforces classic protection and rulesets together: a ruleset can
    // block deletion even when classic protection is absent or allows it.
    if (allowsDeletion !== false) {
      try {
        // Every page: many rulesets can apply to one branch.
        const rules = parseJsonPages(
          executeGhSafe(
            withHost(
              [
                'api',
                `repos/{owner}/{repo}/rules/branches/${encodeURIComponent(branch)}`,
                '--paginate',
              ],
              options.cwd
            ),
            opts
          ) || ''
        ).flat();
        if (rules.some((rule) => rule.type === 'deletion')) {
          allowsDeletion = false;
        }
      } catch {
        // Unreadable: unknown, which fails closed.
      }
    }
  }
  return {
    deleteOnMerge: Boolean(repo.delete_branch_on_merge),
    protectedBranch,
    // True only when protection is known to block deletion.
    blocksDeletion: protectedBranch && allowsDeletion === false,
    // Undefined when GitHub omits the setting (a token without contents:write):
    // the caller must treat that as unknown, not as enabled.
    allowMergeCommit: repo.allow_merge_commit,
  };
}

/**
 * Rules that apply to a branch (every page), or none when rulesets are not
 * available for the repository.
 * @param {string} branch
 * @param {Object} options - Optional { cwd }
 * @returns {Object[]}
 * @throws {Error} With the gh error for any other failure
 */
function readBranchRules(branch, options = {}) {
  const opts = options.cwd ? { cwd: options.cwd } : {};
  try {
    return parseJsonPages(
      executeGhSafe(
        withHost(
          [
            'api',
            `repos/{owner}/{repo}/rules/branches/${encodeURIComponent(branch)}`,
            '--paginate',
          ],
          options.cwd
        ),
        opts
      ) || ''
    ).flat();
  } catch (error) {
    if (isFeatureUnavailableError(error)) return [];
    throw error;
  }
}

/**
 * Merge method a branch's merge queue applies, or an empty string without one.
 * @param {string} branch
 * @param {Object} options - Optional { cwd }
 * @returns {string} 'MERGE', 'SQUASH', 'REBASE' or ''
 * @throws {Error} With the gh error
 */
function getMergeQueueMethod(branch, options = {}) {
  const opts = options.cwd ? { cwd: options.cwd } : {};
  // Every page: many rulesets can apply to one branch.
  const rules = readBranchRules(branch, options);
  const queue = rules.find((rule) => rule.type === 'merge_queue');
  if (queue) {
    return String((queue.parameters && queue.parameters.merge_method) || 'MERGE');
  }
  // Classic branch protection can carry its own merge queue settings.
  try {
    const protection = JSON.parse(
      executeGhSafe(
        withHost(
          ['api', `repos/{owner}/{repo}/branches/${encodeURIComponent(branch)}/protection`],
          options.cwd
        ),
        opts
      )
    );
    const classic = protection.merge_queue || protection.required_merge_queue;
    if (classic) {
      return String(classic.merge_method || 'MERGE');
    }
  } catch (error) {
    // An unprotected branch has no classic protection, hence no queue. Any
    // other failure (a token that cannot read protection, an unparseable
    // answer) leaves the setting unknown: the merge gate must stop instead
    // of assuming there is no queue.
    if (isAbsentSettingError(error)) {
      return '';
    }
    throw error;
  }
  return '';
}

/**
 * Whether a branch requires linear history (a ruleset or classic protection),
 * which rejects the merge commit a production promotion needs.
 * @param {string} branch
 * @param {Object} options - Optional { cwd }
 * @returns {boolean|null} true when required, false when known not required,
 *   null when the setting cannot be read (a token without Administration: read)
 */
function branchRequiresLinearHistory(branch, options = {}) {
  const opts = options.cwd ? { cwd: options.cwd } : {};
  const rules = readBranchRules(branch, options);
  if (rules.some((rule) => rule.type === 'required_linear_history')) {
    return true;
  }
  try {
    const protection = JSON.parse(
      executeGhSafe(
        withHost(
          ['api', `repos/{owner}/{repo}/branches/${encodeURIComponent(branch)}/protection`],
          options.cwd
        ),
        opts
      )
    );
    return Boolean(
      protection.required_linear_history && protection.required_linear_history.enabled
    );
  } catch (error) {
    // No classic protection means no classic rule; an unreadable answer is unknown.
    return isAbsentSettingError(error) ? false : null;
  }
}

/**
 * Git's subject (`%s`): the first paragraph, its lines joined by spaces.
 * @param {string} message - Full commit message
 * @returns {string}
 */
function commitSubject(message) {
  const lines = [];
  for (const line of String(message || '').split(/\r?\n/)) {
    // Git's isspace() is space, tab, newline and carriage return: U+00A0 and
    // vertical tab/form feed stay subject content.
    if (/^[ \t\r]*$/.test(line)) {
      if (lines.length) break;
      continue;
    }
    // Git keeps each line's leading whitespace, strips its trailing whitespace
    // and joins the lines with one space.
    lines.push(line.replace(/[ \t\r]+$/, ''));
  }
  return lines.join(' ');
}

/**
 * Every commit of a pull request, oldest first, from the paginated REST list.
 * `gh pr view --json commits` stops at its first page (100), so it cannot
 * prove a rebased range on a long PR. The REST list itself is capped at 250
 * commits, so a result of 250 or more cannot prove a complete list either.
 * @param {number|string} prNumber
 * @param {Object} options - Optional { cwd }
 * @returns {Array<{oid: string, messageHeadline: string, authors: Array<{email: string}>, authoredDate: string}>}
 * @throws {Error} With the gh error
 */
function getPullRequestCommits(prNumber, options = {}) {
  const output = executeGhSafe(
    withHost(['api', `repos/{owner}/{repo}/pulls/${prNumber}/commits`, '--paginate'], options.cwd),
    // A long PR's full commit messages exceed execFileSync's 1 MiB default.
    { ...(options.cwd ? { cwd: options.cwd } : {}), maxBuffer: 64 * 1024 * 1024 }
  );
  return parseJsonPages(output)
    .flat()
    .map((entry) => ({
      oid: entry.sha,
      messageHeadline: commitSubject(entry.commit && entry.commit.message),
      // Same shape as `gh pr view --json commits`, so callers see one form.
      authors: entry.commit && entry.commit.author ? [{ email: entry.commit.author.email }] : [],
      authoredDate: entry.commit && entry.commit.author ? entry.commit.author.date : '',
    }));
}

/**
 * Get a GitHub release by tag.
 * @param {string} tag
 * @param {Object} options - Optional { cwd }
 * @returns {Object|null} { tagName, name, url, isDraft, isPrerelease } or null when absent
 * @throws {Error} With the gh error when the query fails for another reason
 */
function getRelease(tag, options = {}) {
  const opts = options.cwd ? { cwd: options.cwd } : {};
  try {
    const output = executeGhSafe(
      ['release', 'view', String(tag), '--json', 'tagName,name,url,isDraft,isPrerelease'],
      opts
    );
    return JSON.parse(output);
  } catch (error) {
    // The diagnostic alone is not proof: confirm against the full list below.
    if (!/release not found/i.test(error.message)) throw error;
  }
  let listed;
  try {
    // Every page of the REST list, projected to the lookup fields: full release
    // bodies would overflow the subprocess buffer. `gh release list` is capped
    // at one page and could report an old draft as absent.
    listed = parseJsonPages(
      executeGhSafe(
        withHost(
          [
            'api',
            'repos/{owner}/{repo}/releases',
            '--paginate',
            '--jq',
            '[.[] | {tag_name, name, draft, prerelease, html_url}]',
          ],
          options.cwd
        ),
        opts
      ) || ''
    )
      .flat()
      .map((release) => ({
        tagName: release.tag_name,
        name: release.name,
        isDraft: release.draft,
        isPrerelease: release.prerelease,
        url: release.html_url,
      }));
  } catch (error) {
    throw new Error(
      `Could not confirm whether release ${tag} exists: the release view reported it missing, ` +
        `but the release list failed (${error.message}).`,
      { cause: error }
    );
  }
  // Both requests agree it is absent only if the list does not contain it either.
  const match = listed.find((release) => release.tagName === tag);
  if (!match) {
    return null;
  }
  // The REST list already carries the release's web URL for the repository gh
  // queried: prefer it over a reconstructed one.
  if (match.url) {
    return match;
  }
  // Build the URL the view would have returned, for the repository gh selects
  // (`gh repo set-default` can differ from origin).
  const tagPath = `releases/tag/${encodeURIComponent(match.tagName)}`;
  if (process.env.GH_REPO) {
    const slug = process.env.GH_REPO.split('/').slice(-2).join('/');
    return { ...match, url: `${webBaseUrl('origin', options.cwd)}/${slug}/${tagPath}` };
  }
  try {
    const selected = JSON.parse(executeGhSafe(['repo', 'view', '--json', 'url'], opts));
    if (selected.url) {
      return { ...match, url: `${String(selected.url).replace(/\/+$/, '')}/${tagPath}` };
    }
  } catch {
    // No selected repository: fall back to origin below.
  }
  const slug = originRepo(options.cwd);
  return {
    ...match,
    url: slug ? `${webBaseUrl('origin', options.cwd)}/${slug}/${tagPath}` : '',
  };
}

/**
 * The repository's Latest published release, or null when there is none.
 * An untagged `gh release view` selects the Latest release; `isLatest` is not
 * a field it accepts.
 * @param {Object} options - Optional { cwd }
 * @returns {Object|null} gh JSON: tagName
 * @throws {Error} With the gh error when the query fails for another reason
 */
function getLatestRelease(options = {}) {
  const opts = options.cwd ? { cwd: options.cwd } : {};
  try {
    const output = executeGhSafe(['release', 'view', '--json', 'tagName'], opts);
    return JSON.parse(output);
  } catch (error) {
    if (/release not found/i.test(error.message)) return null;
    throw new Error(`Could not read the latest release: ${error.message}`, { cause: error });
  }
}

/**
 * Run fn with a temporary notes file holding body, removed afterwards.
 * Cleanup failures are reported separately and never replace fn's result.
 * @param {string} body - Release notes
 * @param {Function} fn - Receives the notes file path
 * @returns {*} fn's result
 */
function withNotesFile(body, fn) {
  // A relative TMPDIR would put the file where the gh child (running in cwd)
  // cannot read it: resolve the root once.
  const notesDir = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), 'release-notes-'));
  const notesFile = path.join(notesDir, 'notes.md');
  try {
    fs.writeFileSync(notesFile, body, 'utf8');
    return fn(notesFile);
  } finally {
    try {
      fs.rmSync(notesDir, { recursive: true, force: true });
    } catch (cleanupError) {
      // Never let cleanup replace the release result or the original gh error.
      console.warn(`Could not remove temporary release notes: ${cleanupError.message}`);
    }
  }
}

/**
 * Create a GitHub release
 * @param {Object} options - { tag, title, body, draft, prerelease, latest, verifyTag, target };
 *   `latest: false` passes `--latest=false`, any other value keeps the default
 * @param {Object} execOptions - Optional { cwd }
 * @returns {Object} { id, url }
 * @throws {Error} With the gh error, including GitHub's reason for a rejected body
 */
function createGitHubRelease(options = {}, execOptions = {}) {
  try {
    const {
      tag = '',
      title = '',
      body = '',
      draft = false,
      prerelease = false,
      latest,
      verifyTag = false,
      target = '',
    } = options;

    // GitHub rejects a release body over 125,000 characters with HTTP 422.
    if (body.length > 125000) {
      throw new Error(
        `Release notes are ${body.length} characters; GitHub accepts at most 125000. ` +
          'Condense the changelog section and link to the full changelog.'
      );
    }

    const publish = (notesFile) => {
      const args = ['release', 'create', tag];
      if (title) {
        args.push('--title', title);
      }
      if (notesFile) {
        args.push('--notes-file', notesFile);
      }
      if (draft) {
        args.push('--draft');
      }
      // Explicit in both directions, so a stable release clears a stale flag.
      args.push(prerelease ? '--prerelease' : '--prerelease=false');
      if (latest === false) {
        // Keep a newer release as Latest when publishing an older stable one.
        args.push('--latest=false');
      }
      if (verifyTag) {
        // Fail instead of creating the tag when the caller already pushed it.
        args.push('--verify-tag');
      }
      if (target) {
        // If a tag is ever recreated, it points at the checked commit.
        args.push('--target', target);
      }
      return executeGhSafe(args, execOptions.cwd ? { cwd: execOptions.cwd } : {});
    };

    // The notes go through a file: one huge argv element can exceed the OS
    // limit (E2BIG) even when the body is under GitHub's character limit.
    const output = body ? withNotesFile(body, publish) : publish('');

    // Parse release URL from output
    // Any host: GitHub.com or GitHub Enterprise Server.
    const urlMatch = output.match(/https?:\/\/[^/\s]+\/[^/\s]+\/[^/\s]+\/releases\/tag\/[^\s]+/);

    return {
      id: tag,
      url: urlMatch ? urlMatch[0] : output,
    };
  } catch (error) {
    throw new Error(`Failed to create the GitHub release: ${error.message}`, { cause: error });
  }
}

/**
 * Publish a draft release, replacing its notes with the compiled body.
 * The edit and the follow-up read are reported separately: a failed or
 * inconclusive read never turns a successful edit into a failure, and never
 * confirms a publication it did not see. The read and the edit are not
 * atomic: another publisher can change the release between them, and the
 * edit patches it by id without asserting that it is still a draft.
 * @param {string} tag
 * @param {Object} options - Optional { body, prerelease, latest, target, cwd };
 *   `latest: false` passes `--latest=false`, any other value keeps the default
 * @returns {{edited: boolean, verified: boolean, release: Object|null, verificationError?: string}}
 *   edited is true when `gh release edit` succeeded; verified is true only when
 *   the follow-up read returned a published release with the requested
 *   pre-release state
 * @throws {Error} With the gh error when the edit itself fails
 */
function publishRelease(tag, options = {}) {
  const { body = '', prerelease = false, latest, target = '', cwd } = options;
  const execOptions = cwd ? { cwd } : {};
  let editedUrl = '';
  const publish = (notesFile) => {
    const args = ['release', 'edit', String(tag), '--draft=false'];
    if (notesFile) {
      args.push('--notes-file', notesFile);
    }
    // Explicit in both directions, so a stable release clears a stale flag.
    args.push(prerelease ? '--prerelease' : '--prerelease=false');
    if (latest === false) {
      // Keep a newer release as Latest when publishing an older one.
      args.push('--latest=false');
    }
    if (target) {
      // Constrain any recreated tag to the checked merge commit.
      args.push('--target', target);
    }
    // The edit's own output names the release: keep it as a fallback for
    // when the verification read fails.
    editedUrl = executeGhSafe(args, execOptions);
  };
  if (body) {
    withNotesFile(body, publish);
  } else {
    publish('');
  }
  try {
    const release = getRelease(tag, execOptions);
    if (!release || release.isDraft || Boolean(release.isPrerelease) !== Boolean(prerelease)) {
      return { edited: true, verified: false, release: release || null, url: editedUrl };
    }
    return { edited: true, verified: true, release, url: (release && release.url) || editedUrl };
  } catch (error) {
    return {
      edited: true,
      verified: false,
      release: null,
      url: editedUrl,
      verificationError: error.message,
    };
  }
}

/**
 * Delete a GitHub release
 * @param {string} releaseId - Tag name or release ID
 * @returns {boolean}
 */
function deleteGitHubRelease(releaseId) {
  try {
    executeGhSafe(['release', 'delete', releaseId, '--yes']);
    return true;
  } catch {
    return false;
  }
}

/**
 * Get authenticated GitHub user
 * @returns {Object} { login, name, email } or null
 */
function getGitHubUser() {
  try {
    const login = executeGhSafe(['api', 'user', '-q', '.login']);
    const name = executeGhSafe(['api', 'user', '-q', '.name']);
    const email = executeGhSafe(['api', 'user', '-q', '.email']);

    return { login, name, email };
  } catch {
    return null;
  }
}

/**
 * List pull requests
 * @param {Object} options - { state, limit, base }
 * @returns {Array} Array of { number, title, state, url }
 */
function listPullRequests(options = {}) {
  try {
    const { state = 'open', limit = 10, base = 'develop' } = options;

    const args = ['pr', 'list', '--state', state, '--limit', String(limit)];

    if (base) {
      args.push('--base', base);
    }

    const output = executeGhSafe(args);

    // Parse PR list output
    if (!output) return [];

    return output.split('\n').map((line) => {
      const parts = line.split('\t');
      return {
        number: parseInt(parts[0], 10),
        title: parts[1],
        state: parts[2],
        url: parts[3],
      };
    });
  } catch {
    return [];
  }
}

/**
 * Get PR details
 * @param {number} prNumber
 * @returns {Object} PR details or null
 */
function getPullRequest(prNumber) {
  try {
    const output = executeGhSafe([
      'pr',
      'view',
      String(prNumber),
      '--json',
      'number,title,state,body,baseRefName,headRefName',
    ]);
    return JSON.parse(output);
  } catch {
    return null;
  }
}

/**
 * Add comment to PR
 * @param {number} prNumber
 * @param {string} comment
 * @returns {boolean}
 */
function addPRComment(prNumber, comment) {
  try {
    executeGhSafe(['pr', 'comment', String(prNumber), '--body', comment]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Check if authenticated
 * @returns {boolean}
 */
function isAuthenticated() {
  try {
    executeGhSafe(['auth', 'status']);
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  executeGhSafe,
  resolveBaseBranch,
  originRepo,
  ghDefaultRepo,
  ghDefaultHost,
  githubHost,
  remoteParts,
  createPullRequest,
  mergePullRequest,
  getPullRequestState,
  getPullRequestCommits,
  findOpenPullRequest,
  createGitHubRelease,
  getRelease,
  getLatestRelease,
  publishRelease,
  deleteGitHubRelease,
  getGitHubUser,
  listPullRequests,
  getPullRequest,
  getCommitChecks,
  getBranchMergeSafety,
  getMergeQueueMethod,
  branchRequiresLinearHistory,
  findPullRequest,
  remoteRepo,
  remoteIdentity,
  webBaseUrl,
  addPRComment,
  isAuthenticated,
};
