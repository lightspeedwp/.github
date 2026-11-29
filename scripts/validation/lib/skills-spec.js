'use strict';

/**
 * Field rules per file class, and the parsers the validator uses.
 *
 * Every rule below cites the specification it comes from. Most classes have a
 * documented closed field set. Canonical root agent profiles instead follow the
 * canonical schema's open-property contract: extension fields are allowed while
 * recognised fields retain their schema-defined types and values.
 *
 * Sources, all read 2026-10-01:
 * - Agent Skills:            https://agentskills.io/specification
 * - skills-ref validator:    https://github.com/agentskills/agentskills/blob/main/skills-ref/src/skills_ref/validator.py
 * - Claude Code skills:      https://code.claude.com/docs/en/skills
 * - Claude Code subagents:   https://code.claude.com/docs/en/sub-agents
 * - AGENTS.md convention:    https://agents.md
 * - This repository's agent frontmatter schemas:
 *   schemas/agent-config.schema.json (definitions.requiredFrontmatterFields and
 *   definitions.optionalFrontmatterFields), and the open canonical root-profile
 *   branch in .schemas/frontmatter.schema.json
 */

const path = require('path');
const Ajv = require('ajv');
const addFormats = require('ajv-formats');
const frontmatterSchema = require('../../../.schemas/frontmatter.schema.json');

/** Specification URL, quoted in error output. */
const SPEC_URL = 'https://agentskills.io/specification';

/** Canonical root-profile schema, quoted in error output. */
const CANONICAL_PROFILE_SCHEMA = '.schemas/frontmatter.schema.json';

/** Claude Code skills documentation URL. */
const CLAUDE_SKILLS_URL = 'https://code.claude.com/docs/en/skills';

/** Claude Code subagent documentation URL. */
const SUBAGENT_URL = 'https://code.claude.com/docs/en/sub-agents';

/** AGENTS.md convention URL. */
const AGENTS_MD_URL = 'https://agents.md';

/** The six top-level fields the Agent Skills specification permits. */
const SPEC_FIELDS = Object.freeze([
  'name',
  'description',
  'license',
  'compatibility',
  'metadata',
  'allowed-tools',
]);

/** Fields the specification requires on a skill. */
const REQUIRED_SKILL_FIELDS = Object.freeze(['name', 'description']);

/**
 * Fields Claude Code accepts on a skill in addition to the specification's six.
 *
 * From the frontmatter reference at https://code.claude.com/docs/en/skills. The
 * same page's "Using skill frontmatter outside Claude Code" section states that a
 * Claude Code skill may use every field in its table, while a claude.ai upload,
 * the Skills API or `package_skill.py` may use only the six specification
 * fields and fails otherwise with
 * `Unexpected key(s) in SKILL.md frontmatter: <key>`.
 *
 * Permitted only on skills that are actually loaded by Claude Code. A skill
 * intended for upload outside Claude Code must drop them, which is why the
 * `claude-code-skill` class is assigned per directory rather than applied to
 * every skill.
 */
const CLAUDE_CODE_SKILL_FIELDS = Object.freeze([
  'agent',
  'argument-hint',
  'arguments',
  'background',
  'context',
  'disable-model-invocation',
  'disallowed-tools',
  'effort',
  'hooks',
  'model',
  'paths',
  'shell',
  'user-invocable',
  'when_to_use',
]);

/** Every field a Claude Code skill may carry. */
const CLAUDE_CODE_SKILL_SET = Object.freeze([...SPEC_FIELDS, ...CLAUDE_CODE_SKILL_FIELDS]);

/**
 * Fields a subagent definition may carry.
 *
 * The subagent table at https://code.claude.com/docs/en/sub-agents lists
 * `name`, `description`, `tools`, `disallowedTools`, `model`, `permissionMode`,
 * `maxTurns`, `skills`, `mcpServers`, `hooks`, `memory`, `effort`, `background`,
 * `omitClaudeMd`, `isolation`, `color`, `initialPrompt`, `experimental` and
 * `autoCompactWindow`, of which only `name` and `description` are required. Unlike a skill, the
 * filename need not match `name`, so no directory rule applies.
 *
 * The remainder come from this repository's own schema,
 * `schemas/agent-config.schema.json`: `file_type`, `title` and `last_updated`
 * are required by `definitions.requiredFrontmatterFields`, and `description`,
 * `version`, `created_date`, `owners`, `tags`, `category`, `domain`,
 * `stability`, `maintainer` and `license` are the optional set in
 * `definitions.optionalFrontmatterFields`. That schema is the documented local
 * design, so it is honoured rather than replaced by upstream.
 *
 * `permissions` (a list), `status` and `author` are also allowed. The canonical
 * `.schemas/frontmatter.schema.json` defines all three at the top level of an
 * agent, and `.github/scripts/generate-agent-index.js` reads `status` and
 * `author` from there, so moving them under `metadata` would hide them from
 * existing consumers.
 *
 * `implementation` (a repo-root-relative directory path) is likewise allowed
 * although no upstream client defines it: 34 agent specs carry it and four
 * repo scripts read it (the agent-index generator's Discovery section,
 * agent-spec validators, the implementation-reference adder). Rejecting it
 * would flag a live convention with real consumers, so it stays in the set.
 *
 * The same holds for the rest of the repo's agent-frontmatter dialect:
 * `language` (38 specs; the index generator defaults it, the template ships
 * it), `visibility` (35 specs), and the Copilot-profile fields `target`,
 * `handoffs` and `mode` (11/9/1 specs; `handoffs` is read as structured data
 * by the handoff-cycle audit and the agent handoff validator, `target`
 * selects the Copilot environment). None of these is an upstream Skill or
 * subagent field, but each is either pervasive or consumed, so the closed set
 * documents the dialect instead of flagging it.
 */
const SUBAGENT_FIELDS = Object.freeze([
  'name',
  'description',
  'tools',
  'disallowedTools',
  'model',
  'permissionMode',
  'maxTurns',
  'skills',
  'mcpServers',
  'hooks',
  'memory',
  'effort',
  'background',
  'omitClaudeMd',
  'isolation',
  'color',
  'initialPrompt',
  'experimental',
  'autoCompactWindow',
  'file_type',
  'title',
  'last_updated',
  'version',
  'created_date',
  'owners',
  'tags',
  'category',
  'domain',
  'stability',
  'maintainer',
  'license',
  'metadata',
  'permissions',
  'status',
  'author',
  'implementation',
  'language',
  'visibility',
  'target',
  'handoffs',
  'mode',
]);

/**
 * Fields an `AGENTS.md` file may carry.
 *
 * https://agents.md defines no frontmatter at all: for that convention the file's
 * headings are the contract. This repository's own AGENTS.md files nevertheless
 * carry the same document frontmatter as the rest of its documentation
 * (`title`, `version`, `last_updated`, `file_type`, `maintainer`, `authors`,
 * `tags`, `domain`, `stability`), which is a documented local design rather than
 * an upstream rule. That local set is what is enforced here; the divergence from
 * agents.md is recorded for a decision rather than asserted as conformant.
 */
const AGENTS_MD_FIELDS = Object.freeze([
  'name',
  'description',
  'tools',
  'model',
  'license',
  'metadata',
  'title',
  'version',
  'last_updated',
  'created_date',
  'file_type',
  'maintainer',
  'authors',
  'tags',
  'domain',
  'stability',
]);

/**
 * Frontmatter each class must carry.
 *
 * A subagent definition is held to `description` (required upstream) plus this
 * repository's own document frontmatter, from
 * `requiredFrontmatterFields` in `schemas/agent-config.schema.json`. Checking
 * skills only let a subagent carrying nothing but `name` pass.
 */
const REQUIRED_SUBAGENT_FIELDS = Object.freeze([
  'description',
  'file_type',
  'title',
  'last_updated',
]);

/** Required fields on a canonical root profile, including its unique name. */
const REQUIRED_CANONICAL_PROFILE_FIELDS = Object.freeze(['name', ...REQUIRED_SUBAGENT_FIELDS]);

/**
 * Required fields for a class.
 *
 * @param {string} fileClass One of the `CLASS_FIELD_SETS` keys, or `canonical-profile`.
 * @returns {readonly string[]} Fields that must be present.
 */
function requiredFieldsFor(fileClass) {
  if (fileClass === 'canonical-profile') {
    return REQUIRED_CANONICAL_PROFILE_FIELDS;
  }
  if (fileClass === 'subagent-definition') {
    return REQUIRED_SUBAGENT_FIELDS;
  }
  if (fileClass === 'agents-md') {
    // agents.md defines no frontmatter; only the document fields this repository
    // applies to its own AGENTS.md files are required.
    return REQUIRED_SUBAGENT_FIELDS.filter((field) => field !== 'description');
  }
  return REQUIRED_SKILL_FIELDS;
}

/**
 * The scopes a non-root subagent's `permissions` list may name. Mirrors the enum
 * under `permissions` in `.schemas/frontmatter.schema.json`; the tests compare the
 * two. Canonical root profiles validate directly against the schema below.
 */
const PERMISSION_VALUES = Object.freeze([
  'read',
  'write',
  'execute',
  'shell',
  'filesystem',
  'network',
  'github:repo',
  'github:issues',
  'github:pulls',
  'github:workflows',
  'github:checks',
  'github:actions',
]);

/**
 * The values a non-root subagent's `status` may take. Mirrors the enum under
 * `status` in `.schemas/frontmatter.schema.json` (`commonFields`); a test compares
 * the two. Canonical root profiles validate directly against the schema below.
 */
const STATUS_VALUES = Object.freeze(['active', 'deprecated', 'draft', 'experimental']);

// Root profiles are open to extension properties, but every recognised property
// still follows the canonical branch of the unified frontmatter schema. Required
// root fields have their own rule, so this validator covers optional values only.
const canonicalProfileSchema = frontmatterSchema.oneOf.find(
  (branch) => branch.properties?.file_type?.const === 'agent'
);
const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
const validateCanonicalOptionalFields = ajv.compile({
  ...canonicalProfileSchema,
  definitions: frontmatterSchema.definitions,
  required: [],
});

function validateCanonicalOptionalFieldShapes(frontmatter) {
  if (validateCanonicalOptionalFields(frontmatter)) return [];

  const findings = [];
  const seen = new Set();
  for (const error of validateCanonicalOptionalFields.errors || []) {
    const key = `${error.instancePath}:${error.keyword}:${JSON.stringify(error.params)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const parts = error.instancePath
      ? error.instancePath
          .slice(1)
          .split('/')
          .map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'))
      : [];
    const field = parts[0] || 'frontmatter';
    const location = parts.join('.') || field;
    findings.push(
      `\`${field}\` must be valid against the canonical profile schema at \`${location}\`: ` +
        `${error.message}. Fix: correct the recognised field to match ${CANONICAL_PROFILE_SCHEMA}.`
    );
  }
  return findings;
}

/**
 * Value shapes for optional fields that a specification documents.
 *
 * `docs/SKILLS_STANDARDS.md` requires strings for these. Allowing them without
 * checking the shape accepted `allowed-tools: [Read]` and a list-valued
 * `license`, which the documented format does not allow.
 *
 * The tool field is checked per class: open-spec skills document a comma-separated
 * string, Claude Code skills a list, so one rule cannot cover both.
 *
 * @param {Record<string, unknown>} frontmatter Parsed frontmatter.
 * @param {string} fileClass One of the `CLASS_FIELD_SETS` keys, or `canonical-profile`.
 * @returns {string[]} Diagnostics.
 */
function validateOptionalFieldShapes(frontmatter, fileClass) {
  if (fileClass === 'canonical-profile') {
    return validateCanonicalOptionalFieldShapes(frontmatter);
  }

  const findings = [];
  // `title`, `last_updated` and `description` sit in this list although they are
  // required rather than optional: the required-field rule only tests *presence*,
  // so `title: []` satisfied it and nothing else looked at the value. The schema
  // calls all of them strings.
  const stringFields = [
    'license',
    'version',
    'domain',
    'stability',
    'file_type',
    'title',
    'last_updated',
    'description',
    'author',
    'status',
  ];

  for (const field of stringFields) {
    const value = frontmatter[field];
    if (value === undefined) {
      continue;
    }
    if (typeof value !== 'string') {
      findings.push(
        `\`${field}\` must be a string but is ${Array.isArray(value) ? 'a list' : typeof value}. ` +
          'Fix: give it a string value.'
      );
    }
  }

  if (fileClass === 'subagent-definition') {
    const title = frontmatter.title;
    if (typeof title === 'string' && title.trim() === '') {
      findings.push('`title` must be a non-empty string. Fix: add a human-readable title.');
    }

    const fileType = frontmatter.file_type;
    if (typeof fileType === 'string' && fileType !== 'agent') {
      findings.push(
        `\`file_type\` must be \`agent\` on a canonical profile but is ${JSON.stringify(fileType)}. ` +
          'Fix: use `file_type: agent`, or move non-agent content out of the canonical profile location.'
      );
    }

    const lastUpdated = frontmatter.last_updated;
    if (typeof lastUpdated === 'string') {
      if (!ISO_DATE_PATTERN.test(lastUpdated)) {
        findings.push(
          `\`last_updated\` must be an ISO date, YYYY-MM-DD, but is ${JSON.stringify(lastUpdated)}. ` +
            'Fix: use a calendar date such as `2026-11-27`.'
        );
      } else if (!isIsoDate(lastUpdated)) {
        findings.push(
          `\`last_updated\` must be a real calendar date, YYYY-MM-DD, but is ${JSON.stringify(lastUpdated)}. ` +
            'Fix: correct the date.'
        );
      }
    }

    // Claude Code accepts a comma-separated string or a YAML list here. Canonical
    // root profiles take the schema-only branch above and remain array-only.
    const agentTools = frontmatter.tools;
    if (agentTools !== undefined) {
      if (!Array.isArray(agentTools) && typeof agentTools !== 'string') {
        findings.push(
          '`tools` must be a comma-separated string or a YAML list of strings on a subagent definition but is ' +
            `${typeof agentTools}. Fix: use a comma-separated string or a YAML list such as [Read, Grep].`
        );
      } else if (Array.isArray(agentTools)) {
        for (const entry of agentTools) {
          if (typeof entry !== 'string') {
            findings.push(
              `\`tools\` must be a YAML list of strings, but entry ${JSON.stringify(entry)} is not a string. ` +
                'Fix: quote every tool name.'
            );
          }
        }
      }
    }
  }

  const tools = frontmatter['allowed-tools'];
  if (tools !== undefined) {
    if (fileClass === 'open-spec-skill') {
      // docs/SKILLS_STANDARDS.md records this field as "Space-separated
      // pre-approved tools", so for an open-spec skill it is a string.
      if (typeof tools !== 'string') {
        findings.push(
          '`allowed-tools` must be a space-separated string for an open-spec skill but is ' +
            `${Array.isArray(tools) ? 'a list' : typeof tools}. Fix: give it "Read Write Grep".`
        );
      }
    } else if (!Array.isArray(tools) && typeof tools !== 'string') {
      // Claude Code documents a YAML list, but the open-spec spelling is a string,
      // so either is accepted here rather than failing a file for the representation.
      findings.push(
        `\`allowed-tools\` must be a list or a space-separated string for a ${fileClass} but is ` +
          `${typeof tools}. Fix: give it a YAML list of tool names.`
      );
    }
  }

  // `status` is a string from a fixed set in `.schemas/frontmatter.schema.json`. The
  // string-type check above reports a non-string; a string outside the set is
  // reported here, with `status` as the subject so the baseline keys it per field.
  const status = frontmatter.status;
  if (
    fileClass === 'subagent-definition' &&
    typeof status === 'string' &&
    !STATUS_VALUES.includes(status)
  ) {
    findings.push(
      `\`status\` must be one of ${STATUS_VALUES.join(', ')} but is ${JSON.stringify(status)}. ` +
        `Fix: use one of ${STATUS_VALUES.join(', ')}.`
    );
  }

  // `permissions` is a list of scope strings in `.schemas/frontmatter.schema.json`,
  // so a scalar (`permissions: read`) or an unknown scope is a finding. Allowing the
  // field in the closed set without checking its shape would let a document that
  // breaks that schema pass.
  const permissions = frontmatter.permissions;
  if (permissions !== undefined) {
    if (!Array.isArray(permissions)) {
      findings.push(
        `\`permissions\` must be a list but is ${typeof permissions}. ` +
          'Fix: give it a YAML list such as [read, write].'
      );
    } else {
      for (const entry of permissions) {
        if (typeof entry !== 'string' || !PERMISSION_VALUES.includes(entry)) {
          findings.push(
            // "must be" is what the baseline's subject extractor looks for, so the
            // finding is keyed by the field and not shared with another field's shape error.
            `\`permissions\` must be a list of permitted scope strings, but entry ${JSON.stringify(entry)} ` +
              `is not a permitted scope. Fix: use one of ${PERMISSION_VALUES.join(', ')}.`
          );
        }
      }
    }
  }

  return findings;
}

/** Field set per class. */
const CLASS_FIELD_SETS = Object.freeze({
  'open-spec-skill': SPEC_FIELDS,
  'claude-code-skill': CLAUDE_CODE_SKILL_SET,
  'subagent-definition': SUBAGENT_FIELDS,
  'agents-md': AGENTS_MD_FIELDS,
});

/** Documentation URL per class, quoted in error output. */
const CLASS_URLS = Object.freeze({
  'open-spec-skill': SPEC_URL,
  'claude-code-skill': CLAUDE_SKILLS_URL,
  'canonical-profile': CANONICAL_PROFILE_SCHEMA,
  'subagent-definition': SUBAGENT_URL,
  'agents-md': AGENTS_MD_URL,
});

/**
 * Directory prefixes whose skills are loaded by Claude Code and may therefore
 * carry the documented Claude Code platform fields.
 *
 * `.claude/skills/` is Claude Code's own skill location. The other entries are
 * skills that use `argument-hint`, `user-invocable` or `disable-model-invocation`
 * today and are installed into Claude Code; a skill with none of those fields
 * conforms to the open specification alone and needs no exemption.
 */
const CLAUDE_CODE_SKILL_ROOTS = Object.freeze([
  '.claude/skills',
  'skills/acquire-codebase-knowledge',
  'skills/design-md-agent',
  'skills/figma-code-connect',
  'skills/generate-image',
  'skills/generate-project-plan',
  'skills/sync-figma-token',
  'skills/webmcpify',
  'plugins/figma',
]);

/**
 * Plugin trees vendored from a third party, where the directory name encodes
 * the upstream source rather than the skill name.
 *
 * `plugins/<owner>__<skill>` is the vendoring convention, so `name` is the bare
 * skill name and cannot equal the directory. These are reported as findings for
 * a decision rather than silently accepted; see the report.
 */
const VENDORED_PLUGIN_ROOTS = Object.freeze([
  'plugins/figma',
  'plugins/github__gh-address-comments',
  'plugins/github__gh-fix-ci',
  'plugins/github__github',
  'plugins/github__yeet',
  'plugins/gmail',
  'plugins/google-calendar',
  'plugins/google-drive',
  'plugins/google-drive__google-docs',
  'plugins/google-drive__google-drive',
  'plugins/google-drive__google-drive-comments',
  'plugins/google-drive__google-sheets',
  'plugins/google-drive__google-slides',
  'plugins/linear',
  'plugins/linear__linear',
  'plugins/slack',
  'plugins/slack__slack',
  'plugins/slack__slack-channel-summarization',
  'plugins/slack__slack-daily-digest',
  'plugins/slack__slack-notification-triage',
  'plugins/slack__slack-outgoing-message',
  'plugins/slack__slack-reply-drafting',
]);

/**
 * Scaffolds under `skills/` that are templates to be copied, not skills.
 *
 * `_template-skill` has a leading underscore, which the specification's name
 * rule rejects, and an empty body by design.
 */
const SCAFFOLD_DIRECTORIES = Object.freeze(['_template-skill']);

/**
 * Directories under `skills/` that hold no skill at either level the walk
 * inspects: no SKILL.md of their own and none in an immediate child.
 *
 * Content packs - questionnaires, agent instruction sets, theme sources and
 * loose skill files. Listed rather than skipped implicitly so a pack that later
 * grows a SKILL.md is validated like any other skill. Relocation out of
 * `skills/` is tracked in issue #573.
 */
const NON_SKILL_DIRECTORIES = Object.freeze([
  'accessibility-auditor',
  'agent-creator-agent-builder-pack',
  'ai-governance-toolkit-expanded',
  'ai-readiness-agent-knowledge-upload',
  'ai-readiness-template-pack-md',
  'ai-service-templates',
  'claude-skills',
  'lsx-wp-design-system-v2',
  'prd-task-manager-agent-pack',
  'tour-operator-agent-instructions',
  'zendesk-backlog-capability-profile-pack',
]);

/**
 * Classify one file by its path relative to the repository root.
 *
 * @param {string} relativePath POSIX path from the repository root.
 * @returns {{class: string, directoryName: string|null, specUrl: string}}
 */
function classify(relativePath) {
  const posix = relativePath.split(path.sep).join('/');
  const parts = posix.split('/');
  const directoryName = parts.length > 1 ? parts[parts.length - 2] : null;
  const directory = parts.slice(0, -1).join('/');

  if (parts[parts.length - 1] === 'AGENTS.md') {
    return { class: 'agents-md', directoryName: null, specUrl: AGENTS_MD_URL };
  }

  if (parts[parts.length - 1].endsWith('.agent.md')) {
    const canonicalProfile = /^agents\/[^/]+\.agent\.md$/.test(posix);
    return {
      class: canonicalProfile ? 'canonical-profile' : 'subagent-definition',
      directoryName: null,
      specUrl: canonicalProfile ? CANONICAL_PROFILE_SCHEMA : SUBAGENT_URL,
    };
  }

  const claudeCode = CLAUDE_CODE_SKILL_ROOTS.some(
    (root) => directory === root || directory.startsWith(`${root}/`)
  );

  return {
    class: claudeCode ? 'claude-code-skill' : 'open-spec-skill',
    directoryName,
    specUrl: claudeCode ? CLAUDE_SKILLS_URL : SPEC_URL,
  };
}

/** Is this path inside a vendored third-party plugin tree? */
function isVendoredPlugin(relativePath) {
  const posix = relativePath.split(path.sep).join('/');
  return VENDORED_PLUGIN_ROOTS.some((root) => posix === root || posix.startsWith(`${root}/`));
}

/** `name` maximum length. */
const MAX_NAME_LENGTH = 64;

/** `description` maximum length. */
const MAX_DESCRIPTION_LENGTH = 1024;

/** `compatibility` maximum length. */
const MAX_COMPATIBILITY_LENGTH = 500;

/** Canonical governance date shape. */
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Is a value a real calendar date in YYYY-MM-DD form?
 *
 * @param {unknown} value Parsed frontmatter value.
 * @returns {boolean} True only for a valid date string.
 */
function isIsoDate(value) {
  if (typeof value !== 'string' || !ISO_DATE_PATTERN.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/**
 * Split a document into YAML frontmatter and Markdown body.
 *
 * @param {string} content Raw file content.
 * @returns {{frontmatter: string, body: string}|null} Null when there is none.
 */
function splitFrontmatter(content) {
  const normalised = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(normalised);
  if (!match) {
    return null;
  }
  return { frontmatter: match[1], body: normalised.slice(match[0].length) };
}

/**
 * Footer openings, mirroring the two tiers of
 * `scripts/agents/includes/footer-policy.js`.
 *
 * Two sources define what a footer looks like, and both are honoured here:
 *
 * - `FOOTER_PATTERNS` in `footer-policy.js`, the shared policy that owns footer
 *   recognition for the generator and the duplicate guard.
 * - `.github/footers.yml`, whose `categories` and `default` phrases the
 *   generator resolves through `resolveFooterPhrases()`.
 *
 * Both owners are ESM and this module is CommonJS, so the lists cannot be
 * imported. `__tests__/validate-skills.test.js` reads the real
 * `HIGH_CONFIDENCE_FOOTER_PATTERNS`, `FOOTER_PATTERNS` and `footers.yml` and
 * asserts these lists cover all three, which is what keeps them from drifting.
 *
 * Two tiers, because one flat list cannot be both safe and complete.
 *
 * A generic opener — `Questions?`, `Update when`, `Use responsibly`,
 * `Link policies` — also begins an ordinary sentence. Matching one in bare text
 * deleted real instructions: a skill whose only content was "Update when the API
 * version changes." was reported as having no body, which is the same class of
 * false positive as the original false negative and worse, because it fails work
 * that is correct. `footer-policy.js` already draws this line and requires a
 * generic phrase to be emphasised before it counts, which is how the footers in
 * this repository are actually written.
 *
 * The high-confidence openers are unmistakable and are matched in bare text, as
 * the policy does. Their stems carry the emoji the policy's patterns carry:
 * "Built by" alone is ordinary prose, "Built by \u{1F9F1}" is not.
 */
const FOOTER_STEMS_HIGH_CONFIDENCE = Object.freeze([
  'Maintained with ❤️',
  'Built by 🧱',
  'Have questions? Ping us on GitHub',
  'This page brought to you by',
  'Docs signed by 🤖',
  'Made with ❤️',
]);

/** Generic openers: recognised only when the line is emphasised, as the policy requires. */
const FOOTER_STEMS_GENERIC = Object.freeze([
  // 35 files in this repository carry an emphasised `Built by LightSpeedWP…` with
  // no brick emoji, which the high-confidence opener cannot match. Emphasis
  // carries it safely; the bare words "Built by" cannot, so it belongs here rather
  // than there.
  'Built by',
  'Questions?',
  'Prefer a guided',
  'Clarity first',
  'Improvements welcome',
  'Copy, adapt',
  'Tweak the variables',
  'Your feedback shapes',
  'Reuse beats',
  'Keep prompts',
  'Use responsibly',
  'Keep tone',
  'Update when',
  'Link policies',
  'Thanks for helping',
  'Need help?',
]);

/** Every stem, for callers and tests that assert coverage rather than behaviour. */
const FOOTER_STEMS = Object.freeze([...FOOTER_STEMS_HIGH_CONFIDENCE, ...FOOTER_STEMS_GENERIC]);

/** Escape a stem for use inside a RegExp alternation. */
function escapeForRegExp(literal) {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const FOOTER_HIGH_CONFIDENCE_RE = new RegExp(
  `^[*_>#\\s]*(${FOOTER_STEMS_HIGH_CONFIDENCE.map(escapeForRegExp).join('|')})`
);
const FOOTER_GENERIC_RE = new RegExp(
  `^[*_>#\\s]*(${FOOTER_STEMS_GENERIC.map(escapeForRegExp).join('|')})`
);
/** A closing emphasis marker at end of line, the way every footer here is written. */
const EMPHASISED_RE = /[*_]\s*$/;
const FOOTER_LINK_LINE_RE = /^\[(?:Contributors|Org Profile|Automation Docs)\]\(/;

/**
 * Is this line part of a generated footer?
 *
 * A generic opener only counts when the line is emphasised; a high-confidence
 * opener counts in bare text. Exported so the anti-drift test can hold this
 * module to the shared policy without re-deriving the regular expressions.
 *
 * @param {string} line A single line, without its trailing newline.
 * @returns {boolean} True when the line is a footer phrase or footer link line.
 */
function isFooterLine(line) {
  const trimmed = typeof line === 'string' ? line.trim() : '';
  if (trimmed === '') {
    return false;
  }
  if (FOOTER_LINK_LINE_RE.test(trimmed)) {
    return true;
  }
  if (FOOTER_HIGH_CONFIDENCE_RE.test(trimmed)) {
    return true;
  }
  return EMPHASISED_RE.test(trimmed) && FOOTER_GENERIC_RE.test(trimmed);
}

/**
 * Strip a trailing generated footer so only real instructions count as a body.
 *
 * @param {string} body Markdown after the frontmatter.
 * @returns {string} Body with the footer removed.
 */
function stripFooter(body) {
  const lines = body.split(/\r?\n/);

  // A canonical footer is a *block*, not a line: most variants are a prose line
  // with a link line beneath it. Scanning backwards and returning at the first
  // match removed only the link and left the prose as apparent instructions, so
  // the scan records the earliest line of the trailing block and cuts there.
  //
  // Scanning from the end also means a footer phrase quoted partway through the
  // instructions is never mistaken for the footer, because a real footer sits at
  // the end of the file.
  let cut = -1;
  let i = lines.length - 1;
  // Trailing blank lines are not content and are not a footer either.
  while (i >= 0 && lines[i].trim() === '') {
    i -= 1;
  }
  while (i >= 0) {
    const line = lines[i].trim();
    if (isFooterLine(lines[i])) {
      cut = i;
      i -= 1;
      continue;
    }
    // A blank line inside or above the block belongs to it.
    if (line === '') {
      i -= 1;
      continue;
    }
    break;
  }

  if (cut === -1) {
    return body;
  }
  // Trim the blank lines left above the block so they cannot read as content.
  let head = lines.slice(0, cut);
  while (head.length && head[head.length - 1].trim() === '') {
    head.pop();
  }
  return head.join('\n');
}

/**
 * Is the Markdown body substantive?
 *
 * A heading is a title, not an instruction, which is the defect issue #3707
 * records: a file holding only a heading and the generated footer carries
 * nothing for an agent to act on.
 *
 * @param {string} body Markdown after the frontmatter.
 * @returns {boolean} True when an instruction line remains.
 */
function hasBody(body) {
  return stripFooter(body)
    .split(/\r?\n/)
    .some((line) => {
      const content = line
        .replace(/^\s*[-*+]\s+/, '')
        .replace(/^\s*\d+\.\s+/, '')
        .replace(/^\s*>\s?/, '')
        .trim();
      if (content === '') {
        return false;
      }
      if (/^#{1,6}\s/.test(content) || /^[-*_]{3,}$/.test(content)) {
        return false;
      }
      if (/^\[[^\]]+\]:\s*\S+$/.test(content)) {
        return false;
      }
      return true;
    });
}

/**
 * Assert that top-level fields fall inside the set for this class.
 *
 * Canonical root profiles are intentionally open. Their recognised properties are
 * validated by `validateOptionalFieldShapes`; non-root classes remain closed.
 *
 * @param {object} frontmatter Parsed frontmatter mapping.
 * @param {string} fileClass One of CLASS_FIELD_SETS, or `canonical-profile`.
 * @returns {string[]} Human-readable failures.
 */
function validateFieldSet(frontmatter, fileClass) {
  if (fileClass === 'canonical-profile') return [];

  const allowed = CLASS_FIELD_SETS[fileClass] || SPEC_FIELDS;
  const unknown = Object.keys(frontmatter).filter((key) => !allowed.includes(key));
  if (unknown.length === 0) {
    return [];
  }

  // Only steer an author towards `metadata` when this class actually allows it.
  // Telling a subagent author to move a field into `metadata` when the field set
  // excludes `metadata` sent them in a circle.
  // One finding per unknown field, not one finding that lists them all. A combined
  // message made fixing one field change the other fields' baseline key, so a
  // partial fix could not be recorded independently.
  const metadataAllowed = allowed.includes('metadata');
  return unknown.map((key) => {
    let fix;
    // `references` is prohibited outright by the repository Markdown standard, so
    // moving it into `metadata` is not the fix even for a class that allows
    // `metadata`. Checked before the metadata branch for that reason.
    if (key === 'references' && fileClass === 'agents-md') {
      fix =
        `\`references\` -> remove it. It is prohibited by ` +
        '.github/instructions/markdown.instructions.md; use inline links or a ' +
        '`## Cross-References` section instead.';
    } else if (!metadataAllowed) {
      fix = `\`${key}\` -> remove it, or move it into \`metadata.${key}\` if this class allows metadata.`;
    } else if (key === 'version') {
      fix = '`version` -> move it to `metadata.version` as a quoted string';
    } else {
      fix = `\`${key}\` -> move it to \`metadata.${key}\` as a string`;
    }
    return (
      `\`${key}\` is not a field that ${fileClass} permits. ` +
      `Permitted: ${allowed.join(', ')}. Fix: ${fix}. ` +
      `See ${CLASS_URLS[fileClass]}.`
    );
  });
}

/**
 * Assert that `name` follows the specification and matches its directory.
 *
 * Rules from https://agentskills.io/specification: 1-64 characters; `a-z`, `0-9`
 * and hyphens only; no leading or trailing hyphen; no consecutive hyphens; and
 * it must match the parent directory name.
 *
 * @param {string} name Parsed `name` value.
 * @param {string} directoryName Parent directory name, or null to skip the match.
 * @returns {string[]} Human-readable failures.
 */
function validateName(name, directoryName) {
  const errors = [];

  if (typeof name !== 'string' || name.trim() === '') {
    errors.push(
      `name is missing or empty. Fix: set \`name: ${directoryName ?? 'the-skill-name'}\` in the frontmatter.`
    );
    return errors;
  }

  if (name.length > MAX_NAME_LENGTH) {
    errors.push(
      `name is ${name.length} characters; the maximum is ${MAX_NAME_LENGTH}. Fix: shorten it.`
    );
  }
  if (name !== name.toLowerCase()) {
    errors.push(`name "${name}" is not lowercase. Fix: use "${name.toLowerCase()}".`);
  }
  if (name.startsWith('-') || name.endsWith('-')) {
    errors.push(`name "${name}" starts or ends with a hyphen. Fix: remove the hyphen.`);
  }
  if (name.includes('--')) {
    errors.push(
      `name "${name}" contains consecutive hyphens. Fix: use a single hyphen (${name.replace(
        /--+/g,
        '-'
      )}).`
    );
  }

  const invalid = [...name].filter((character) => !/[a-z0-9-]/.test(character));
  if (invalid.length > 0) {
    errors.push(
      `name "${name}" contains characters outside a-z, 0-9 and hyphen: ` +
        `${[...new Set(invalid)].join(' ')}. Fix: rename to "${directoryName ?? name}".`
    );
  }

  if (directoryName !== null && name !== directoryName) {
    errors.push(
      `name "${name}" does not match its directory "${directoryName}". ` +
        `Fix: set \`name: ${directoryName}\` (the specification requires name to match the parent directory).`
    );
  }

  return errors;
}

/**
 * Assert that `description` is present and within bounds.
 *
 * @param {string} description Parsed `description` value.
 * @returns {string[]} Human-readable failures.
 */
function validateDescription(description, options = {}) {
  if (typeof description !== 'string') {
    // Reported separately from emptiness: `description: true` used to arrive as the
    // string "true" under FAILSAFE_SCHEMA and pass, and once the schema preserves
    // the type, calling it "missing" describes a field that is present and wrong.
    return [
      `description must be a string but is ${typeof description}. ` +
        'Fix: give it a one-line description of what the skill does and when to use it.',
    ];
  }
  if (description.trim() === '') {
    return [
      'description is missing or empty. Fix: add a one-line description of what the skill does and when to use it.',
    ];
  }
  // MAX_DESCRIPTION_LENGTH comes from the Agent Skills specification, which governs
  // skills only. Subagent and AGENTS.md descriptions have no such cap, so enforcing
  // it on them rejected documents their own contracts permit.
  if (options.enforceLength !== false && description.length > MAX_DESCRIPTION_LENGTH) {
    return [
      `description is ${description.length} characters; the maximum is ${MAX_DESCRIPTION_LENGTH}. ` +
        'Fix: shorten it and move detail into the body or a references/ file.',
    ];
  }
  return [];
}

/**
 * Assert that `compatibility` is a string within bounds.
 *
 * @param {string} compatibility Parsed `compatibility` value.
 * @returns {string[]} Human-readable failures.
 */
function validateCompatibility(compatibility) {
  if (typeof compatibility !== 'string') {
    return ['compatibility must be a string. Fix: quote the value or remove the field.'];
  }
  if (compatibility.length > MAX_COMPATIBILITY_LENGTH) {
    return [
      `compatibility is ${compatibility.length} characters; the maximum is ${MAX_COMPATIBILITY_LENGTH}. Fix: shorten it.`,
    ];
  }
  return [];
}

/**
 * Assert that `metadata` is a flat map of string keys to string values.
 *
 * The specification defines `metadata` as a map from string keys to string
 * values, so a nested mapping or a bare YAML scalar is invalid even though a
 * permissive parser accepts it.
 *
 * @param {object} frontmatter Parsed frontmatter mapping.
 * @returns {string[]} Human-readable failures.
 */
function validateMetadataValues(frontmatter) {
  const metadata = frontmatter.metadata;
  if (metadata === undefined) {
    return [];
  }
  if (metadata === null || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return [
      'metadata must be a mapping of string keys to string values. Fix: use indented `key: "value"` lines under `metadata:`.',
    ];
  }

  const errors = [];
  for (const [key, value] of Object.entries(metadata)) {
    if (typeof value === 'string') {
      continue;
    }
    // The fix has to name something writable. String(value) on a nested object
    // yields "[object Object]", which is what this rule used to tell authors to
    // write; the shape has to be described instead.
    const shape = Array.isArray(value) ? 'a list' : typeof value;
    const fix = Array.isArray(value)
      ? `write \`${key}: "one, two"\` as a single string.`
      : typeof value === 'object' && value !== null
        ? `flatten it, for example \`${key}_model: "sonnet"\`, or write the value as a string.`
        : `write \`${key}: "${String(value).replace(/"/g, '\\"')}"\`.`;
    errors.push(`metadata.${key} is ${shape}; metadata values must be strings. Fix: ${fix}`);
  }
  return errors;
}

/**
 * Assert the freshness metadata a skill must carry.
 *
 * Absence is the failure: a skill with no `metadata.last_reviewed` has never been
 * reviewed, which is a different fact from one reviewed long ago. An old date is
 * reported by the staleness report, never counted as a pass here, so this check
 * only distinguishes recorded from unrecorded.
 *
 * @param {object} frontmatter Parsed frontmatter mapping.
 * @param {boolean} enforce False to report the finding without failing.
 * @returns {string[]} Human-readable failures.
 */
function validateFreshness(frontmatter, enforce) {
  const metadata = frontmatter.metadata || {};
  const errors = [];

  if (metadata.last_reviewed === undefined) {
    errors.push(
      'metadata.last_reviewed is absent. Fix: add `last_reviewed: "YYYY-MM-DD"` under `metadata:` with the ' +
        'date the skill content was last checked against its sources. Absence is the failure: a missing date ' +
        'means the skill has never been reviewed, which is not the same as a stale one.'
    );
  } else if (!/^\d{4}-\d{2}-\d{2}$/.test(String(metadata.last_reviewed))) {
    errors.push(
      `metadata.last_reviewed is "${metadata.last_reviewed}"; it must be an ISO date, YYYY-MM-DD, quoted.`
    );
  } else {
    // The pattern alone admits dates that do not exist: 2026-99-99 and 2026-02-30
    // are well-formed and impossible, and a freshness gate that accepts them
    // reports a review that cannot have happened. Round-tripping through Date is
    // what distinguishes them, and UTC is used so the local timezone cannot shift
    // the day. A date the author meant to write one day later still round-trips,
    // so this rejects only genuinely impossible values.
    const text = String(metadata.last_reviewed);
    const parsed = new Date(`${text}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) {
      errors.push(
        `metadata.last_reviewed is "${text}"; that is not a real date. ` +
          'Fix: use a calendar date that exists, YYYY-MM-DD, quoted.'
      );
    }
  }

  return enforce ? errors : [];
}

/**
 * Validate a subagent definition's `name`.
 *
 * The subagent table at https://code.claude.com/docs/en/sub-agents says only
 * that `name` is a unique identifier such as `code-reviewer`, that the filename
 * need not match it, and that it cannot contain a colon, which is reserved for
 * plugin-scoped identifiers. The kebab-case character rules belong to the skill
 * specification and are not applied to subagent definitions.
 *
 * @param {string} name Parsed `name` value.
 * @returns {string[]} Human-readable failures.
 */
function validateSubagentName(name) {
  if (typeof name !== 'string' || name.trim() === '') {
    return ['name is missing or empty. Fix: add `name: <unique-identifier>` to the frontmatter.'];
  }
  if (name.includes(':')) {
    return [
      `name "${name}" contains a colon, which Claude Code reserves for plugin-scoped identifiers, so a ` +
        'file with it does not load. Fix: remove the colon.',
    ];
  }
  return [];
}

module.exports = {
  AGENTS_MD_FIELDS,
  AGENTS_MD_URL,
  CLAUDE_CODE_SKILL_FIELDS,
  CLAUDE_CODE_SKILL_ROOTS,
  CLAUDE_CODE_SKILL_SET,
  CLAUDE_SKILLS_URL,
  CANONICAL_PROFILE_SCHEMA,
  CLASS_FIELD_SETS,
  CLASS_URLS,
  MAX_COMPATIBILITY_LENGTH,
  validateOptionalFieldShapes,
  PERMISSION_VALUES,
  STATUS_VALUES,
  requiredFieldsFor,
  MAX_DESCRIPTION_LENGTH,
  MAX_NAME_LENGTH,
  NON_SKILL_DIRECTORIES,
  REQUIRED_CANONICAL_PROFILE_FIELDS,
  REQUIRED_SKILL_FIELDS,
  SCAFFOLD_DIRECTORIES,
  SPEC_FIELDS,
  SPEC_URL,
  SUBAGENT_FIELDS,
  SUBAGENT_URL,
  VENDORED_PLUGIN_ROOTS,
  classify,
  hasBody,
  isFooterLine,
  FOOTER_STEMS,
  isVendoredPlugin,
  splitFrontmatter,
  stripFooter,
  validateCompatibility,
  validateDescription,
  validateFieldSet,
  validateFreshness,
  validateMetadataValues,
  validateName,
  validateSubagentName,
};
