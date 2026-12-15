'use strict';

/**
 * WordPress component detection for the release agent.
 *
 * Header evidence comes from the target root: a root PHP file with a
 * `Plugin Name:` header is a plugin, a root `style.css` with a `Theme Name:`
 * header is a theme. Several components, unreadable headers and components
 * nested below the root stop with a blocker instead of a first-match guess.
 * An explicit component path selects one component.
 *
 * The WordPress release utilities own the header parsing; this module only
 * combines their findings with the release agent's rules.
 */

const fs = require('node:fs');
const path = require('node:path');
const pluginHeader = require('../../wordpress-release-utilities-agent/includes/pluginHeader.cjs');
const themeCss = require('../../wordpress-release-utilities-agent/includes/themeCss.cjs');
const readmeTxt = require('../../wordpress-release-utilities-agent/includes/readmeTxt.cjs');
const { headerFieldRe, readHeaderBytes } = require('./headerPatterns.cjs');

/** Directories never searched for nested components. */
const NESTED_SKIP_DIRS = new Set([
  '.git',
  '.github',
  '.hg',
  '.svn',
  'node_modules',
  'vendor',
  'dist',
  'build',
  'coverage',
  '.cache',
  'tmp',
  'fixtures',
  '__fixtures__',
  '__tests__',
  'test',
  'tests',
]);
const MAX_NESTED_DEPTH = 6;
const MAX_NESTED_RESULTS = 20;

/**
 * Human-readable list of components for an error message.
 * @param {Array<{type: string, mainFile: string}>} components
 * @returns {string}
 */
function describeComponents(components) {
  return components
    .map((component) => `${component.type} ${path.basename(component.mainFile)}`)
    .join(', ');
}

/**
 * Refuse a header file that cannot be read, so it is never silently skipped.
 * @param {string} filePath
 */
function assertReadable(filePath) {
  try {
    fs.accessSync(filePath, fs.constants.R_OK);
  } catch {
    throw new Error(`Cannot read WordPress header file: ${filePath}`);
  }
}

/** True when the path exists and is a regular file. */
function isFile(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/**
 * Refuse a path whose canonical location leaves the repository root.
 * A symlink inside the repository otherwise lets a read or write reach an external file.
 * @param {string} repoRoot - Repository root
 * @param {string} filePath - Existing file or directory to check
 * @throws {Error} When the resolved path is outside the resolved root
 */
function assertWithinRepoRoot(repoRoot, filePath) {
  const realRoot = fs.realpathSync(repoRoot);
  const realTarget = fs.realpathSync(filePath);
  const relative = path.relative(realRoot, realTarget);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`${filePath} resolves outside the repository root: ${realTarget}`);
  }
}

/**
 * The readme that carries a Stable tag for a component directory.
 * Prefers the WordPress readme the utility recognises; a plain readme.txt still counts.
 * @param {string} dir
 * @returns {string|null}
 */
function readmeAt(dir) {
  const plainReadme = path.join(dir, 'readme.txt');
  if (fs.existsSync(plainReadme)) assertReadable(plainReadme);
  return readmeTxt.findReadmeFile(dir) || (isFile(plainReadme) ? plainReadme : null);
}

/**
 * Whether a file declares a WordPress plugin header at the start of a line.
 * @param {string} filePath
 * @returns {boolean}
 */
function isPluginHeader(filePath) {
  const content = readHeaderBytes(filePath).toString('utf8');
  const match = headerFieldRe('Plugin Name', '([^\\r\\n]*)').exec(content);
  const metadata = pluginHeader.readMetadata(filePath);
  return Boolean(match && match[2].trim() && metadata && metadata.name);
}

/**
 * Whether a file declares a WordPress theme header at the start of a line.
 * @param {string} filePath
 * @returns {boolean}
 */
function isThemeHeader(filePath) {
  const content = readHeaderBytes(filePath).toString('utf8');
  const match = headerFieldRe('Theme Name', '([^\\r\\n]*)').exec(content);
  // themeCss.readMetadata only reads the first 2 KB, while WordPress reads 8 KB,
  // so the header window check stays here.
  return Boolean(match && match[2].trim());
}

/**
 * Collect the WordPress components declared directly at the target root.
 * @param {string} repoRoot - Directory to list
 * @param {string} [boundaryRoot] - Repository root that every selected path must stay inside
 * @returns {{plugins: Array<Object>, themes: Array<Object>}}
 */
function listRootComponents(repoRoot, boundaryRoot = repoRoot) {
  const plugins = [];
  const themes = [];
  const readmeFile = readmeAt(repoRoot);
  if (readmeFile) assertWithinRepoRoot(boundaryRoot, readmeFile);

  let entries;
  try {
    entries = fs.readdirSync(repoRoot, { withFileTypes: true });
  } catch {
    return { plugins, themes };
  }

  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isFile() || !entry.name.endsWith('.php')) continue;
    const file = path.join(repoRoot, entry.name);
    assertReadable(file);
    assertWithinRepoRoot(boundaryRoot, file);
    if (isPluginHeader(file)) {
      plugins.push({ type: 'plugin', mainFile: file, readmeFile });
    }
  }

  const styleFile = path.join(repoRoot, 'style.css');
  if (fs.existsSync(styleFile)) assertReadable(styleFile);
  const themeFile = themeCss.findThemeFile(repoRoot);
  if (themeFile) {
    assertWithinRepoRoot(boundaryRoot, themeFile);
    if (isThemeHeader(themeFile)) {
      themes.push({ type: 'theme', mainFile: themeFile, readmeFile });
    }
  }

  return { plugins, themes };
}

/**
 * Detect the single WordPress component declared at the target root.
 * @param {string} repoRoot
 * @param {Object} [options]
 * @param {string} [options.componentPath] - Explicit component file or directory
 * @returns {Object|null} Component, or null when the root declares none
 * @throws {Error} When several components exist or the explicit path is unusable
 */
function detectComponent(repoRoot, options = {}) {
  const { componentPath } = options;
  if (componentPath) {
    return fromExplicitPath(repoRoot, componentPath);
  }

  const { plugins, themes } = listRootComponents(repoRoot);
  const all = [...plugins, ...themes];
  if (all.length > 1) {
    throw new Error(
      `Multiple release components found at ${repoRoot}: ${describeComponents(all)}. ` +
        'Pass componentPath to select one.'
    );
  }
  return all[0] || null;
}

/**
 * Resolve an explicit component path to one component.
 * @param {string} repoRoot
 * @param {string} componentPath - File or directory, relative to repoRoot
 * @returns {Object} Component
 * @throws {Error} When the path is missing, ambiguous or not a component
 */
function fromExplicitPath(repoRoot, componentPath) {
  const target = path.resolve(repoRoot, componentPath);
  const targetRelative = path.relative(path.resolve(repoRoot), target);
  if (targetRelative.startsWith('..') || path.isAbsolute(targetRelative)) {
    throw new Error(`Component path escapes the repository root: ${componentPath}`);
  }
  let stats;
  try {
    stats = fs.statSync(target);
  } catch {
    throw new Error(`Component path not found: ${componentPath} (resolved to ${target})`);
  }
  // stat() follows symlinks: check the canonical path before reading anything.
  assertWithinRepoRoot(repoRoot, target);

  if (stats.isDirectory()) {
    const { plugins, themes } = listRootComponents(target, repoRoot);
    const all = [...plugins, ...themes];
    if (all.length === 0) {
      throw new Error(`No release component found at ${componentPath}`);
    }
    if (all.length > 1) {
      throw new Error(
        `Multiple release components found at ${componentPath}: ${describeComponents(all)}. ` +
          'Pass the main file of one component.'
      );
    }
    return all[0];
  }

  assertReadable(target);
  const readmeFile = readmeAt(path.dirname(target));
  if (readmeFile) assertWithinRepoRoot(repoRoot, readmeFile);
  if (path.basename(target) === 'style.css') {
    if (isThemeHeader(target)) {
      return { type: 'theme', mainFile: target, readmeFile };
    }
  } else if (target.endsWith('.php')) {
    if (isPluginHeader(target)) {
      return { type: 'plugin', mainFile: target, readmeFile };
    }
  }
  throw new Error(
    `${componentPath} is not a WordPress plugin main file (Plugin Name header) ` +
      'or theme style.css (Theme Name header)'
  );
}

/**
 * Find WordPress components below the target root, bounded in depth and count.
 * @param {string} repoRoot
 * @returns {string[]} Paths of nested component main files
 */
function findNestedComponents(repoRoot) {
  const found = [];

  const walk = (dir, depth) => {
    if (depth > MAX_NESTED_DEPTH || found.length >= MAX_NESTED_RESULTS) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (found.length >= MAX_NESTED_RESULTS) return;
      const entryPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (NESTED_SKIP_DIRS.has(entry.name)) continue;
        walk(entryPath, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      try {
        if (entry.name.endsWith('.php') && isPluginHeader(entryPath)) {
          found.push(entryPath);
        } else if (entry.name === 'style.css' && isThemeHeader(entryPath)) {
          found.push(entryPath);
        }
      } catch {
        // A nested file that cannot be read is not header evidence.
      }
    }
  };

  let rootEntries;
  try {
    rootEntries = fs.readdirSync(repoRoot, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of rootEntries) {
    if (entry.isDirectory() && !NESTED_SKIP_DIRS.has(entry.name)) {
      walk(path.join(repoRoot, entry.name), 1);
    }
  }
  return found;
}

/**
 * Turn a component into the repo configuration used by the release workflow.
 * @param {Object} component - From detectComponent()
 * @param {string} repoRoot - Git repository root
 * @returns {Object} Repo configuration
 */
function toRepoConfig(component, repoRoot) {
  // Paths are relative to the git root: the release stages and checks them there.
  const relative = (file) => path.relative(repoRoot, file).split(path.sep).join('/');
  const versionFiles = [relative(component.mainFile)];
  if (component.readmeFile) versionFiles.push(relative(component.readmeFile));
  // VERSION and package.json stay listed for the structure check when present;
  // versionManager decides whether they take part in a release.
  if (fs.existsSync(path.join(repoRoot, 'VERSION'))) versionFiles.push('VERSION');
  if (fs.existsSync(path.join(repoRoot, 'package.json'))) versionFiles.push('package.json');

  return {
    type: component.type,
    root: repoRoot,
    componentRoot: path.dirname(component.mainFile),
    versionFiles,
    mainFile: component.mainFile,
    readmeFile: component.readmeFile,
    workspace: null,
  };
}

module.exports = {
  detectComponent,
  listRootComponents,
  findNestedComponents,
  toRepoConfig,
};
