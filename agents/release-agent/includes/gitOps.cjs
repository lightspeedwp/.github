/**
 * Git Operations
 * Handles git-level operations: commits, branches, tags, pushes
 */

const { execFileSync } = require('child_process');
const fs = require('fs');

/**
 * Validate directory exists and is readable/writable
 * @param {string} directory
 * @throws {Error} If directory is invalid
 */
function validateDirectory(directory) {
  if (!directory || typeof directory !== 'string') {
    throw new Error('Directory must be a non-empty string');
  }

  try {
    const stat = fs.statSync(directory);
    if (!stat.isDirectory()) {
      throw new Error(`Path is not a directory: ${directory}`);
    }
  } catch (error) {
    throw new Error(`Invalid directory: ${directory}\n${error.message}`, { cause: error });
  }
}

/**
 * Environment for git commands: inherited settings (credentials, config
 * locations) stay, but the variables that redirect git to another repository
 * or worktree are removed - a hook or wrapper can set them while the caller
 * names an explicit workDir.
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

/**
 * Execute git command and return output
 * @param {string[]} args - Git arguments array (e.g., ["branch", "main"])
 * @param {string} workDir - Working directory for git operations
 * @param {Object} options - Extra execFileSync options (for example maxBuffer)
 * @returns {string} Command output
 * @throws {Error} If command fails
 */
function executeGit(args, workDir = process.cwd(), options = {}) {
  validateDirectory(workDir);

  // trim: false for content where leading or trailing whitespace is data (a file's
  // text read from git, for example). Revision ids and status lines keep the default.
  const { trim = true, ...execOptions } = options;
  try {
    const output = execFileSync('git', args, {
      encoding: 'utf8',
      ...execOptions,
      env: gitEnv(),
      cwd: workDir,
    });
    // A caller-supplied option (encoding, stdio) can make the output a Buffer or null.
    const text =
      typeof output === 'string' ? output : Buffer.isBuffer(output) ? output.toString('utf8') : '';
    return trim ? text.trim() : text;
  } catch (error) {
    throw new Error(`Git command failed: ${error.message}`, { cause: error });
  }
}

/**
 * Create a new branch
 * @param {string} branchName
 * @param {string} workDir - Working directory for git operations
 * @returns {boolean}
 */
function createBranch(branchName, workDir = process.cwd()) {
  try {
    executeGit(['branch', branchName], workDir);
    return true;
  } catch {
    return false;
  }
}

/**
 * Checkout a branch
 * @param {string} branchName
 * @param {string} workDir - Working directory for git operations
 * @returns {boolean}
 */
function checkoutBranch(branchName, workDir = process.cwd()) {
  try {
    executeGit(['checkout', branchName], workDir);
    return true;
  } catch {
    return false;
  }
}

/**
 * Get current branch name
 * @param {string} workDir - Working directory for git operations
 * @returns {string|null} null on a detached HEAD
 */
function getCurrentBranch(workDir = process.cwd()) {
  try {
    // symbolic-ref names the branch itself; rev-parse --abbrev-ref can return
    // `heads/main` when a tag shares the branch's short name.
    const ref = executeGit(['symbolic-ref', 'HEAD'], workDir).trim();
    const prefix = 'refs/heads/';
    return ref.startsWith(prefix) ? ref.slice(prefix.length) : null;
  } catch {
    return null;
  }
}

/**
 * Check if working tree is clean
 * @param {string} workDir - Working directory for git operations
 * @returns {boolean}
 */
function isWorkingTreeClean(workDir = process.cwd()) {
  try {
    const status = executeGit(['status', '--porcelain'], workDir);
    return status.length === 0;
  } catch {
    return false;
  }
}

/**
 * Stage files for commit
 * @param {string[]} files - Array of file paths
 * @param {string} workDir - Working directory for git operations
 * @returns {boolean}
 */
function stageFiles(files, workDir = process.cwd()) {
  try {
    for (const file of files) {
      executeGit(['add', '--', file], workDir);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Commit changes
 * @param {string} message - Commit message
 * @param {Object} options - Author info {name, email} and workDir
 * @returns {Object} { commit: sha, message: string } or null
 */
function commitChanges(message, options = {}) {
  try {
    const {
      name = 'Release Bot',
      email = 'bot@lightspeedwp.agency',
      workDir = process.cwd(),
    } = options;

    executeGit(['commit', '-m', message, `--author=${name} <${email}>`], workDir);

    const sha = executeGit(['rev-parse', 'HEAD'], workDir);
    return {
      commit: sha,
      message,
    };
  } catch {
    return null;
  }
}

/**
 * Create an annotated tag, optionally on a specific commit
 * @param {string} tagName
 * @param {string} message - Tag message
 * @param {string} workDir - Working directory for git operations
 * @param {string} [target] - Commit-ish to tag (default: HEAD)
 * @returns {boolean}
 */
function createTag(tagName, message = '', workDir = process.cwd(), target = '') {
  // Always annotated: a lightweight tag carries no message or date for the release.
  const args = ['tag', '-a', tagName, '-m', message || tagName];
  if (target) args.push(target);
  executeGit(args, workDir);
  return true;
}

/**
 * Push one tag to a remote and verify the pushed object.
 * @param {string} tagName
 * @param {string} remote - Default: 'origin'
 * @param {string} workDir - Working directory for git operations
 * @param {string} [objectId] - Validated tag object to push (default: read the ref)
 * @returns {string} The pushed tag object ID
 * @throws {Error} On a git failure or when the remote tag is not the pushed object
 */
function pushTag(tagName, remote = 'origin', workDir = process.cwd(), objectId = '') {
  // Push the validated tag object, not the mutable ref: a tag moved between
  // validation and push cannot publish a different commit. The caller passes
  // the object it checked; without one, read the ref once here.
  const pinned = objectId || executeGit(['rev-parse', `refs/tags/${tagName}`], workDir).trim();
  // Explicit destination, so a remote.push mapping cannot redirect the tag,
  // and no-follow-tags, so no other tag is pushed along with it.
  executeGit(
    [
      'push',
      '--no-follow-tags',
      '--recurse-submodules=no',
      remote,
      `${pinned}:refs/tags/${tagName}`,
    ],
    workDir
  );
  const remoteRef = executeGit(['ls-remote', '--tags', remote, `refs/tags/${tagName}`], workDir)
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split('\t'))
    .find(([, ref]) => ref === `refs/tags/${tagName}`);
  if (!remoteRef || remoteRef[0] !== pinned) {
    throw new Error(
      `The remote tag ${tagName} is ${remoteRef ? remoteRef[0] : 'missing'} after pushing ${pinned}; refusing the release.`
    );
  }
  return pinned;
}

/**
 * Resolve a ref to a commit SHA.
 * @param {string} ref
 * @param {string} workDir - Working directory for git operations
 * @returns {string}
 * @throws {Error} When the ref does not resolve to exactly one commit
 */
function revParse(ref, workDir = process.cwd()) {
  // --no-replace-objects: a tag resolves to the commit it really references.
  // --verify: exactly one object; --end-of-options: an option-like ref is data;
  // ^{commit}: peel tags and reject trees, blobs and paths.
  return executeGit(
    ['--no-replace-objects', 'rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`],
    workDir
  );
}

/**
 * Fetch one branch from a remote into its remote-tracking ref
 * @param {string} branch
 * @param {string} remote - Default: 'origin'
 * @param {string} workDir - Working directory for git operations
 * @returns {boolean}
 */
function fetchBranch(branch, remote = 'origin', workDir = process.cwd()) {
  // --no-tags: a fetch must not import tags into the checkout (a dry run changes nothing else).
  // --no-prune/--no-prune-tags: a configured fetch.pruneTags would still delete local-only
  // tags; a preview changes nothing but the requested remote-tracking branch.
  // A symbolic ref at the destination would silently redirect the update to
  // its target (git follows it), so the preview would write a ref it cannot
  // name. Refuse it before fetching.
  try {
    const target = executeGit(
      ['symbolic-ref', '-q', `refs/remotes/${remote}/${branch}`],
      workDir
    ).trim();
    if (target) {
      throw new Error(
        `refs/remotes/${remote}/${branch} is a symbolic ref to ${target}: refusing to fetch ` +
          'through it.'
      );
    }
  } catch (error) {
    if (/is a symbolic ref to/.test(String(error.message))) throw error;
    // Not symbolic (or absent): an ordinary destination.
  }
  // --refmap=: ignore configured fetch mappings, so a preview cannot update tags or other refs.
  // refs/heads: the source is the branch, never a tag that happens to share its name.
  executeGit(
    [
      'fetch',
      '--no-tags',
      '--no-prune',
      '--no-prune-tags',
      // No automatic maintenance: a preview must not gc or expire reflogs.
      '--no-auto-maintenance',
      '--refmap=',
      '--recurse-submodules=no',
      '--no-write-fetch-head',
      remote,
      // A leading + lets the remote-tracking ref follow a rewound branch.
      `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`,
    ],
    workDir
  );
  return true;
}

/**
 * Check whether a tag exists on a remote.
 * @param {string} tagName
 * @param {string} remote - Default: 'origin'
 * @param {string} workDir - Working directory for git operations
 * @returns {boolean}
 * @throws {Error} On authentication or transport failures (only an absent ref is false)
 */
function remoteTagExists(tagName, remote = 'origin', workDir = process.cwd()) {
  return remoteTagInfo(tagName, remote, workDir) !== null;
}

/**
 * The target and annotation status of a tag on a remote.
 * @param {string} tagName
 * @param {string} remote - Default: 'origin'
 * @param {string} workDir - Working directory for git operations
 * @returns {{object: string, commit: string|null, target: 'commit'|'non-commit'|'unavailable', annotated: boolean}|null}
 *   The remote object ID (for an annotated tag, the peeled object it points
 *   at), the commit it resolves to locally (null when it is not one), what the
 *   object is known to be, and whether the remote tag is annotated; null when
 *   the remote has no such tag
 * @throws {Error} On authentication or transport failures (only an absent ref is null)
 */
function remoteTagInfo(tagName, remote = 'origin', workDir = process.cwd()) {
  // Exact patterns for the tag and its peeled ref: no other tag is listed.
  const output = executeGit(
    ['ls-remote', '--tags', remote, `refs/tags/${tagName}`, `refs/tags/${tagName}^{}`],
    workDir
  );
  const refs = output
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split('\t'));
  const direct = refs.find(([, ref]) => ref === `refs/tags/${tagName}`);
  if (!direct) {
    return null;
  }
  const peeled = refs.find(([, ref]) => ref === `refs/tags/${tagName}^{}`);
  const object = (peeled || direct)[0];
  // Only call it a commit once git can verify that locally, and say whether a
  // failure means "not a commit" or "not fetched".
  let commit = null;
  let target;
  try {
    commit = revParse(object, workDir);
    target = 'commit';
  } catch {
    try {
      executeGit(['--no-replace-objects', 'cat-file', '-e', object], workDir);
      // Present but not a commit (or a tag that does not peel to one).
      target = 'non-commit';
    } catch {
      target = 'unavailable';
    }
  }
  return { object, commit, target, annotated: Boolean(peeled) };
}

/**
 * The commit a tag points at on a remote, peeled for annotated tags.
 * @param {string} tagName
 * @param {string} remote - Default: 'origin'
 * @param {string} workDir - Working directory for git operations
 * @returns {string|null} The commit SHA, or null when the remote has no such tag
 * @throws {Error} On authentication or transport failures, or when the tag exists
 *   but its commit is not available locally (only an absent ref is null)
 */
function remoteTagCommit(tagName, remote = 'origin', workDir = process.cwd()) {
  const info = remoteTagInfo(tagName, remote, workDir);
  if (!info) {
    return null;
  }
  if (info.target === 'non-commit') {
    throw new Error(
      `The remote tag ${tagName} points at ${info.object}, which is not a commit; ` +
        'refusing to use it.'
    );
  }
  if (!info.commit) {
    throw new Error(
      `The remote tag ${tagName} exists at ${info.object} but its commit is not available ` +
        'locally; fetch tags and retry.'
    );
  }
  return info.commit;
}

/**
 * Delete a local tag
 * @param {string} tagName
 * @param {string} workDir - Working directory for git operations
 * @returns {boolean}
 */
function deleteTag(tagName, workDir = process.cwd()) {
  try {
    executeGit(['tag', '-d', tagName], workDir);
    return true;
  } catch {
    return false;
  }
}

/**
 * Delete a remote tag
 * @param {string} tagName
 * @param {string} remote - Default: 'origin'
 * @param {string} workDir - Working directory for git operations
 * @returns {boolean}
 */
function deleteRemoteTag(tagName, remote = 'origin', workDir = process.cwd()) {
  try {
    executeGit(['push', remote, '--delete', `refs/tags/${tagName}`], workDir);
    return true;
  } catch {
    return false;
  }
}

/**
 * Push branch to remote
 * @param {string} branch
 * @param {string} remote - Default: 'origin'
 * @param {string} workDir - Working directory for git operations
 * @returns {boolean} True when the push completed
 * @throws {Error} When git refuses or fails the push (the git error is the message)
 */
function push(branch, remote = 'origin', workDir = process.cwd()) {
  // Explicit source and destination, so a remote.push mapping cannot publish another
  // branch, and no-follow-tags, so a tag left by a failed Phase 2 is not published
  // with the branch (Phase 2 pushes its tag explicitly).
  executeGit(
    ['push', '--no-follow-tags', '-u', remote, `refs/heads/${branch}:refs/heads/${branch}`],
    workDir
  );
  return true;
}

/**
 * Get latest tag
 * @param {string} workDir - Working directory for git operations
 * @returns {string|null}
 */
function getLatestTag(workDir = process.cwd()) {
  try {
    const tag = executeGit(['describe', '--tags', '--abbrev=0'], workDir);
    return tag || null;
  } catch {
    return null;
  }
}

/**
 * Get commits since tag
 * @param {string} tag
 * @param {string} workDir - Working directory for git operations
 * @returns {Array} Array of commits { sha, message }
 */
function getCommitsSince(tag, workDir = process.cwd()) {
  try {
    const output = executeGit(['log', `${tag}..HEAD`, '--pretty=format:%H|%s'], workDir);

    if (!output) return [];

    return output.split('\n').map((line) => {
      const [sha, message] = line.split('|');
      return { sha, message };
    });
  } catch {
    return [];
  }
}

/**
 * Get commit count
 * @param {string} workDir - Working directory for git operations
 * @returns {number}
 */
function getCommitCount(workDir = process.cwd()) {
  try {
    const count = executeGit(['rev-list', '--count', 'HEAD'], workDir);
    return parseInt(count, 10);
  } catch {
    return 0;
  }
}

/**
 * Check if branch exists
 * @param {string} branchName
 * @param {string} workDir - Working directory for git operations
 * @returns {boolean}
 */
function branchExists(branchName, workDir = process.cwd()) {
  try {
    executeGit(['rev-parse', '--verify', branchName], workDir);
    return true;
  } catch {
    return false;
  }
}

/**
 * Check if tag exists
 * @param {string} tagName
 * @param {string} workDir - Working directory for git operations
 * @returns {boolean}
 */
function tagExists(tagName, workDir = process.cwd()) {
  try {
    executeGit(['rev-parse', '--verify', `refs/tags/${tagName}`], workDir);
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  executeGit,
  gitEnv,
  createBranch,
  checkoutBranch,
  getCurrentBranch,
  isWorkingTreeClean,
  stageFiles,
  commitChanges,
  createTag,
  pushTag,
  revParse,
  fetchBranch,
  remoteTagExists,
  deleteTag,
  deleteRemoteTag,
  push,
  getLatestTag,
  getCommitsSince,
  getCommitCount,
  branchExists,
  tagExists,
  remoteTagCommit,
  remoteTagInfo,
};
