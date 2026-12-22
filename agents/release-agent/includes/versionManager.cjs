/**
 * Version Manager
 * Detects, validates, and bumps version files across all repo types
 */

const fs = require('fs');
const path = require('path');
const parser = require('php-parser');

const phpEngine = new parser.Engine({
  parser: { suppressErrors: true },
  ast: { withPositions: true },
});

const { HEADER_SCAN_BYTES, headerFieldRe, readHeaderBytes } = require('./headerPatterns.cjs');
const { assertWithinRepoRoot } = require('./repoRootContainment.cjs');

// Anchored to the start of a line so only the real header field matches, and the
// prefix (comment markers, indentation, WordPress's `@`) is captured so it is preserved on write.
const HEADER_VERSION_RE = headerFieldRe(
  'Version',
  '([^\\r\\n]*?)(?=[ \\t]*(?:\\?>|\\*\\/|\\r?\\n|\\r|$))'
);
// Version constants that describe something other than the plugin release.
const NON_PLUGIN_CONSTANT_RE = /(^|_)(DB|API|SCHEMA|MIN|MAX|PHP|WP|MYSQL|REST)(_|$)/;
const README_TAG_RE = /^([ \t]*Stable[ \t]+tag[ \t]*:[ \t]*)([^\r\n]*)/im;
/** A target's own instruction that names the version files coupled to the WordPress header. */
const COUPLED_DECLARATION_RE = /^[ \t>*#-]*Version files?[ \t]*:[ \t]*(.+)$/gim;

/**
 * Read the version files a target declares coupled to its WordPress version.
 * `.release-agent.json` (`versionFiles`) and a `Version files:` line in
 * AGENTS.md or CLAUDE.md are the instructions.
 * @param {string} repoRoot - Directory holding the declarations
 * @param {string} [boundaryRoot] - Repository root every declaration must stay inside
 * @returns {Set<string>} Declared file names
 */
function readCoupledVersionFiles(repoRoot, boundaryRoot = repoRoot) {
  const declared = new Set();
  const configFile = path.join(repoRoot, '.release-agent.json');
  if (fs.existsSync(configFile)) {
    // The declaration is read from the repository's own files, never through a symlink.
    assertWithinRepoRoot(boundaryRoot, configFile);
    let config;
    try {
      config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    } catch (error) {
      throw new Error(`${configFile}: ${error.message}`, { cause: error });
    }
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
      throw new Error(`${configFile}: expected a JSON object`);
    }
    // Only an absent property defaults: an explicit null is malformed, not "none".
    const versionFiles = config.versionFiles === undefined ? [] : config.versionFiles;
    if (!Array.isArray(versionFiles)) {
      throw new Error(`${configFile}: "versionFiles" must be an array of file names`);
    }
    for (const file of versionFiles) {
      const name = typeof file === 'string' ? file.trim() : '';
      if (!name) {
        throw new Error(`${configFile}: "versionFiles" entries must be non-empty strings`);
      }
      declared.add(name);
    }
  }
  for (const name of ['AGENTS.md', 'CLAUDE.md']) {
    const file = path.join(repoRoot, name);
    if (!fs.existsSync(file)) continue;
    assertWithinRepoRoot(boundaryRoot, file);
    // Every declaration counts: one line may name VERSION, another package.json.
    for (const match of fs.readFileSync(file, 'utf8').matchAll(COUPLED_DECLARATION_RE)) {
      for (const entry of match[1].split(/[,;]/)) {
        const trimmed = entry.trim().replace(/^`|`$/g, '');
        if (trimmed) declared.add(trimmed);
      }
    }
  }
  return declared;
}

/**
 * Return the value when it is valid SemVer, otherwise null
 * @param {string|null} value
 * @returns {string|null}
 */
function readValidOrNull(value) {
  return value && isValidSemVer(value) ? value : null;
}

/**
 * Raw (unvalidated) version from package.json, or null
 * @param {string} filePath
 * @returns {string|null}
 */
function readRawPackageJsonVersion(filePath) {
  try {
    const json = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (json.version === undefined) return null;
    // Non-strings are shown as found (for the error), but never accepted as a version.
    return typeof json.version === 'string' ? json.version : JSON.stringify(json.version);
  } catch {
    return null;
  }
}

/**
 * Raw (unvalidated) "Version:" value from a plugin or theme header
 * @param {string} filePath
 * @param {number} bytes - How much of the file to scan
 * @returns {string|null}
 */
function readRawHeaderVersion(filePath, bytes) {
  try {
    // WordPress limits the read by bytes, so cut the Buffer before decoding.
    const buffer = readHeaderBytes(filePath, bytes + 32);
    const content = buffer.subarray(0, bytes).toString('utf8');
    const match = content.match(HEADER_VERSION_RE);
    if (!match) return null;
    const end = match.index + match[0].length;
    const valueEnd = Buffer.byteLength(content.slice(0, end), 'utf8');
    const size = fs.statSync(filePath).size;
    let rest = buffer.subarray(valueEnd).toString('latin1');
    // Trailing spaces can run past the scanned window, and so can a closing
    // delimiter cut in half (`*` or `?` of `*/`/`?>`): read on before deciding
    // that the value is unterminated.
    if (/^[ \t]*(?:[*?])?$/.test(rest) && valueEnd + rest.length < size) {
      rest = fs.readFileSync(filePath).subarray(valueEnd).toString('latin1');
    }
    const terminated = /^[ \t]*(?:[\r\n]|\*\/|\?>)/.test(rest);
    // At EOF a complete value is followed by nothing but spaces; any other byte
    // continues it. Compare with the file's own size, not the buffer's.
    const atEof = valueEnd + rest.length >= size;
    if (!terminated && !(atEof && /^[ \t]*$/.test(rest))) return null;
    return match[2].trim();
  } catch {
    return null;
  }
}

/**
 * Raw (unvalidated) "Stable tag:" value from readme.txt
 * @param {string} filePath
 * @returns {string|null}
 */
function readRawReadmeStableTag(filePath) {
  try {
    const match = readmeMetadata(fs.readFileSync(filePath, 'utf8')).match(README_TAG_RE);
    return match ? match[2].trim() : null;
  } catch {
    return null;
  }
}

/**
 * Whether the path is an existing regular file (a directory named readme.txt is not).
 * @param {string} filePath
 * @returns {boolean}
 */
function isRegularFile(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/**
 * The metadata part of a readme.txt, before the first `== Section ==` heading.
 * @param {string} content
 * @returns {string}
 */
function readmeMetadata(content) {
  const section = content.search(/^==[^=]/m);
  return section === -1 ? content : content.slice(0, section);
}

/**
 * Detect all version files in the repository
 * @param {Object} repoConfig - Config from repoDetector
 * @returns {Object} Map of detected version files with current versions
 */
function detectAllVersionFiles(repoConfig) {
  const detected = {};
  const root = repoConfig.root;
  // A nested component keeps its declarations and coupled files beside itself.
  const versionRoot = repoConfig.componentRoot || root;
  const withRaw = (entry, raw) => ({ ...entry, raw });
  const isWordPress = repoConfig.type === 'plugin' || repoConfig.type === 'theme';
  // VERSION and package.json take part only when the target declares them coupled.
  const coupled = isWordPress ? readCoupledVersionFiles(versionRoot, root) : null;

  // Check VERSION file (control plane always; WordPress only when declared)
  const versionFile = path.join(versionRoot, 'VERSION');
  if (fs.existsSync(versionFile) && (!isWordPress || coupled.has('VERSION'))) {
    assertWithinRepoRoot(root, versionFile);
    detected.VERSION = withRaw(
      {
        path: 'VERSION',
        fullPath: versionFile,
        current: readValidOrNull(readVersionFile(versionFile)),
      },
      readVersionFile(versionFile)
    );
  } else if (isWordPress && coupled.has('VERSION')) {
    // A file the target declares coupled must exist: skipping it would release without it.
    detected.VERSION = withRaw(
      {
        path: 'VERSION',
        fullPath: versionFile,
        current: null,
        problem: 'declared as coupled, but the file is missing',
      },
      null
    );
  }

  // Check package.json (control plane always; WordPress only when declared)
  const packageJsonFile = path.join(versionRoot, 'package.json');
  if (fs.existsSync(packageJsonFile) && (!isWordPress || coupled.has('package.json'))) {
    assertWithinRepoRoot(root, packageJsonFile);
    const rawPkg = readRawPackageJsonVersion(packageJsonFile);
    detected.packageJson = withRaw(
      { path: 'package.json', fullPath: packageJsonFile, current: readValidOrNull(rawPkg) },
      rawPkg
    );
  } else if (isWordPress && coupled.has('package.json')) {
    detected.packageJson = withRaw(
      {
        path: 'package.json',
        fullPath: packageJsonFile,
        current: null,
        problem: 'declared as coupled, but the file is missing',
      },
      null
    );
  }

  // Check plugin file (for plugins)
  if (repoConfig.type === 'plugin' && repoConfig.mainFile) {
    assertWithinRepoRoot(root, repoConfig.mainFile);
    const pluginName = path.basename(repoConfig.mainFile);
    const problem = diagnoseHeaderVersion(repoConfig.mainFile);
    const rawPlugin = problem ? null : readRawHeaderVersion(repoConfig.mainFile, HEADER_SCAN_BYTES);
    detected.plugin = withRaw(
      {
        path: pluginName,
        fullPath: repoConfig.mainFile,
        current: readValidOrNull(rawPlugin),
        problem,
      },
      rawPlugin
    );
  }

  // Check theme style.css (for themes)
  if (repoConfig.type === 'theme' && repoConfig.mainFile) {
    assertWithinRepoRoot(root, repoConfig.mainFile);
    const problem = diagnoseHeaderVersion(repoConfig.mainFile);
    const rawTheme = problem ? null : readRawHeaderVersion(repoConfig.mainFile, HEADER_SCAN_BYTES);
    detected.theme = withRaw(
      {
        path: 'style.css',
        fullPath: repoConfig.mainFile,
        current: readValidOrNull(rawTheme),
        problem,
      },
      rawTheme
    );
  }

  // readme.txt participates only when it declares a Stable tag, and then it must
  // be a version: a non-version tag such as "trunk" is a blocker. A readme without
  // the field is not a version file (themes ship ordinary readmes).
  if (repoConfig.readmeFile && isRegularFile(repoConfig.readmeFile)) {
    assertWithinRepoRoot(root, repoConfig.readmeFile);
    const rawReadme = readRawReadmeStableTag(repoConfig.readmeFile);
    if (rawReadme !== null) {
      detected.readme = withRaw(
        {
          path: 'readme.txt',
          fullPath: repoConfig.readmeFile,
          current: readValidOrNull(rawReadme),
        },
        rawReadme
      );
    }
  }

  return detected;
}

/** All Version header matches in a text, including duplicates. */
function headerVersionMatches(content) {
  const re = new RegExp(headerFieldRe('Version', '([^\\r\\n]*)').source, 'gi');
  return [...content.matchAll(re)];
}

/**
 * Explain a plugin or theme header that cannot be used, or null when it can.
 * Distinguishes duplicate headers from a header after WordPress's 8 KB window.
 * @param {string} filePath
 * @returns {string|null}
 */
function diagnoseHeaderVersion(filePath) {
  const window = readHeaderBytes(filePath, HEADER_SCAN_BYTES).toString('utf8');
  const inWindow = headerVersionMatches(window).length;
  if (inWindow > 1) return `${inWindow} Version headers found; keep exactly one`;
  if (inWindow === 1) return null;

  let whole;
  try {
    whole = fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
  if (headerVersionMatches(whole).length > 0) {
    return `Version header is after the ${HEADER_SCAN_BYTES}-byte window WordPress reads`;
  }
  return null;
}

/**
 * Validate that all detected versions are consistent
 * @param {Object} versionMap - Map from detectAllVersionFiles()
 * @returns {Object} { isConsistent: boolean, mismatches: [...] }
 */
function validateVersionConsistency(versionMap) {
  const entries = Object.values(versionMap);

  if (entries.length === 0) {
    return {
      isConsistent: false,
      mismatches: ['No version files detected'],
    };
  }

  const problems = entries.filter((info) => !info.current).map(describeVersionProblem);
  const valid = entries.filter((info) => info.current);
  const baseVersion = valid.length > 0 ? valid[0].current : null;
  const baseIdentity = baseVersion === null ? null : versionIdentity(baseVersion);
  const mismatches = [
    ...problems,
    ...valid
      .filter((info) => versionIdentity(info.current) !== baseIdentity)
      .map((info) => `${info.path}: ${info.current} (expected ${baseVersion})`),
  ];

  return {
    isConsistent: mismatches.length === 0,
    mismatches,
    baseVersion,
  };
}

const VERSION_HINTS = {
  VERSION: 'put a single version such as 1.2.3 on the first line',
  'package.json': 'set "version" to MAJOR.MINOR.PATCH, e.g. "version": "1.2.3"',
  'readme.txt': 'set "Stable tag: MAJOR.MINOR.PATCH" in the header',
  'style.css': 'set "Version: MAJOR.MINOR.PATCH" in the theme header comment',
};

/**
 * Explain why a version file cannot be used, naming the file, the value found
 * and the expected format.
 * @param {Object} info - Entry from detectAllVersionFiles()
 * @returns {string}
 */
function describeVersionProblem(info) {
  if (info.problem) return `${info.path}: ${info.problem}`;
  const hint =
    VERSION_HINTS[info.path] || 'set "Version: MAJOR.MINOR.PATCH" in the plugin header comment';
  if (info.raw === null || info.raw === undefined) {
    return `${info.path}: no version found — expected MAJOR.MINOR.PATCH (SemVer); ${hint}`;
  }
  return `${info.path}: "${info.raw}" is not valid SemVer — expected MAJOR.MINOR.PATCH, e.g. 1.2.3; ${hint}`;
}

/**
 * Version without build metadata: it does not affect comparison (SemVer 2.0.0 section 10).
 * @param {string} version
 * @returns {string}
 */
function versionIdentity(version) {
  // Build metadata does not affect comparison (SemVer 2.0.0 section 10).
  return String(version).split('+')[0];
}

/**
 * Validate new version format (SemVer)
 * @param {string} version
 * @returns {boolean}
 */
function isValidSemVer(version) {
  if (typeof version !== 'string') return false;
  // Official SemVer 2.0.0 expression (https://semver.org): no leading zeros, no empty identifiers.
  const semverRegex =
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;
  return semverRegex.test(version);
}

/**
 * Bump version based on scope
 * @param {string} currentVersion
 * @param {string} scope - 'major', 'minor', or 'patch'
 * @returns {string} New version
 * @throws {Error} If scope is invalid
 */
function bumpVersion(currentVersion, scope = 'patch') {
  if (!['major', 'minor', 'patch'].includes(scope)) {
    throw new Error(`Invalid scope: ${scope}. Use 'major', 'minor', or 'patch'.`);
  }

  const parts = currentVersion.split('.');
  const major = BigInt(parts[0]);
  const minor = BigInt(parts[1]);
  const patch = BigInt((parts[2] ?? '0').match(/^\d+/)[0]);

  if (scope === 'major') {
    return `${major + 1n}.0.0`;
  }
  if (scope === 'minor') {
    return `${major}.${minor + 1n}.0`;
  }
  return `${major}.${minor}.${patch + 1n}`;
}

/**
 * Calculate next version from current
 * @param {string} currentVersion
 * @param {string} scope - 'major', 'minor', or 'patch'
 * @returns {string} New version
 */
function getNextVersion(currentVersion, scope = 'patch') {
  return bumpVersion(currentVersion, scope);
}

/**
 * Apply version bump to all version files
 * @param {Object} versionMap - Map from detectAllVersionFiles()
 * @param {string} newVersion
 * @returns {Object} { updated, failed, success, unchanged?, restored? }
 */
function applyVersionBump(versionMap, newVersion) {
  if (!isValidSemVer(newVersion)) {
    return {
      updated: [],
      failed: [`Invalid SemVer format: ${newVersion}`],
      success: false,
    };
  }

  // A field whose value cannot be used is reported before anything is written.
  const problems = Object.values(versionMap)
    .filter((info) => info.problem || !info.current)
    .map(describeVersionProblem);
  if (problems.length > 0) {
    return { updated: [], failed: problems, success: false };
  }

  // Re-read every target: an external edit since detection must not be overwritten.
  const readers = {
    VERSION: readVersionFile,
    packageJson: readVersionFromPackageJson,
    plugin: readVersionFromPluginFile,
    theme: readVersionFromThemeFile,
    readme: readVersionFromReadme,
  };
  const entries = Object.entries(versionMap).filter(([key]) => readers[key]);
  const currentValues = new Map(entries.map(([key, info]) => [key, readers[key](info.fullPath)]));

  // A completed bump also has the owned plugin version constant at newVersion.
  const pluginConstantComplete = () => {
    if (!versionMap.plugin || versionMap.plugin.current === null) return true;
    let target;
    try {
      target = findPluginVersionConstant(versionMap.plugin.fullPath, versionMap.plugin.current);
    } catch {
      // The preflight below reports an unusable constant.
      return false;
    }
    if (!target) return true;
    const content = fs.readFileSync(versionMap.plugin.fullPath, 'utf8');
    const matches = versionConstantMatches(content).filter((m) => m.identity === target);
    return matches.length > 0 && matches.every((m) => m.value === newVersion);
  };

  // Repeating the same request changes nothing.
  if (
    entries.length > 0 &&
    entries.every(([key]) => currentValues.get(key) === newVersion) &&
    pluginConstantComplete()
  ) {
    return {
      updated: [],
      unchanged: entries.map(([, info]) => info.path),
      failed: [],
      success: true,
    };
  }

  for (const [key, info] of entries) {
    const now = currentValues.get(key);
    if (now !== info.current) {
      return {
        updated: [],
        failed: [
          `${info.path}: changed since it was read (${info.current} -> ${now ?? 'unreadable'}); re-run the release`,
        ],
        success: false,
      };
    }
  }

  // Pre-flight: resolve anything that can be ambiguous before a single file is written,
  // so a refusal never leaves a half-bumped working tree.
  if (versionMap.plugin) {
    try {
      findPluginVersionConstant(versionMap.plugin.fullPath, versionMap.plugin.current);
    } catch (error) {
      return { updated: [], failed: [error.message], success: false };
    }
  }
  for (const key of ['plugin', 'theme']) {
    const info = versionMap[key];
    if (!info) continue;
    try {
      // Compose every edit this file will receive, so the header check sees the final bytes.
      let content = fs.readFileSync(info.fullPath, 'utf8');
      if (key === 'plugin') {
        const target = findPluginVersionConstant(info.fullPath, info.current);
        if (target) {
          const matches = versionConstantMatches(content)
            .filter((m) => m.identity === target)
            .sort((a, b) => b.start - a.start);
          for (const m of matches) {
            content = `${content.slice(0, m.start)}${newVersion}${content.slice(m.end)}`;
          }
        }
      }
      assertHeaderFits(
        content.replace(HEADER_VERSION_RE, (m, prefix) => `${prefix}${newVersion}`),
        info.fullPath
      );
    } catch (error) {
      return { updated: [], failed: [error.message], success: false };
    }
  }

  const writers = {
    VERSION: (info, version) => writeVersionFile(info.fullPath, version),
    packageJson: (info, version) => writeVersionToPackageJson(info.fullPath, version),
    plugin: (info, version) => {
      // Same order as the preflight composition: constants first, then the header.
      writeVersionConstantsInFile(info.fullPath, version, info.current);
      writeVersionToPluginFile(info.fullPath, version);
    },
    theme: (info, version) => writeVersionToThemeFile(info.fullPath, version),
    readme: (info, version) => writeVersionToReadme(info.fullPath, version),
  };

  // Keep the original bytes so a failed write restores every changed file.
  const originals = new Map(
    entries.map(([, info]) => [info.fullPath, fs.readFileSync(info.fullPath)])
  );

  const updated = [];
  const written = [];

  for (const [key, info] of entries) {
    try {
      writers[key](info, newVersion);
      updated.push(info.path);
      written.push(info);
    } catch (error) {
      const failed = [`${info.path}: ${error.message}`];
      const restored = [];
      // The failed file may be partially written, so restore it as well.
      for (const target of [...written, info]) {
        try {
          fs.writeFileSync(target.fullPath, originals.get(target.fullPath));
          restored.push(target.path);
        } catch (restoreError) {
          failed.push(`${target.path}: restore failed: ${restoreError.message}`);
        }
      }
      return { updated: [], restored, failed, success: false };
    }
  }

  return {
    updated,
    failed: [],
    success: true,
  };
}

/**
 * Read version from plain VERSION file
 * @param {string} filePath
 * @returns {string|null}
 */
function readVersionFile(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8').trim();
  } catch {
    return null;
  }
}

/**
 * Write version to plain VERSION file
 * @param {string} filePath
 * @param {string} version
 */
function writeVersionFile(filePath, version) {
  fs.writeFileSync(filePath, version + '\n', 'utf8');
}

/**
 * Read version from package.json
 * @param {string} filePath
 * @returns {string|null}
 */
function readVersionFromPackageJson(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    const json = JSON.parse(content);
    return json.version || null;
  } catch {
    return null;
  }
}

/**
 * Locate the string value of the top-level "version" key in JSON text.
 * Tracks object/array depth and string state, so nested "version" keys are ignored.
 * @param {string} raw - JSON text
 * @returns {{start: number, end: number}|null} Span of the quoted value
 */
function findTopLevelVersionSpan(raw) {
  let depth = 0;
  let i = 0;
  let found = null;
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < raw.length && raw[j] !== '"') j += raw[j] === '\\' ? 2 : 1;
      let key = raw.slice(i + 1, j);
      try {
        key = JSON.parse(`"${key}"`);
      } catch {
        /* keep the raw key */
      }
      const after = raw.slice(j + 1).match(/^\s*:\s*"/);
      if (depth === 1 && key === 'version' && after) {
        const start = j + 1 + after[0].length - 1;
        let k = start + 1;
        while (k < raw.length && raw[k] !== '"') k += raw[k] === '\\' ? 2 : 1;
        // JSON.parse keeps the last duplicate key, so the writer must too.
        found = { start, end: k + 1 };
      }
      i = j + 1;
      continue;
    }
    if (ch === '{' || ch === '[') depth += 1;
    else if (ch === '}' || ch === ']') depth -= 1;
    i += 1;
  }
  return found;
}

/**
 * Write version to package.json by replacing only the top-level "version" value,
 * so indentation, EOL, key order and the rest of the file stay byte-identical.
 * @param {string} filePath
 * @param {string} version
 * @throws {Error} If the file has no top-level string "version" field
 */
function writeVersionToPackageJson(filePath, version) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const span = findTopLevelVersionSpan(raw);
  if (!span) {
    throw new Error(
      'package.json has no top-level "version" string — add "version": "MAJOR.MINOR.PATCH" and re-run'
    );
  }
  fs.writeFileSync(
    filePath,
    `${raw.slice(0, span.start)}"${version}"${raw.slice(span.end)}`,
    'utf8'
  );
}

/**
 * Read version from WordPress plugin file
 * Looks for "Version: X.Y.Z" in plugin header
 * @param {string} filePath
 * @returns {string|null}
 */
function readVersionFromPluginFile(filePath) {
  try {
    const raw = readRawHeaderVersion(filePath, HEADER_SCAN_BYTES);
    return raw && isValidSemVer(raw) ? raw : null;
  } catch {
    return null;
  }
}

/**
 * Write version to WordPress plugin file
 * Updates "Version: X.Y.Z" line in plugin header
 * @param {string} filePath
 * @param {string} version
 */
function writeVersionToPluginFile(filePath, version) {
  const content = fs.readFileSync(filePath, 'utf8');
  const updated = content.replace(HEADER_VERSION_RE, (m, prefix) => `${prefix}${version}`);
  assertHeaderFits(updated, filePath);
  fs.writeFileSync(filePath, updated, 'utf8');
}

/**
 * Refuse a header that would end beyond the bytes WordPress reads.
 * @param {string} content
 * @param {string} filePath
 * @throws {Error} If the Version header ends after HEADER_SCAN_BYTES
 */
function assertHeaderFits(content, filePath) {
  const match = content.match(HEADER_VERSION_RE);
  if (!match) return;
  const end = Buffer.byteLength(content.slice(0, match.index + match[0].length), 'utf8');
  // The value itself must be inside the window WordPress reads.
  if (end > HEADER_SCAN_BYTES) {
    throw new Error(
      `${path.basename(filePath)}: the Version header value ends at byte ${end}, beyond the ${HEADER_SCAN_BYTES}-byte window WordPress reads; shorten the header comment`
    );
  }
  const terminator = content
    .slice(match.index + match[0].length)
    .match(/^[ \t]*(?:\r\n|\n|\r|\*\/|\?>)/);
  // A line ending beyond the window is harmless: WordPress captures the line
  // and trims it, and the reader accepts the same header.
  const lineEnding = terminator && /^[ \t]*(?:\r\n|\n|\r)$/.test(terminator[0]);
  // Only a two-byte delimiter split by the window is dangerous: if its first
  // byte is beyond the window, WordPress never sees any of it.
  const delimiterStart = terminator ? end + terminator[0].indexOf(terminator[0].trim()) : end;
  const splitTerminator =
    terminator &&
    !lineEnding &&
    delimiterStart < HEADER_SCAN_BYTES &&
    delimiterStart + 2 > HEADER_SCAN_BYTES;
  if (splitTerminator) {
    throw new Error(
      `${path.basename(filePath)}: the Version header's closing '${terminator[0].trim()}' would be split by the ${HEADER_SCAN_BYTES}-byte window WordPress reads; shorten the header comment`
    );
  }
}

/**
 * Read version from WordPress theme CSS file
 * Looks for "Version: X.Y.Z" in CSS header comment
 * @param {string} filePath
 * @returns {string|null}
 */
function readVersionFromThemeFile(filePath) {
  try {
    const raw = readRawHeaderVersion(filePath, HEADER_SCAN_BYTES);
    return raw && isValidSemVer(raw) ? raw : null;
  } catch {
    return null;
  }
}

/**
 * Write version to WordPress theme CSS file
 * @param {string} filePath
 * @param {string} version
 */
function writeVersionToThemeFile(filePath, version) {
  const content = fs.readFileSync(filePath, 'utf8');
  const updated = content.replace(HEADER_VERSION_RE, (m, prefix) => `${prefix}${version}`);
  assertHeaderFits(updated, filePath);
  fs.writeFileSync(filePath, updated, 'utf8');
}

/**
 * Contents of a quoted string literal, with the span between its quotes.
 * @param {Object} node
 * @returns {{value: string, start: number, end: number}|null}
 */
function stringLiteral(node) {
  if (!node || node.kind !== 'string' || !node.loc) return null;
  const source = String(node.raw ?? '');
  // Only plain quoted literals (optionally b-prefixed); heredocs and encapsed strings are skipped.
  if (!/^[bB]?['"]/.test(source)) return null;
  const open = source.search(/['"]/);
  const close = source.lastIndexOf(source[open]);
  if (close <= open) return null;
  return {
    value: node.value,
    start: node.loc.start.offset + open + 1,
    end: node.loc.start.offset + close,
  };
}

/**
 * Whether a node declares the function define().
 * @param {Object} node
 * @returns {boolean}
 */
function isDefineFunction(node) {
  return (
    node?.kind === 'function' &&
    String(node.name?.name ?? node.name ?? '').toLowerCase() === 'define'
  );
}

/**
 * Version-constant declarations in code: define() calls and const statements.
 * The parser ignores comments, strings, heredocs, backticks and inline HTML.
 * @param {string} content - PHP source
 * @returns {Array<{name: string, identity: string, value: string|null, index: number, start: number, end: number}>}
 */
function versionConstantMatches(content) {
  let ast;
  try {
    ast = phpEngine.parseCode(content, 'version-constant.php');
  } catch {
    return [];
  }
  const matches = [];
  // Scope is the namespace block itself: two blocks with the same name do not share imports.
  // Imports bind from their declaration onward (PHP compiles in order): a call
  // before a `use` still resolves as it did before it. Entries: { alias,
  // offset, builtin } - builtin is true when the import names the global define.
  const defineImports = new Map();
  const importsFor = (scope) => {
    if (!defineImports.has(scope)) defineImports.set(scope, []);
    return defineImports.get(scope);
  };
  const localDefine = new Set();
  const collectImports = (node, scope = null) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) collectImports(child, scope);
      return;
    }
    if (node.kind === 'namespace') {
      for (const child of node.children ?? []) {
        // Only an unconditional (top-level) declaration shadows the built-in.
        if (isDefineFunction(child)) localDefine.add(node);
        collectImports(child, node);
      }
      return;
    }
    if (node.kind === 'usegroup') {
      const group = String(node.name ?? '');
      for (const item of node.items ?? node.children ?? []) {
        // The type can sit on the group (`use function A\{b};`) or on the item
        // (`use A\{function b};`): php-parser keeps them apart, PHP does not.
        if ((item.type ?? node.type) !== 'function') continue;
        const imported = group ? `${group}\\${item.name}` : String(item.name ?? '');
        // With no alias PHP imports the last segment (`use function Foo\define;` is
        // a local `define`), and php-parser puts the whole `Foo\define` in name:
        // PHP binds the final segment.
        const alias = item.alias
          ? String(item.alias.name ?? item.alias).toLowerCase()
          : String(item.name ?? '')
              .split('\\')
              .pop()
              .toLowerCase();
        if (!alias) continue;
        // A leading separator is spelling, not identity: `use function \define;`
        // imports the global define. `Foo\define` stays a different function.
        const target = imported.replace(/^\\+/, '').toLowerCase();
        if (target === 'define' || alias === 'define') {
          importsFor(scope).push({
            alias,
            offset: node.loc?.start?.offset ?? 0,
            builtin: target === 'define',
          });
        }
      }
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === 'loc' || key === 'leadingComments' || key === 'trailingComments') continue;
      collectImports(value, scope);
    }
  };
  collectImports(ast);
  for (const child of ast.children ?? []) if (isDefineFunction(child)) localDefine.add(null);
  const push = (name, literal, index, scope = null) => {
    if (!name || !String(name).endsWith('_VERSION')) return;
    const namespace = scope ? String(scope.name ?? '') : '';
    matches.push({
      name,
      identity: namespace ? `${namespace}\\${name}` : name,
      value: literal ? literal.value : null,
      index,
      start: literal ? literal.start : index,
      end: literal ? literal.end : index,
    });
  };
  const visit = (node, scope) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child, scope);
      return;
    }
    if (node.kind === 'namespace') {
      for (const child of node.children ?? []) visit(child, node);
      return;
    }
    if (node.kind === 'call' && node.what?.kind === 'name') {
      const rawName = String(node.what.name);
      // php-parser: fqn = fully qualified, uqn = unqualified, rn = namespace\X.
      // A relative name resolves in the current namespace, never through an
      // import, and is not the built-in define.
      const relative = node.what.resolution === 'rn';
      // In the global namespace (including an anonymous `namespace { ... }`
      // block) `namespace\X` is the global X; in a named namespace it is not.
      const relativeGlobal = relative && !String(scope?.name ?? '');
      const qualified = rawName.startsWith('\\') || node.what.resolution === 'fqn';
      const callName = rawName.replace(/^\\+/, '').toLowerCase();
      // The last import of this name before the call decides what it means.
      const callOffset = node.loc?.start?.offset ?? 0;
      let binding = null;
      for (const entry of importsFor(scope)) {
        if (
          entry.alias === callName &&
          entry.offset <= callOffset &&
          (!binding || entry.offset >= binding.offset)
        ) {
          binding = entry;
        }
      }
      // Imported aliases never apply to a fully qualified or relative call.
      const isDefine =
        relative && !relativeGlobal
          ? false
          : // In the global namespace `namespace\X` bypasses the import table.
            relativeGlobal
            ? callName === 'define'
            : qualified
              ? callName === 'define'
              : binding
                ? binding.builtin
                : callName === 'define';
      const shadowed =
        !qualified &&
        (!relative || relativeGlobal) &&
        callName === 'define' &&
        localDefine.has(scope);
      if (isDefine && !shadowed) {
        const args = node.arguments ?? [];
        const named = (key) =>
          args.find((a) => a.kind === 'namedargument' && a.name === key)?.value;
        const positional = args.filter((a) => a.kind !== 'namedargument');
        const nameNode = named('constant_name') ?? positional[0];
        const name = nameNode?.kind === 'string' ? nameNode.value : null;
        if (name) push(name, stringLiteral(named('value') ?? positional[1]), node.loc.start.offset);
      }
    }
    if (node.kind === 'constantstatement') {
      for (const constant of node.constants ?? []) {
        push(
          constant.name?.name,
          stringLiteral(constant.value),
          constant.loc?.start.offset ?? 0,
          scope
        );
      }
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === 'loc' || key === 'leadingComments' || key === 'trailingComments') continue;
      visit(value, scope);
    }
  };
  visit(ast, null);
  return matches;
}

/**
 * Decide which `define('NAME_VERSION', '<previousVersion>')` constant belongs to the plugin.
 *
 * A constant qualifies when it ends in _VERSION, holds the previous version, is not a
 * DB/API/schema/PHP-style constant, and its name is built from the plugin file name: every
 * `_` segment must be a prefix of the matching file-name segment (kwv-enhancements.php ->
 * KWV_ENH_VERSION). Bundled-library constants therefore never match. Two or more matches, or
 * qualifying constants none of which match the file name, throw so nothing is guessed.
 * @param {string} filePath - Plugin main file
 * @param {string|null} previousVersion
 * @returns {string|null} Constant name, or null when the plugin declares none
 * @throws {Error} If the owner cannot be determined
 */
function findPluginVersionConstant(filePath, previousVersion) {
  if (!previousVersion) return null;
  const content = fs.readFileSync(filePath, 'utf8');
  // A selected symlink and its target must identify the same plugin constant.
  const slugParts = path
    .basename(fs.realpathSync(filePath), '.php')
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  const collapsedSlug = slugParts.join('');
  const isOwnedName = (name, exactOnly = false) => {
    const parts = name
      .replace(/_VERSION$/, '')
      .split('_')
      .filter(Boolean);
    if (parts.length === 0) return false;
    // my-plugin.php -> MYPLUGIN_VERSION (whole file name run together)
    if (parts.join('') === collapsedSlug) return true;
    if (exactOnly)
      return parts.length === slugParts.length && parts.every((p, i) => slugParts[i] === p);
    // kwv-enhancements.php -> KWV_ENH_VERSION: one prefix per file-name segment, none left over,
    // so a constant for only part of the name (REDIS_VERSION in redis-cache.php) is not accepted.
    return (
      parts.length === slugParts.length && parts.every((part, i) => slugParts[i].startsWith(part))
    );
  };

  // A constant named after the plugin file is the plugin's own even when its name contains a word
  // the exclusion list reserves (wp-example.php -> WP_EXAMPLE_VERSION). Ownership is resolved first;
  // the exclusions only drop other WordPress requirement constants.
  const all = versionConstantMatches(content);
  const short = (identity) => identity.slice(identity.lastIndexOf('\\') + 1);

  // An owned constant whose value is not a literal cannot be checked or bumped safely.
  const unresolved = all.filter((m) => m.value === null && isOwnedName(m.name));
  if (unresolved.length > 0) {
    throw new Error(
      `${path.basename(filePath)}: ${unresolved.map((m) => m.identity).join(', ')} is declared with a ` +
        'value that cannot be read as a literal version; set a literal version or bump it manually'
    );
  }

  // Resolve the plugin's own constant by name before looking at its value, so one left at
  // another version is repaired instead of treated as absent. A name that is only a prefix
  // match still respects the requirement exclusions (minimum-php.php -> MIN_PHP_VERSION).
  const ownedByName = [
    ...new Set(
      all
        .filter(
          (m) =>
            isOwnedName(m.name, true) ||
            (!NON_PLUGIN_CONSTANT_RE.test(m.name) && isOwnedName(m.name))
        )
        .map((m) => m.identity)
    ),
  ];
  if (ownedByName.length === 1) return ownedByName[0];
  if (ownedByName.length > 1) {
    const expected = `${slugParts.join('_')}_VERSION`;
    throw new Error(
      `${path.basename(filePath)}: cannot tell which of ${ownedByName.join(', ')} is the plugin version ` +
        `(it should be named after the plugin file, e.g. ${expected}). Rename the others and re-run`
    );
  }

  const candidates = [
    ...new Set(
      all
        .filter(
          (m) =>
            m.value === previousVersion &&
            (isOwnedName(m.name, true) || !NON_PLUGIN_CONSTANT_RE.test(m.name))
        )
        .map((m) => m.identity)
    ),
  ];
  if (candidates.length === 0) return null;

  const owned = candidates.filter((identity) => isOwnedName(short(identity)));
  if (owned.length === 1) return owned[0];
  const expected = `${slugParts.join('_')}_VERSION`;
  if (candidates.length === 1) {
    throw new Error(
      `${path.basename(filePath)}: ${candidates[0]} holds the previous version but is not named ` +
        `after the plugin file (expected ${expected}), so it is not updated. Rename it or bump it manually`
    );
  }
  throw new Error(
    `${path.basename(filePath)}: cannot tell which of ${(owned.length ? owned : candidates).join(', ')} is the plugin version ` +
      `(it should be named after the plugin file, e.g. ${expected}). Rename the others and re-run`
  );
}

/**
 * Update the plugin's own version constant (see findPluginVersionConstant).
 * Spacing and line endings are preserved.
 * @param {string} filePath
 * @param {string} version - New version
 * @param {string|null} previousVersion - Version being replaced
 * @returns {number} Number of constants updated (0 or 1)
 */
function writeVersionConstantsInFile(filePath, version, previousVersion) {
  const target = findPluginVersionConstant(filePath, previousVersion);
  if (!target) return 0;
  const content = fs.readFileSync(filePath, 'utf8');
  // Replace from the end so earlier offsets stay valid.
  const matches = versionConstantMatches(content)
    .filter((m) => m.identity === target)
    .sort((a, b) => b.start - a.start);
  let updated = content;
  for (const m of matches) {
    updated = `${updated.slice(0, m.start)}${version}${updated.slice(m.end)}`;
  }
  fs.writeFileSync(filePath, updated, 'utf8');
  return matches.length > 0 ? 1 : 0;
}

/**
 * Read version from WordPress plugin readme.txt
 * Looks for "Stable tag: X.Y.Z"
 * @param {string} filePath
 * @returns {string|null}
 */
function readVersionFromReadme(filePath) {
  try {
    const match = readmeMetadata(fs.readFileSync(filePath, 'utf8')).match(README_TAG_RE);
    if (!match) return null;
    const tag = match[2].trim();
    return isValidSemVer(tag) ? tag : null;
  } catch {
    return null;
  }
}

/**
 * Write version to WordPress plugin readme.txt
 * @param {string} filePath
 * @param {string} version
 */
function writeVersionToReadme(filePath, version) {
  const content = fs.readFileSync(filePath, 'utf8');
  const metadata = readmeMetadata(content);
  const match = metadata.match(README_TAG_RE);
  if (!match) {
    throw new Error('No Stable tag header found in readme.txt');
  }
  if (!isValidSemVer(match[2].trim())) {
    throw new Error(
      `Stable tag "${match[2].trim()}" is not a version; set a version such as ${version}`
    );
  }
  const updated =
    metadata.replace(README_TAG_RE, (m, prefix) => `${prefix}${version}`) +
    content.slice(metadata.length);
  fs.writeFileSync(filePath, updated, 'utf8');
}

/**
 * Get current version: the first valid version among VERSION, package.json,
 * the plugin header, the theme header and readme.txt. A theme or plugin does
 * not need a VERSION file.
 * @param {Object} versionMap
 * @returns {string|null}
 */
function getCurrentVersion(versionMap) {
  for (const key of ['VERSION', 'packageJson', 'plugin', 'theme', 'readme']) {
    if (versionMap[key] && versionMap[key].current) {
      return versionMap[key].current;
    }
  }
  return null;
}

module.exports = {
  detectAllVersionFiles,
  validateVersionConsistency,
  isValidSemVer,
  bumpVersion,
  getNextVersion,
  applyVersionBump,
  readVersionFile,
  writeVersionFile,
  readVersionFromPackageJson,
  writeVersionToPackageJson,
  readVersionFromPluginFile,
  writeVersionToPluginFile,
  readVersionFromThemeFile,
  writeVersionToThemeFile,
  readVersionFromReadme,
  writeVersionToReadme,
  getCurrentVersion,
  versionIdentity,
  describeVersionProblem,
  findPluginVersionConstant,
  writeVersionConstantsInFile,
};
