import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import yaml from 'js-yaml';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import {
  adjustLinks,
  applyChanges,
  collectChanges,
  normaliseProfile,
} from '../normalize-agent-profiles.cjs';

const temporaryDirectories = [];

function makeTree(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-profile-normalise-'));
  temporaryDirectories.push(root);
  for (const [relativePath, content] of Object.entries(files)) {
    const filePath = path.join(root, relativePath);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content);
  }
  return root;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

describe('normaliseProfile', () => {
  it('adds governance fields, converts tools and removes legacy provider fields', () => {
    const result = normaliseProfile({
      data: {
        name: 'sample-agent',
        description: 'Sample agent.',
        tools: 'Read, Grep',
        providers: ['claude'],
        capabilities: ['research'],
      },
      body: '# Sample Agent\n\nDo the work.\n',
      slug: 'sample-agent',
    });

    expect(result.errors).toEqual([]);
    expect(result.data).toMatchObject({
      name: 'sample-agent',
      description: 'Sample agent.',
      file_type: 'agent',
      title: 'Sample Agent',
      last_updated: '2026-11-27',
      tools: ['Read', 'Grep'],
    });
    expect(result.data).not.toHaveProperty('providers');
    expect(result.data).not.toHaveProperty('capabilities');
  });

  it('normalises colon-containing names and reports missing descriptions', () => {
    const result = normaliseProfile({
      data: { name: 'sample:agent' },
      body: '# Sample Agent\n',
      slug: 'sample-agent',
    });

    expect(result.data.name).toBe('sample-agent');
    expect(result.errors).toEqual(['sample-agent: description is required']);
  });

  it.each([
    ['created_date', '2026-02-30'],
    ['created_date', '2026-04-31'],
    ['last_updated', '2026-02-29'],
  ])('rejects the impossible %s date %s', (field, value) => {
    const result = normaliseProfile({
      data: { name: 'sample-agent', description: 'Sample agent.', [field]: value },
      body: '# Sample Agent\n',
      slug: 'sample-agent',
    });

    expect(result.errors).toEqual([`sample-agent: ${field} is not a valid calendar date`]);
    expect(result.data).not.toHaveProperty(field);
  });

  it('preserves a valid leap day and converts timestamps to calendar dates', () => {
    const result = normaliseProfile({
      data: {
        name: 'sample-agent',
        description: 'Sample agent.',
        created_date: '2024-02-29',
        last_updated: '2024-02-29T23:59:59.125-05:00',
      },
      body: '# Sample Agent\n',
      slug: 'sample-agent',
    });

    expect(result.errors).toEqual([]);
    expect(result.data.created_date).toBe('2024-02-29');
    expect(result.data.last_updated).toBe('2024-02-29');
  });

  it('converts valid Date values for created_date and last_updated', () => {
    const result = normaliseProfile({
      data: {
        name: 'sample-agent',
        description: 'Sample agent.',
        created_date: new Date('2024-02-29T12:00:00.000Z'),
        last_updated: new Date('2026-11-27T23:30:00.000Z'),
      },
      body: '# Sample Agent\n',
      slug: 'sample-agent',
    });

    expect(result.errors).toEqual([]);
    expect(result.data.created_date).toBe('2024-02-29');
    expect(result.data.last_updated).toBe('2026-11-27');
  });

  it('preserves an unquoted YAML last_updated Date', () => {
    const data = yaml.load('last_updated: 2026-11-27', { schema: yaml.YAML11_SCHEMA });
    expect(data.last_updated).toBeInstanceOf(Date);

    const result = normaliseProfile({
      data: { name: 'sample-agent', description: 'Sample agent.', ...data },
      body: '# Sample Agent\n',
      slug: 'sample-agent',
    });

    expect(result.errors).toEqual([]);
    expect(result.data.last_updated).toBe('2026-11-27');
  });

  it.each([
    ['created_date', new Date('invalid')],
    ['last_updated', new Date('invalid')],
    ['created_date', 20261127],
    ['last_updated', false],
    ['last_updated', { date: '2026-11-27' }],
  ])('rejects the invalid %s value %s', (field, value) => {
    const result = normaliseProfile({
      data: { name: 'sample-agent', description: 'Sample agent.', [field]: value },
      body: '# Sample Agent\n',
      slug: 'sample-agent',
    });

    expect(result.errors).toEqual([`sample-agent: ${field} is not a valid calendar date`]);
    expect(result.data).not.toHaveProperty(field);
  });

  it.each([undefined, null])('uses the default date for the %s last_updated value', (value) => {
    const result = normaliseProfile({
      data: { name: 'sample-agent', description: 'Sample agent.', last_updated: value },
      body: '# Sample Agent\n',
      slug: 'sample-agent',
    });

    expect(result.errors).toEqual([]);
    expect(result.data.last_updated).toBe('2026-11-27');
  });

  it.each([
    '2024-02-29T23:59:59Z',
    '2024-02-29T23:59Z',
    '2024-02-29t23:59:59z',
    '2024-02-29 23:59:59',
  ])('accepts the valid timestamp %s', (value) => {
    const result = normaliseProfile({
      data: { name: 'sample-agent', description: 'Sample agent.', last_updated: value },
      body: '# Sample Agent\n',
      slug: 'sample-agent',
    });

    expect(result.errors).toEqual([]);
    expect(result.data.last_updated).toBe('2024-02-29');
  });

  it.each([
    '2026-11-27T24:00:00Z',
    '2026-11-27T12:60:00Z',
    '2026-11-27T12:00:60Z',
    '2026-11-27T12:00:00+24:00',
    '2026-11-27T12:00:00+12:60',
    '2026-11-27T12:00:00+0100',
    '2026-11-27T12:00:00.Z',
    '2026-11-27T12:00:00Zjunk',
    '2026-11-27 trailing garbage',
  ])('rejects the malformed timestamp %s', (value) => {
    const result = normaliseProfile({
      data: { name: 'sample-agent', description: 'Sample agent.', last_updated: value },
      body: '# Sample Agent\n',
      slug: 'sample-agent',
    });

    expect(result.errors).toEqual(['sample-agent: last_updated is not a valid calendar date']);
    expect(result.data).not.toHaveProperty('last_updated');
  });
});

describe('adjustLinks', () => {
  it('rebases reference-style definitions while preserving external and fragment targets', () => {
    const oldDirectory = '/repo/agents/example-agent';
    const newDirectory = '/repo/agents';
    const body = [
      '[Implementation][impl]',
      '[Local][local]',
      '[Web][web]',
      '[Section][section]',
      '[Complex][complex]',
      '[FTP][ftp]',
      '',
      '[impl]: README.md',
      '[local]: <README.md#setup> "Implementation"',
      '[web]: https://example.com',
      '[section]: #overview',
      '[complex]: README.md#section?query',
      '[ftp]: ftp://example.com/file',
    ].join('\n');

    expect(adjustLinks(body, oldDirectory, newDirectory)).toBe(
      [
        '[Implementation][impl]',
        '[Local][local]',
        '[Web][web]',
        '[Section][section]',
        '[Complex][complex]',
        '[FTP][ftp]',
        '',
        '[impl]: example-agent/README.md',
        '[local]: <example-agent/README.md#setup> "Implementation"',
        '[web]: https://example.com',
        '[section]: #overview',
        '[complex]: example-agent/README.md#section?query',
        '[ftp]: ftp://example.com/file',
      ].join('\n')
    );
  });

  it('rewrites relative links when a legacy profile moves to the agents root', () => {
    const oldDirectory = '/repo/agents/example-agent';
    const newDirectory = '/repo/agents';
    const body =
      '[README](README.md)\n[Rules](../../../instructions/rules.md)\n[![Badge](badge.svg)](README.md)\n[Web](https://example.com)';

    expect(adjustLinks(body, oldDirectory, newDirectory)).toBe(
      '[README](example-agent/README.md)\n[Rules](../../instructions/rules.md)\n[![Badge](example-agent/badge.svg)](example-agent/README.md)\n[Web](https://example.com)'
    );
  });

  it('preserves angle-delimited inline destinations while rebasing their complete target', () => {
    const oldDirectory = '/repo/agents/example-agent';
    const newDirectory = '/repo/agents';
    const body = [
      '[Guide](<example/README.md>)',
      '[Guide with spaces](<example/My Guide.md#setup?view=full>)',
      '[Titled guide](<example/My Guide.md> "Implementation")',
      '[Web](<https://example.com/a guide>)',
      '[Section](<#overview>)',
      '[Local](README.md?mode=full#setup)',
      '[Web](https://example.com)',
      '[FTP](ftp://example.com/file)',
      '[Section](#overview)',
    ].join('\n');

    expect(adjustLinks(body, oldDirectory, newDirectory)).toBe(
      [
        '[Guide](<example-agent/example/README.md>)',
        '[Guide with spaces](<example-agent/example/My Guide.md#setup?view=full>)',
        '[Titled guide](<example-agent/example/My Guide.md> "Implementation")',
        '[Web](<https://example.com/a guide>)',
        '[Section](<#overview>)',
        '[Local](example-agent/README.md?mode=full#setup)',
        '[Web](https://example.com)',
        '[FTP](ftp://example.com/file)',
        '[Section](#overview)',
      ].join('\n')
    );
  });

  it.each([
    { style: 'double-quoted', title: '"Implementation"' },
    { style: 'single-quoted', title: "'Implementation'" },
    { style: 'parenthesised', title: '(Implementation)' },
  ])('rebases inline links with $style titles', ({ title }) => {
    const oldDirectory = '/repo/agents/example-agent';
    const newDirectory = '/repo/agents';

    expect(adjustLinks(`[Guide](README.md ${title})`, oldDirectory, newDirectory)).toBe(
      `[Guide](example-agent/README.md ${title})`
    );
  });

  it('rebases nested badge links while preserving titled angle and external destinations', () => {
    const oldDirectory = '/repo/agents/example-agent';
    const newDirectory = '/repo/agents';
    const body = [
      '[![Badge](badge.svg "Build status")](README.md \'Profile\')',
      '[![Guide](<local guide.svg> (Local guide))](<README.md#setup> "Local profile")',
      "[![Web](<https://example.com/badge.svg> 'External badge')](https://example.com (External profile))",
    ].join('\n');

    expect(adjustLinks(body, oldDirectory, newDirectory)).toBe(
      [
        '[![Badge](example-agent/badge.svg "Build status")](example-agent/README.md \'Profile\')',
        '[![Guide](<example-agent/local guide.svg> (Local guide))](<example-agent/README.md#setup> "Local profile")',
        "[![Web](<https://example.com/badge.svg> 'External badge')](https://example.com (External profile))",
      ].join('\n')
    );
  });

  it('maps legacy self-links before rebasing implementation and external destinations', () => {
    const oldDirectory = '/repo/agents/example-agent';
    const newDirectory = '/repo/agents';
    const body = [
      '[Self](AGENT.md#purpose)',
      '[Self with query](<./AGENT.md?view=full#details> "Profile")',
      '[Self reference][self]',
      '[README](README.md)',
      '[External](https://example.com/AGENT.md#purpose)',
      '',
      "[self]: <AGENT.md#overview> 'Overview'",
    ].join('\n');

    expect(adjustLinks(body, oldDirectory, newDirectory)).toBe(
      [
        '[Self](example-agent.agent.md#purpose)',
        '[Self with query](<example-agent.agent.md?view=full#details> "Profile")',
        '[Self reference][self]',
        '[README](example-agent/README.md)',
        '[External](https://example.com/AGENT.md#purpose)',
        '',
        "[self]: <example-agent.agent.md#overview> 'Overview'",
      ].join('\n')
    );
  });

  it.each([
    ['LF', '\n'],
    ['CRLF', '\r\n'],
  ])(
    'leaves fenced code links and definitions unchanged with %s line endings',
    (_style, newline) => {
      const oldDirectory = '/repo/agents/example-agent';
      const newDirectory = '/repo/agents';
      const body = [
        '[Before](README.md)',
        '```md',
        '[Example](README.md "Example")',
        '[![Badge](badge.svg)](<README.md#setup> "Badge")',
        '[ref]: <README.md#overview>',
        '`[Inline](README.md)`',
        '```',
        '~~~~',
        '[Still code](<README.md#setup> "Guide")',
        '~~~',
        '[Nested fence](README.md)',
        '~~~~',
        '[After](README.md)',
      ].join(newline);

      expect(adjustLinks(body, oldDirectory, newDirectory)).toBe(
        [
          '[Before](example-agent/README.md)',
          '```md',
          '[Example](README.md "Example")',
          '[![Badge](badge.svg)](<README.md#setup> "Badge")',
          '[ref]: <README.md#overview>',
          '`[Inline](README.md)`',
          '```',
          '~~~~',
          '[Still code](<README.md#setup> "Guide")',
          '~~~',
          '[Nested fence](README.md)',
          '~~~~',
          '[After](example-agent/README.md)',
        ].join(newline)
      );
    }
  );

  it('preserves backticks inside real link destinations', () => {
    const oldDirectory = '/repo/agents/example-agent';
    const newDirectory = '/repo/agents';
    const body = [
      '[Angle destination](<folder`name`part/README.md>)',
      '[Bare destination](folder`name`part/README.md)',
      '`[Code example](folder`name`part/README.md)`',
    ].join('\n');

    expect(adjustLinks(body, oldDirectory, newDirectory)).toBe(
      [
        '[Angle destination](<example-agent/folder`name`part/README.md>)',
        '[Bare destination](example-agent/folder`name`part/README.md)',
        '`[Code example](folder`name`part/README.md)`',
      ].join('\n')
    );
  });

  it('leaves inline code spans unchanged while rebasing surrounding Markdown nodes', () => {
    const oldDirectory = '/repo/agents/example-agent';
    const newDirectory = '/repo/agents';
    const body = [
      '`[Inline](README.md)`',
      '``[Inline](<README.md#setup> "Guide") ` [ref]: README.md``',
      '`[Multi\nline](README.md)`',
      '[Real](README.md "Guide")',
      '![Real badge](badge.svg)',
      '[ref]: README.md',
    ].join('\n');

    expect(adjustLinks(body, oldDirectory, newDirectory)).toBe(
      [
        '`[Inline](README.md)`',
        '``[Inline](<README.md#setup> "Guide") ` [ref]: README.md``',
        '`[Multi\nline](README.md)`',
        '[Real](example-agent/README.md "Guide")',
        '![Real badge](example-agent/badge.svg)',
        '[ref]: example-agent/README.md',
      ].join('\n')
    );
  });
});

describe('collectChanges', () => {
  it('leaves an already canonical root profile unchanged', () => {
    const root = makeTree({
      'agents/canonical-agent.agent.md':
        '---\nname: canonical-agent\ndescription: Canonical agent.\nfile_type: agent\ntitle: Canonical Agent\nlast_updated: "2026-11-27"\n---\n\n# Canonical Agent\n',
    });

    const result = collectChanges(root);

    expect(result.errors).toEqual([]);
    expect(result.changes).toEqual([]);
  });

  it('parses CRLF frontmatter and preserves the body during migration', () => {
    const root = makeTree({
      'agents/legacy-agent/AGENT.md': [
        '---',
        'name: Legacy Agent',
        'description: Legacy agent.',
        'file_type: documentation',
        'last_updated: "2026-11-27"',
        '---',
        '',
        '# Legacy Agent',
        '',
        '[Self](AGENT.md#purpose)',
        '[README](README.md)',
        '',
      ].join('\r\n'),
    });

    const result = collectChanges(root);

    expect(result.errors).toEqual([]);
    expect(result.changes).toHaveLength(1);
    const migration = result.changes[0];
    expect(migration.type).toBe('migrate');
    expect(migration.output).toContain('name: Legacy Agent');
    expect(migration.output).toContain('description: Legacy agent.');
    expect(migration.output).toContain('file_type: agent');
    expect(migration.output).toContain("last_updated: '2026-11-27'");
    expect(migration.output).toContain('implementation: agents/legacy-agent/');
    expect(migration.output).toContain(
      '# Legacy Agent\r\n\r\n[Self](legacy-agent.agent.md#purpose)\r\n[README](legacy-agent/README.md)\r\n'
    );
  });

  it('preserves double quotes in a valid single-quoted description', () => {
    const root = makeTree({
      'agents/canonical-agent.agent.md':
        '---\nname: canonical-agent\ndescription: \'Use "Read"\'\nfile_type: agent\ntitle: Canonical Agent\nlast_updated: "2026-11-27"\n---\n\n# Canonical Agent\n',
    });

    const result = collectChanges(root);

    expect(result.errors).toEqual([]);
    expect(result.changes).toEqual([]);
  });

  it('queues a root rewrite when YAML repairs leave canonical data unchanged', () => {
    const root = makeTree({
      'agents/canonical-agent.agent.md':
        '---\nname: canonical-agent\ndescription: Canonical agent.\nfile_type: agent\ntitle: Canonical Agent\ntags:- one\nlast_updated: "2026-11-27"\'\n---\n\n# Canonical Agent\n',
    });

    const result = collectChanges(root);

    expect(result.errors).toEqual([]);
    expect(result.changes).toHaveLength(1);
    expect(result.changes[0].type).toBe('update');
    expect(result.changes[0].output).toContain('tags:\n  - one');
    expect(result.changes[0].output).toContain("last_updated: '2026-11-27'");
  });

  it('does not queue updates or migrations for profiles with impossible dates', () => {
    const rootContent =
      '---\nname: root-agent\ndescription: Root agent.\ncreated_date: "2026-02-30"\n---\n\n# Root Agent\n';
    const legacyContent =
      '---\nname: Legacy Agent\ndescription: Legacy agent.\nlast_updated: "2026-04-31"\n---\n\n# Legacy Agent\n';
    const root = makeTree({
      'agents/root-agent.agent.md': rootContent,
      'agents/legacy-agent/AGENT.md': legacyContent,
    });

    const result = collectChanges(root);

    expect(result.errors).toEqual([
      'root-agent: created_date is not a valid calendar date',
      'legacy-agent: last_updated is not a valid calendar date',
    ]);
    expect(result.changes).toEqual([]);
    expect(fs.readFileSync(path.join(root, 'agents/root-agent.agent.md'), 'utf8')).toBe(
      rootContent
    );
    expect(fs.readFileSync(path.join(root, 'agents/legacy-agent/AGENT.md'), 'utf8')).toBe(
      legacyContent
    );
    expect(fs.existsSync(path.join(root, 'agents/legacy-agent.agent.md'))).toBe(false);
  });

  it('normalises a root profile and migrates a legacy folder profile', () => {
    const root = makeTree({
      'agents/root-agent.agent.md':
        '---\nname: root-agent\ndescription: Root agent.\n---\n\n# Root Agent\n',
      'agents/legacy-agent/AGENT.md':
        '---\nname: Legacy Agent\ndescription: Legacy agent.\nfile_type: documentation\n---\n\n# Legacy Agent\n\n[README](README.md)\n',
      'agents/legacy-agent/README.md': '# Legacy implementation\n',
    });

    const result = collectChanges(root);

    expect(result.errors).toEqual([]);
    expect(result.changes).toHaveLength(2);
    const migration = result.changes.find((change) => change.type === 'migrate');
    expect(migration.filePath).toBe(path.join(root, 'agents/legacy-agent.agent.md'));
    expect(migration.output).toContain('file_type: agent');
    expect(migration.output).toContain('implementation: agents/legacy-agent/');
    expect(migration.output).toContain('[README](legacy-agent/README.md)');
  });

  it('repairs known legacy YAML formatting defects during migration', () => {
    const root = makeTree({
      'agents/legacy-agent/AGENT.md':
        '---\nname: Legacy Agent\ndescription: Legacy agent.\ntags:- one\n  - two\nlast_updated: "2026-09-22"\'\n---\n\n# Legacy Agent\n',
    });

    const result = collectChanges(root);

    expect(result.errors).toEqual([]);
    expect(result.changes[0].output).toContain("last_updated: '2026-09-22'");
    expect(result.changes[0].output).toContain('tags:');
  });

  it('refuses to overwrite an existing canonical profile', () => {
    const root = makeTree({
      'agents/example-agent.agent.md':
        '---\nname: example-agent\ndescription: Existing.\nfile_type: agent\ntitle: Existing\nlast_updated: "2026-11-27"\n---\n\n# Existing\n',
      'agents/example-agent/AGENT.md':
        '---\nname: example-agent\ndescription: Legacy.\n---\n\n# Legacy\n',
    });

    const result = collectChanges(root);

    expect(result.errors).toContain('example-agent: canonical profile already exists');
    expect(result.changes.some((change) => change.type === 'migrate')).toBe(false);
  });
});

describe('applyChanges', () => {
  it('writes a normal update once', () => {
    const root = makeTree({
      'agents/root-agent.agent.md':
        '---\nname: root-agent\ndescription: Root agent.\n---\n\n# Root Agent\n',
    });
    const result = collectChanges(root);
    const writeSpy = jest.spyOn(fs, 'writeFileSync');

    try {
      applyChanges(result.changes);

      expect(writeSpy).toHaveBeenCalledTimes(1);
      expect(fs.readFileSync(result.changes[0].filePath, 'utf8')).toBe(result.changes[0].output);
    } finally {
      writeSpy.mockRestore();
    }
  });

  it('writes a migrated profile before deleting its legacy source', () => {
    const root = makeTree({
      'agents/legacy-agent/AGENT.md':
        '---\nname: Legacy Agent\ndescription: Legacy agent.\nfile_type: documentation\n---\n\n# Legacy Agent\n',
    });
    const result = collectChanges(root);
    const migration = result.changes[0];
    const writeSpy = jest.spyOn(fs, 'writeFileSync');
    const unlinkSpy = jest.spyOn(fs, 'unlinkSync');

    try {
      applyChanges(result.changes);

      expect(writeSpy).toHaveBeenCalledTimes(1);
      expect(unlinkSpy).toHaveBeenCalledWith(migration.legacyPath);
      expect(writeSpy.mock.invocationCallOrder[0]).toBeLessThan(
        unlinkSpy.mock.invocationCallOrder[0]
      );
      expect(fs.readFileSync(migration.filePath, 'utf8')).toBe(migration.output);
      expect(fs.existsSync(migration.legacyPath)).toBe(false);
    } finally {
      writeSpy.mockRestore();
      unlinkSpy.mockRestore();
    }
  });

  it('leaves the legacy source intact when the canonical write fails', () => {
    const legacyContent =
      '---\nname: Legacy Agent\ndescription: Legacy agent.\nfile_type: documentation\n---\n\n# Legacy Agent\n';
    const root = makeTree({ 'agents/legacy-agent/AGENT.md': legacyContent });
    const result = collectChanges(root);
    const migration = result.changes[0];
    const writeSpy = jest.spyOn(fs, 'writeFileSync').mockImplementationOnce(() => {
      throw new Error('simulated write failure');
    });
    const unlinkSpy = jest.spyOn(fs, 'unlinkSync');

    try {
      expect(() => applyChanges(result.changes)).toThrow('simulated write failure');

      expect(unlinkSpy).not.toHaveBeenCalled();
      expect(fs.readFileSync(migration.legacyPath, 'utf8')).toBe(legacyContent);
      expect(fs.existsSync(migration.filePath)).toBe(false);
    } finally {
      writeSpy.mockRestore();
      unlinkSpy.mockRestore();
    }
  });
});
