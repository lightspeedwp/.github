'use strict';

/**
 * Canonical-path containment for release targets.
 *
 * A path inside the repository can be a symlink to a file outside it.
 * Resolving both the root and the target with realpath before comparing keeps
 * every read and write on the repository's own files.
 */

const fs = require('node:fs');
const path = require('node:path');

/**
 * Refuse a path whose canonical location leaves the repository root.
 * @param {string} repoRoot - Repository root
 * @param {string} filePath - Existing file or directory to check
 * @throws {Error} When the resolved path is outside the resolved root
 */
function assertWithinRepoRoot(repoRoot, filePath) {
  const realRoot = fs.realpathSync(repoRoot);
  const realTarget = fs.realpathSync(filePath);
  const relative = path.relative(realRoot, realTarget);
  // `..hidden` is a name inside the root; only `..` and `../...` leave it.
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`${filePath} resolves outside the repository root: ${realTarget}`);
  }
}

module.exports = { assertWithinRepoRoot };
