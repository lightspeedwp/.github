/**
 * Version Manager
 * Detects, validates, and bumps version files across all repo types
 */

const fs = require('fs');
const path = require('path');

const { HEADER_SCAN_BYTES, headerFieldRe, readHeaderBytes } = require('./headerPatterns.cjs');

// Anchored to the start of a line so only the real header field matches, and the
// prefix (comment markers, indentation, WordPress's `@`) is captured so it is preserved on write.
const HEADER_VERSION_RE = headerFieldRe(
  'Version',
  '([^\\r\\n]*?)(?=[ \\t]*(?:\\?>|\\*\\/|\\r?\\n|\\r|$))'
);
// Version constants that describe something other than the plugin release.
const NON_PLUGIN_CONSTANT_RE = /(^|_)(DB|API|SCHEMA|MIN|MAX|PHP|WP|MYSQL|REST)(_|$)/;
const README_TAG_RE = /^([ \t]*Stable[ \t]+tag[ \t]*:[ \t]*)([^\r\n]*)/im;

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
    const rest = buffer.subarray(valueEnd).toString('latin1');
    const terminated = /^[ \t]*(?:[\r\n]|\*\/|\?>)/.test(rest);
    // At end of file the value runs to EOF, so only a longer file can hide a continuation.
    if (!terminated && buffer.length >= bytes + 32) return null;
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
  const withRaw = (entry, raw) => ({ ...entry, raw });

  // Check VERSION file (all repo types)
  const versionFile = path.join(root, 'VERSION');
  if (fs.existsSync(versionFile)) {
    detected.VERSION = withRaw(
      {
        path: 'VERSION',
        fullPath: versionFile,
        current: readValidOrNull(readVersionFile(versionFile)),
      },
      readVersionFile(versionFile)
    );
  }

  // Check package.json
  const packageJsonFile = path.join(root, 'package.json');
  if (fs.existsSync(packageJsonFile)) {
    const rawPkg = readRawPackageJsonVersion(packageJsonFile);
    detected.packageJson = withRaw(
      { path: 'package.json', fullPath: packageJsonFile, current: readValidOrNull(rawPkg) },
      rawPkg
    );
  }

  // Check plugin file (for plugins)
  if (repoConfig.type === 'plugin' && repoConfig.mainFile) {
    const pluginName = path.basename(repoConfig.mainFile);
    const rawPlugin = readRawHeaderVersion(repoConfig.mainFile, HEADER_SCAN_BYTES);
    detected.plugin = withRaw(
      { path: pluginName, fullPath: repoConfig.mainFile, current: readValidOrNull(rawPlugin) },
      rawPlugin
    );
  }

  // Check theme style.css (for themes)
  if (repoConfig.type === 'theme' && repoConfig.mainFile) {
    const rawTheme = readRawHeaderVersion(repoConfig.mainFile, HEADER_SCAN_BYTES);
    detected.theme = withRaw(
      { path: 'style.css', fullPath: repoConfig.mainFile, current: readValidOrNull(rawTheme) },
      rawTheme
    );
  }

  // readme.txt is optional: only a valid SemVer "Stable tag" is bumped. A readme without one
  // (themes usually have none) or with a non-version tag such as "trunk" is left alone.
  if (repoConfig.readmeFile && fs.existsSync(repoConfig.readmeFile)) {
    const rawReadme = readRawReadmeStableTag(repoConfig.readmeFile);
    if (readValidOrNull(rawReadme)) {
      detected.readme = withRaw(
        { path: 'readme.txt', fullPath: repoConfig.readmeFile, current: rawReadme },
        rawReadme
      );
    }
  }

  return detected;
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
  const mismatches = [
    ...problems,
    ...valid
      .filter((info) => info.current !== baseVersion)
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
  const hint =
    VERSION_HINTS[info.path] || 'set "Version: MAJOR.MINOR.PATCH" in the plugin header comment';
  if (info.raw === null || info.raw === undefined || info.raw === '') {
    return `${info.path}: no version found — expected MAJOR.MINOR.PATCH (SemVer); ${hint}`;
  }
  return `${info.path}: "${info.raw}" is not valid SemVer — expected MAJOR.MINOR.PATCH, e.g. 1.2.3; ${hint}`;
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
 * @returns {Object} { updated: [...], failed: [...], success: boolean }
 */
function applyVersionBump(versionMap, newVersion) {
  if (!isValidSemVer(newVersion)) {
    return {
      updated: [],
      failed: [`Invalid SemVer format: ${newVersion}`],
      success: false,
    };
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
      const content = fs.readFileSync(info.fullPath, 'utf8');
      assertHeaderFits(
        content.replace(HEADER_VERSION_RE, (m, prefix) => `${prefix}${newVersion}`),
        info.fullPath
      );
    } catch (error) {
      return { updated: [], failed: [error.message], success: false };
    }
  }

  const updated = [];
  const failed = [];

  for (const [key, info] of Object.entries(versionMap)) {
    try {
      if (key === 'VERSION') {
        writeVersionFile(info.fullPath, newVersion);
      } else if (key === 'packageJson') {
        writeVersionToPackageJson(info.fullPath, newVersion);
      } else if (key === 'plugin') {
        writeVersionToPluginFile(info.fullPath, newVersion);
        writeVersionConstantsInFile(info.fullPath, newVersion, info.current);
      } else if (key === 'theme') {
        writeVersionToThemeFile(info.fullPath, newVersion);
      } else if (key === 'readme') {
        writeVersionToReadme(info.fullPath, newVersion);
      }
      updated.push(info.path);
    } catch (error) {
      failed.push(`${info.path}: ${error.message}`);
    }
  }

  return {
    updated,
    failed,
    success: failed.length === 0,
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
  const terminator = content
    .slice(match.index + match[0].length)
    .match(/^[ \t]*(?:[\r\n]|\*\/|\?>)/);
  const terminatorAt = terminator
    ? end + terminator[0].length - terminator[0].replace(/^[ \t]*/, '').length
    : Infinity;
  if (terminatorAt >= HEADER_SCAN_BYTES) {
    throw new Error(
      `${path.basename(filePath)}: the Version header would end at byte ${terminatorAt}, beyond the ${HEADER_SCAN_BYTES}-byte window WordPress reads; shorten the header comment`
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
 * Blank out PHP comments, quoted strings and heredoc/nowdoc bodies, keeping every
 * offset and newline in place, so a define() written in them is not mistaken for
 * code. Interpolated expressions inside a heredoc are not parsed.
 * @param {string} content
 * @returns {string}
 */
function maskPhpNonCode(content) {
  const out = content.split('');
  let state = /^\s*<\?/.test(content) ? 'code' : 'html';
  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    const next = content[i + 1];
    if (state === 'html') {
      if (ch === '<' && next === '?') {
        out[i] = out[i + 1] = ' ';
        state = 'code';
        i += 1;
      } else if (ch !== '\n') {
        out[i] = ' ';
      }
      continue;
    }
    if (state === 'code') {
      if (ch === '?' && next === '>') {
        // Leave the tag itself readable: it terminates a statement without a semicolon.
        state = 'html';
        i += 1;
        continue;
      }
      if (ch === '<' && next === '<' && content[i + 2] === '<') {
        const opener = content
          .slice(i)
          .match(/^<<<[ \t]*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1[ \t]*\r?\n/);
        if (opener) {
          const endMarker = new RegExp(`^[ \\t]*${opener[2]}(?![A-Za-z0-9_])`, 'm');
          const bodyStart = i + opener[0].length;
          const close = endMarker.exec(content.slice(bodyStart));
          const end = close ? bodyStart + close.index : content.length;
          for (let k = i; k < end; k++) if (content[k] !== '\n') out[k] = ' ';
          i = end - 1;
          continue;
        }
      }
      if (ch === '/' && next === '/') {
        state = 'line';
        out[i] = out[i + 1] = ' ';
        i += 1;
      } else if (ch === '#' && next !== '[') {
        state = 'line';
        out[i] = ' ';
      } else if (ch === '/' && next === '*') {
        state = 'block';
        out[i] = out[i + 1] = ' ';
        i += 1;
      } else if (ch === "'") {
        state = 'single';
        out[i] = ' ';
      } else if (ch === '`') {
        state = 'backtick';
        out[i] = ' ';
      } else if (ch === '"') {
        state = 'double';
        out[i] = ' ';
      }
    } else if (state === 'line') {
      if (ch === '\n' || ch === '\r') state = 'code';
      else if (ch === '?' && next === '>') {
        // A closing tag ends a // comment and leaves PHP mode; keep it visible as a terminator.
        state = 'html';
        i += 1;
      } else out[i] = ' ';
    } else if (state === 'block') {
      if (ch === '*' && next === '/') {
        out[i] = out[i + 1] = ' ';
        state = 'code';
        i += 1;
      } else if (ch !== '\n') {
        out[i] = ' ';
      }
    } else {
      if (state === 'double' && ch === '{' && next === '$') {
        let depth = 0;
        let k = i;
        let inner = null;
        do {
          const c = content[k];
          if (inner) {
            if (c === '\\') k += 1;
            else if (c === inner) inner = null;
          } else if (c === '"' || c === "'") inner = c;
          else if (c === '{') depth += 1;
          else if (c === '}') depth -= 1;
          k += 1;
        } while (k < content.length && depth > 0);
        for (let q = i; q < k; q++) if (content[q] !== '\n') out[q] = ' ';
        i = k - 1;
        continue;
      }
      const quote = state === 'single' ? "'" : state === 'backtick' ? '`' : '"';
      if (ch === '\\') {
        out[i] = ' ';
        if (i + 1 < content.length) {
          out[i + 1] = ' ';
          i += 1;
        }
      } else if (ch === quote) {
        state = 'code';
        out[i] = ' ';
      } else if (ch !== '\n') {
        out[i] = ' ';
      }
    }
  }
  return out.join('');
}

/**
 * Runtime value of a PHP string literal, for comparing a constant with the previous version.
 * Only double-quoted strings interpret escapes; single-quoted strings are returned as written.
 * @param {string} raw
 * @param {string} quote
 * @returns {string}
 */
function phpStringValue(raw, quote) {
  if (quote !== '"') return raw;
  return raw.replace(/\\(x[0-9A-Fa-f]{1,2}|[0-7]{1,3}|n|r|t|v|e|f|\\|\$|")/g, (m, e) => {
    if (e[0] === 'x') return String.fromCharCode(parseInt(e.slice(1), 16));
    if (/^[0-7]+$/.test(e)) return String.fromCharCode(parseInt(e, 8));
    return (
      { n: '\n', r: '\r', t: '\t', v: '\v', e: '\x1b', f: '\f', '\\': '\\', $: '$', '"': '"' }[e] ??
      m
    );
  });
}

/** A block comment that cannot run past its own closing delimiter. */
const BLOCK_COMMENT = String.raw`\/\*(?:(?!\*\/)[\s\S])*\*\/\s*`;

/** Constant declaration forms that can hold a plugin version. */
const VERSION_CONSTANT_PATTERNS = [
  {
    re: new RegExp(
      String.raw`(?<![\w$>:])[Dd][Ee][Ff][Ii][Nn][Ee]\s*\(\s*(['"])([A-Z0-9_]*_VERSION)\1\s*,\s*(?:${BLOCK_COMMENT})?(['"])([^'"]*)\3\s*(?:${BLOCK_COMMENT})?,?\s*(?:${BLOCK_COMMENT})?(?:,[^)]*)?\)`,
      'gd'
    ),
    name: 2,
    value: 4,
  },
];

/** A full const declaration, so each name in a declaration list is seen. */
const CONST_DECL_RE = /(?<![\w$>:.])const\s+([^;]+?)(?:;|\?>)/dgi;
/** One `NAME = 'value'` pair inside a declaration, with a complete literal value. */
const CONST_PAIR_RE = new RegExp(
  String.raw`(?<![\w$])([A-Z0-9_]*_VERSION)\s*=\s*(?:${BLOCK_COMMENT})?(['"])([^'"]*)\2\s*(?:${BLOCK_COMMENT})?(?=[,;]|$)`,
  'gd'
);

/**
 * Version-constant declarations in code, ignoring comments, strings and inline HTML.
 * @param {string} content - PHP source
 * @returns {Array<{name: string, value: string, index: number, valueIndex: number}>}
 */
function versionConstantMatches(content) {
  const masked = maskPhpNonCode(content);
  const matches = [];
  for (const { re, name, value } of VERSION_CONSTANT_PATTERNS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(content))) {
      // A match inside a comment, string or HTML is blanked in the mask at its start.
      if (masked[m.index] !== content[m.index]) {
        // Resume inside the rejected match so it cannot consume a real declaration.
        re.lastIndex = m.index + 1;
        continue;
      }
      matches.push({
        name: m[name],
        value: m[value],
        quote: m[value - 1],
        index: m.index,
        valueIndex: m.indices[value][0],
      });
    }
  }
  for (const decl of masked.matchAll(CONST_DECL_RE)) {
    const listStart = decl.index + decl[0].indexOf(decl[1]);
    const list = content.slice(listStart, listStart + decl[1].length);
    for (const pair of list.matchAll(CONST_PAIR_RE)) {
      const index = listStart + pair.index;
      if (masked[index] !== content[index]) continue;
      matches.push({
        name: pair[1],
        value: pair[3],
        quote: pair[2],
        index,
        valueIndex: listStart + pair.indices[3][0],
      });
    }
  }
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
  const slugParts = path
    .basename(filePath, '.php')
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
  const namedMask = maskPhpNonCode(content);
  for (const call of content.matchAll(/define\s*\(\s*([^)]*)\)/gi)) {
    const args = call[1];
    if (!/constant_name\s*:/i.test(args)) continue;
    if (namedMask[call.index] !== content[call.index]) continue;
    const named = args.match(/constant_name\s*:\s*(['"])([A-Z0-9_]*_VERSION)\1/i);
    const value = args.match(/value\s*:\s*(['"])([^'"]*)\1/i);
    if (!named || !value || value[2] !== previousVersion) continue;
    if (isOwnedName(named[2], true) || !NON_PLUGIN_CONSTANT_RE.test(named[2])) {
      throw new Error(
        `${path.basename(filePath)}: define() with named arguments for ${named[2]} is not supported; use positional arguments`
      );
    }
  }
  const candidates = [
    ...new Set(
      versionConstantMatches(content)
        .filter(
          (m) =>
            phpStringValue(m.value, m.quote) === previousVersion &&
            (isOwnedName(m.name, true) || !NON_PLUGIN_CONSTANT_RE.test(m.name))
        )
        .map((m) => m.name)
    ),
  ];
  if (candidates.length === 0) return null;

  const owned = candidates.filter((name) => isOwnedName(name));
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
    .filter((m) => m.name === target && phpStringValue(m.value, m.quote) === previousVersion)
    .sort((a, b) => b.index - a.index);
  let updated = content;
  for (const m of matches) {
    const start = m.valueIndex; // m.indices is already absolute
    updated = `${updated.slice(0, start)}${version}${updated.slice(start + m.value.length)}`;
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
  if (!README_TAG_RE.test(metadata)) return;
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
  describeVersionProblem,
  findPluginVersionConstant,
  writeVersionConstantsInFile,
};
