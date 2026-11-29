/**
 * @jest-environment node
 */
const fs = require('fs');
const path = require('path');
const Ajv = require('ajv');
const addFormats = require('ajv-formats');
const yaml = require('js-yaml');

const spec = require('../lib/skills-spec.js');

const repositoryRoot = path.join(__dirname, '..', '..', '..');
const canonicalSchema = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, '.schemas', 'frontmatter.schema.json'), 'utf8')
);
const schema = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'schemas', 'agent-config.schema.json'), 'utf8')
);
const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);

const validateCanonicalProfile = ajv.compile(canonicalSchema);
const validateProfile = ajv.compile({
  $ref: '#/definitions/agentProfileFrontmatter',
  definitions: schema.definitions,
});
const validateOptionalFields = ajv.compile({
  $ref: '#/definitions/optionalFrontmatterFields',
  definitions: schema.definitions,
});

const validProfile = {
  name: 'Example Reviewer',
  description: 'Reviews changes.',
  file_type: 'agent',
  title: 'Example Reviewer',
  last_updated: '2026-11-28',
  tools: ['Read', 'Grep'],
  version: 'v1.0.0',
  category: 'automation',
};

function rootProfileFiles() {
  return fs
    .readdirSync(path.join(repositoryRoot, 'agents'), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.agent.md'))
    .map((entry) => entry.name)
    .sort();
}

function readFrontmatter(fileName) {
  const content = fs.readFileSync(path.join(repositoryRoot, 'agents', fileName), 'utf8');
  const parts = spec.splitFrontmatter(content);
  if (!parts) throw new Error(`${fileName} has no frontmatter`);
  return yaml.load(parts.frontmatter, { schema: yaml.JSON_SCHEMA });
}

describe('canonical agent profile schema', () => {
  it('accepts all 67 real root profiles', () => {
    const files = rootProfileFiles();
    expect(files).toHaveLength(67);

    const failures = [];
    for (const fileName of files) {
      const frontmatter = readFrontmatter(fileName);
      if (!validateProfile(frontmatter)) {
        failures.push({
          file: `agents/${fileName}`,
          errors: validateProfile.errors.map(
            (error) => `${error.instancePath || 'root'}: ${error.message}`
          ),
        });
      }
    }
    expect(failures).toEqual([]);
  });

  it('accepts profile version and category values outside the branding constraints', () => {
    expect(validateProfile(validProfile)).toBe(true);
  });

  it('accepts governed optional fields in their authoritative shapes', () => {
    expect(
      validateProfile({
        ...validProfile,
        author: 'LightSpeed Team',
        status: 'active',
        permissions: ['read', 'github:repo'],
        model: 'Claude Sonnet 4.6',
        handoffs: [
          { label: 'Review', agent: 'reviewer', prompt: 'Review the change.', send: false },
        ],
        mode: 'conversation',
        domain: 'governance',
        stability: 'stable',
        extraDomains: ['generic'],
        deprecated: false,
        replacement: 'agents/replacement.agent.md',
        labels: ['type:agent'],
        target: 'vscode',
        visibility: 'public',
        id: 'legacy-reviewer',
        context_window: 8192,
        temperature: 0.2,
        max_tokens: 1024,
      })
    ).toBe(true);
  });

  describe.each([
    ['canonical frontmatter schema', validateCanonicalProfile, validProfile],
    ['agent profile configuration schema', validateProfile, validProfile],
    ['shared optional frontmatter schema', validateOptionalFields, {}],
  ])('%s metadata', (_schemaName, validate, baseFrontmatter) => {
    it('accepts string guardrails and migration provenance', () => {
      expect(
        validate({
          ...baseFrontmatter,
          metadata: {
            guardrails: 'Review changes before merge.',
            original_status: 'draft',
          },
        })
      ).toBe(true);
    });

    it.each([
      ['numeric', { original_status: 42 }, '/metadata/original_status'],
      ['nested', { migration: { original_status: 'draft' } }, '/metadata/migration'],
    ])('rejects %s values', (_label, metadata, instancePath) => {
      expect(validate({ ...baseFrontmatter, metadata })).toBe(false);
      expect(validate.errors).toEqual(
        expect.arrayContaining([expect.objectContaining({ instancePath })])
      );
    });
  });

  it('keeps status and permissions aligned with skills-spec.js', () => {
    expect(schema.definitions.agentProfileFrontmatter.properties.status.enum).toEqual(
      spec.STATUS_VALUES
    );
    expect(schema.definitions.agentProfileFrontmatter.properties.permissions.items.enum).toEqual(
      spec.PERMISSION_VALUES
    );
  });

  it('leaves the shared branding constraints unchanged', () => {
    expect(validateOptionalFields({ version: 'v1.0.0', category: 'automation' })).toBe(false);
    expect(validateOptionalFields({ version: '1.0.0', category: 'root' })).toBe(true);
  });

  it.each([
    ['missing name', 'name', undefined],
    ['empty name', 'name', ''],
    ['blank description', 'description', '   '],
    ['missing description', 'description', undefined],
    ['missing file_type', 'file_type', undefined],
    ['non-agent file_type', 'file_type', 'skill'],
    ['missing title', 'title', undefined],
    ['empty title', 'title', ''],
    ['missing last_updated', 'last_updated', undefined],
    ['date-time instead of ISO date', 'last_updated', '2026-11-28T00:00:00Z'],
    ['impossible calendar date', 'last_updated', '2026-02-30'],
    ['scalar tools', 'tools', 'Read, Grep'],
    ['non-string tool entry', 'tools', ['Read', 42]],
    ['non-string metadata value', 'metadata', { version: 1 }],
    ['scalar owners', 'owners', 'LightSpeed Team'],
    ['unknown status', 'status', 'bogus'],
    ['scalar permissions', 'permissions', 'read'],
    ['unknown permission', 'permissions', ['bogus']],
    ['non-string permission', 'permissions', [42]],
    ['numeric model', 'model', 42],
    ['scalar author', 'author', 42],
    ['unknown mode', 'mode', 'bogus'],
    ['unknown domain', 'domain', 'automation'],
    ['unsupported stability', 'stability', 'deprecated'],
    ['scalar extraDomains', 'extraDomains', 'generic'],
    ['non-boolean deprecated', 'deprecated', 'false'],
    ['non-string replacement', 'replacement', 42],
    ['scalar labels', 'labels', 'type:agent'],
    ['unknown target', 'target', 'bogus'],
    ['unknown visibility', 'visibility', 'bogus'],
    ['non-string id', 'id', 42],
    ['fractional context_window', 'context_window', 8192.5],
    ['temperature below minimum', 'temperature', -0.1],
    ['temperature above maximum', 'temperature', 2.1],
    ['fractional max_tokens', 'max_tokens', 1024.5],
    ['scalar handoffs', 'handoffs', 'reviewer'],
    ['handoff missing label', 'handoffs', [{ agent: 'reviewer', prompt: 'Review.' }]],
    ['handoff missing agent', 'handoffs', [{ label: 'Review', prompt: 'Review.' }]],
    ['handoff missing prompt', 'handoffs', [{ label: 'Review', agent: 'reviewer' }]],
    [
      'non-boolean handoff send',
      'handoffs',
      [{ label: 'Review', agent: 'reviewer', prompt: 'Review.', send: 'false' }],
    ],
  ])('rejects %s', (_label, field, value) => {
    const frontmatter = { ...validProfile };
    if (value === undefined) delete frontmatter[field];
    else frontmatter[field] = value;
    expect(validateProfile(frontmatter)).toBe(false);
  });
});
