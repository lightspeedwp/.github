/**
 * Repository Type Detector
 * Identifies repository type (control-plane, plugin, theme) and structure
 */

const fs = require('fs');
const path = require('path');
const { headerFieldRe, readHeaderBytes } = require('./headerPatterns.cjs');
const wordpressComponents = require('./wordpressComponents.cjs');

/** True when the path exists and is a regular file. */
const isFile = (filePath) => {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
};

/**
 * Value of a WordPress header field, or null when it is empty or only a comment marker.
 * @param {string} content
 * @param {string} field
 * @returns {string|null}
 */
function headerName(content, field) {
  const match = content.match(headerFieldRe(field, '([^\\r\\n]*)'));
  // Text before the first closing marker is the name; a bare marker is not a name.
  const name = match ? match[2].split(/\*\/|\?>/)[0].trim() : '';
  return name || null;
}

/**
 * Detect repository type and return configuration
 * @param {string} repoRoot - Root directory of the repository (default: cwd)
 * @param {Object} [options]
 * @param {string} [options.componentPath] - Explicit WordPress component file or directory
 * @returns {Object} Detected repo type with configuration
 * @throws {Error} If repo type cannot be determined or is ambiguous
 */
function detectRepoType(repoRoot = process.cwd(), options = {}) {
  // Header evidence comes from the target root and wins over .github/ (GIT-3060).
  // Several components, nested components or unreadable headers stop with a blocker.
  const component = wordpressComponents.detectComponent(repoRoot, options);
  if (component) return wordpressComponents.toRepoConfig(component, repoRoot);

  const controlPlaneConfig = detectControlPlane(repoRoot);
  if (controlPlaneConfig) return controlPlaneConfig;

  const nested = wordpressComponents.findNestedComponents(repoRoot);
  if (nested.length > 0) {
    throw new Error(
      `No release component at the root of ${repoRoot}, but nested components exist: ` +
        `${nested.join(', ')}. Pass componentPath to select one.`
    );
  }

  throw new Error(
    `Unable to detect repository type at ${repoRoot}. ` +
      'Expected WordPress plugin, WordPress theme, or control-plane (.github).'
  );
}

/**
 * Detect if repo is a control plane (.github repository)
 * @param {string} repoRoot
 * @returns {Object|null}
 */
function detectControlPlane(repoRoot) {
  const gitHubDir = path.join(repoRoot, '.github');

  if (!fs.existsSync(gitHubDir)) return null;

  // VERSION and package.json are optional: a control plane is a repository
  // that holds .github governance files.
  const versionFiles = [];
  if (fs.existsSync(path.join(repoRoot, 'VERSION'))) versionFiles.push('VERSION');
  if (fs.existsSync(path.join(repoRoot, 'package.json'))) versionFiles.push('package.json');

  return {
    type: 'control-plane',
    root: repoRoot,
    versionFiles,
    mainFile: null,
    readmeFile: null,
    workspace: '.github',
  };
}

/**
 * Detect if repo is a WordPress plugin
 * @param {string} repoRoot
 * @returns {Object|null}
 * @throws {Error} When several plugin headers exist
 */
function detectWordPressPlugin(repoRoot) {
  const { plugins } = wordpressComponents.listRootComponents(repoRoot);
  if (plugins.length === 0) return null;
  if (plugins.length > 1) {
    throw new Error(
      `Multiple release components found at ${repoRoot}: ` +
        `${plugins.map((p) => path.basename(p.mainFile)).join(', ')}. ` +
        'Pass componentPath to select one.'
    );
  }
  return wordpressComponents.toRepoConfig(plugins[0], repoRoot);
}

/**
 * Detect if repo is a WordPress theme
 * @param {string} repoRoot
 * @returns {Object|null}
 */
function detectWordPressTheme(repoRoot) {
  const { themes } = wordpressComponents.listRootComponents(repoRoot);
  if (themes.length === 0) return null;
  return wordpressComponents.toRepoConfig(themes[0], repoRoot);
}

/**
 * Find the main plugin PHP file
 * Searches for files with plugin header in first 8KB
 * @param {string} repoRoot
 * @returns {string|null}
 */
function findPluginFile(repoRoot) {
  if (!repoRoot || typeof repoRoot !== 'string') {
    throw new TypeError('findPluginFile requires the repository root path');
  }
  let phpFiles;
  try {
    phpFiles = fs.readdirSync(repoRoot).filter((file) => file.endsWith('.php'));
  } catch {
    return null;
  }

  for (const file of phpFiles) {
    try {
      const filePath = path.join(repoRoot, file);
      // WordPress limits the read by bytes, so cut the Buffer before decoding.
      const content = readHeaderBytes(filePath).toString('utf8');
      if (headerName(content, 'Plugin Name')) {
        return filePath;
      }
    } catch {
      continue;
    }
  }

  return null;
}

/**
 * Get version files for a detected repo type
 * @param {Object} repoConfig - Config from detectRepoType()
 * @returns {string[]} Array of version file paths
 */
function getVersionFiles(repoConfig) {
  return repoConfig.versionFiles.map((file) => path.join(repoConfig.root, file));
}

/**
 * Validate that repo structure is correct
 * @param {Object} repoConfig
 * @returns {boolean}
 */
function isValidRepoStructure(repoConfig) {
  try {
    // All version files must be readable
    for (const versionFile of repoConfig.versionFiles) {
      const filePath = path.join(repoConfig.root, versionFile);
      if (!fs.existsSync(filePath)) {
        return false;
      }
      const stats = fs.statSync(filePath);
      if (!stats.isFile()) {
        return false;
      }
    }

    // Main file (if present) must be readable
    if (repoConfig.mainFile && !fs.existsSync(repoConfig.mainFile)) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Get main file for repo (plugin file or style.css)
 * @param {Object} repoConfig
 * @returns {string|null}
 */
function getMainFile(repoConfig) {
  return repoConfig.mainFile || null;
}

module.exports = {
  detectRepoType,
  detectControlPlane,
  detectWordPressPlugin,
  detectWordPressTheme,
  findPluginFile,
  getVersionFiles,
  isValidRepoStructure,
  getMainFile,
};
