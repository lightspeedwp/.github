'use strict';

/**
 * Shared WordPress header matching for repository detection and version reads and writes.
 *
 * WordPress finds a header field with `/^(?:[ \t]*<\?php)?[ \t\/*#@]*Field:(.*)$/mi` over the first
 * 8 KB of the file (get_file_data), so any run of spaces, tabs, `/`, `*`, `#` and `@` may precede
 * the field name. Using one definition keeps detection, reading and writing in agreement.
 */

/** How much of a plugin or theme file WordPress reads for metadata. */
const HEADER_SCAN_BYTES = 8192;

/** Source of the prefix that may precede a header field name; the whole prefix is one group. */
const HEADER_PREFIX_SOURCE = '[ \\t]*(?:<\\?php)?[ \\t\\/*#@]*';

/**
 * Build a line-anchored, case-insensitive matcher for a header field.
 * The field name and the colon are literal, as in WordPress's get_file_data().
 * @param {string} field - For example "Plugin Name" or "Version"
 * @param {string} [tail] - Regex source to append after the colon
 * @returns {RegExp}
 */
function headerFieldRe(field, tail = '') {
  // `^` with the m flag would also match after U+2028/U+2029; WordPress matches after \n only.
  return new RegExp(`(?:^|(?<=\\n))(${HEADER_PREFIX_SOURCE}${field}:[ \\t]*)${tail}`, 'i');
}

module.exports = { HEADER_SCAN_BYTES, HEADER_PREFIX_SOURCE, headerFieldRe };
