import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@jest/globals';
import { adjustLinks, collectChanges, normaliseProfile } from '../normalize-agent-profiles.cjs';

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
      '[README](README.md)\n[Rules](../../../instructions/rules.md)\n[Web](https://example.com)';

    expect(adjustLinks(body, oldDirectory, newDirectory)).toBe(
      '[README](example-agent/README.md)\n[Rules](../../instructions/rules.md)\n[Web](https://example.com)'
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
