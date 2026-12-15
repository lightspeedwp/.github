const fs = require("fs");

/**
 * Validates frontmatter of a markdown file against a schema.
 * @param {string} filePath - Path to the markdown file
 * @param {object} schema - JSON schema to validate against
 * @returns {object} Validation result with errors and warnings
 */
function validateFrontmatter(filePath, schema) {
  if (!fs.existsSync(filePath)) {
    return {
      valid: false,
      errors: [`File not found: ${filePath}`],
      warnings: [],
      frontmatter: null,
    };
  }

  return validateFrontmatterContent(fs.readFileSync(filePath, "utf8"), schema);
}

/**
 * Validates frontmatter from Markdown content, including staged Git blobs.
 * @param {string} content - Markdown source
 * @param {object} schema - JSON schema to validate against
 * @returns {object} Validation result with errors and warnings
 */
function validateFrontmatterContent(content, schema) {
  const frontmatterMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);

  if (!frontmatterMatch) {
    return {
      valid: false,
      errors: ["No frontmatter found"],
      warnings: [],
      frontmatter: null,
    };
  }

  try {
    const yaml = require("js-yaml");
    // js-yaml throws YAMLException("expected a document, but the input is
    // empty") for an empty/whitespace-only string rather than returning
    // undefined, so an empty frontmatter block ("---\n\n---") must be
    // special-cased before calling load() -- otherwise it's misreported
    // as a YAML parsing error instead of a valid, field-less frontmatter.
    const raw = frontmatterMatch[1];
    const frontmatter = raw.trim() === "" ? {} : yaml.load(raw) || {};

    const errors = [];
    const warnings = [];

    // Basic validation against schema
    if (schema.required && Array.isArray(schema.required)) {
      for (const field of schema.required) {
        if (!frontmatter[field]) {
          errors.push(`Missing required field: ${field}`);
        }
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      frontmatter,
    };
  } catch (err) {
    return {
      valid: false,
      errors: [`YAML parsing error: ${err.message}`],
      warnings: [],
      frontmatter: null,
    };
  }
}

/**
 * CLI interface for frontmatter validation skill.
 */
async function run(options = {}) {
  const { filePath, schemaPath } = options;

  if (!filePath) {
    throw new Error("filePath is required");
  }

  const schema = schemaPath
    ? JSON.parse(fs.readFileSync(schemaPath, "utf8"))
    : {};
  const result = validateFrontmatter(filePath, schema);

  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    if (result.valid) {
      console.log(`✓ Valid frontmatter: ${filePath}`);
    } else {
      console.log(`✗ Invalid frontmatter: ${filePath}`);
      result.errors.forEach((err) => console.log(`  - ${err}`));
    }
  }

  return result;
}

module.exports = { validateFrontmatter, validateFrontmatterContent, run };
