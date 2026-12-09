/**
 * Repository Type Detector
 * Identifies repository type (control-plane, plugin, theme) and structure
 */

const fs = require('fs');
const path = require('path');
const { headerFieldRe, readHeaderBytes } = require('./headerPatterns.cjs');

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
 * @returns {Object} Detected repo type with configuration
 * @throws {Error} If repo type cannot be determined
 */
function detectRepoType(repoRoot = process.cwd()) {
  // Prefer WordPress theme/plugin detection before control-plane to avoid
  // .github + VERSION + package.json repos being misclassified (GIT-3060).
  const themeConfig = detectWordPressTheme(repoRoot);
  if (themeConfig) return themeConfig;

  const pluginConfig = detectWordPressPlugin(repoRoot);
  if (pluginConfig) return pluginConfig;

  const controlPlaneConfig = detectControlPlane(repoRoot);
  if (controlPlaneConfig) return controlPlaneConfig;

  throw new Error(
    `Unable to detect repository type at ${repoRoot}. ` +
      'Expected WordPress theme, WordPress plugin, or control-plane (.github).'
  );
}

/**
 * Detect if repo is a control plane (.github repository)
 * @param {string} repoRoot
 * @returns {Object|null}
 */
function detectControlPlane(repoRoot) {
  const gitHubDir = path.join(repoRoot, '.github');
  const versionFile = path.join(repoRoot, 'VERSION');
  const packageJsonFile = path.join(repoRoot, 'package.json');

  if (!fs.existsSync(gitHubDir)) return null;

  // Validate required files exist
  if (!fs.existsSync(versionFile) || !fs.existsSync(packageJsonFile)) {
    return null;
  }

  return {
    type: 'control-plane',
    root: repoRoot,
    versionFiles: ['VERSION', 'package.json'],
    mainFile: null,
    readmeFile: null,
    workspace: '.github',
  };
}

/**
 * Detect if repo is a WordPress plugin
 * @param {string} repoRoot
 * @returns {Object|null}
 */
function detectWordPressPlugin(repoRoot) {
  const versionFile = path.join(repoRoot, 'VERSION');
  const readmeFile = path.join(repoRoot, 'readme.txt');
  const packageJsonFile = path.join(repoRoot, 'package.json');

  // Look for plugin file (*.php with plugin header)
  const pluginFile = findPluginFile(repoRoot);
  if (!pluginFile) return null;

  const versionFiles = [];
  if (fs.existsSync(versionFile)) {
    versionFiles.push('VERSION');
  }

  // Add plugin file
  versionFiles.push(path.basename(pluginFile));

  if (fs.existsSync(packageJsonFile)) {
    versionFiles.push('package.json');
  }

  if (isFile(readmeFile)) {
    versionFiles.push('readme.txt');
  }

  return {
    type: 'plugin',
    root: repoRoot,
    versionFiles,
    mainFile: pluginFile,
    readmeFile: isFile(readmeFile) ? readmeFile : null,
    workspace: null,
  };
}

/**
 * Detect if repo is a WordPress theme
 * @param {string} repoRoot
 * @returns {Object|null}
 */
function detectWordPressTheme(repoRoot) {
  const versionFile = path.join(repoRoot, 'VERSION');
  const styleFile = path.join(repoRoot, 'style.css');

  // Must have style.css (Theme Name checked by presence + later validation; keep simple)
  if (!fs.existsSync(styleFile)) {
    return null;
  }
  // Optionally validate Theme Name header exists
  try {
    // WordPress limits the read by bytes, so cut the Buffer before decoding.
    const css = readHeaderBytes(styleFile).toString('utf8');
    if (!headerName(css, 'Theme Name')) {
      return null;
    }
  } catch {
    return null;
  }

  const versionFiles = ['style.css'];
  if (fs.existsSync(versionFile)) {
    versionFiles.unshift('VERSION');
  }

  const packageJsonFile = path.join(repoRoot, 'package.json');
  if (fs.existsSync(packageJsonFile)) {
    versionFiles.push('package.json');
  }

  const readmeFile = path.join(repoRoot, 'readme.txt');
  if (isFile(readmeFile)) {
    versionFiles.push('readme.txt');
  }

  return {
    type: 'theme',
    root: repoRoot,
    versionFiles,
    mainFile: styleFile,
    readmeFile: isFile(readmeFile) ? readmeFile : null,
    workspace: null,
  };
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
