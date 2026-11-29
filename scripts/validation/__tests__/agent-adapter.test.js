/**
 * Guards the Claude adapter against profile drift. The expected list comes from
 * the canonical root profiles, not a copied fixture, so adding or removing a
 * profile fails until the explicit plugin manifest is updated.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const YAML = require('yaml');

const claudeBuiltInTools = new Set([
  'AskUserQuestion',
  'Bash',
  'Edit',
  'ExitPlanMode',
  'Glob',
  'Grep',
  'KillShell',
  'MultiEdit',
  'NotebookEdit',
  'Read',
  'Skill',
  'SlashCommand',
  'Task',
  'TodoWrite',
  'WebFetch',
  'WebSearch',
  'Write',
]);
const claudeMcpToolPattern = /^mcp__[A-Za-z0-9_-]+__[A-Za-z0-9_.-]+$/;
const isClaudeResolvableTool = (tool) =>
  typeof tool === 'string' && (claudeBuiltInTools.has(tool) || claudeMcpToolPattern.test(tool));
const parseFrontmatter = (content) => {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) {
    throw new Error('Agent profile has no frontmatter block');
  }
  return YAML.parse(match[1]);
};
const allUnknownToolsFixture = `---
name: Unknown tools fixture
tools:
  - search/codebase
  - read/problems
  - edit/editFiles
---

# Unknown tools fixture
`;

const repositoryRoot = path.resolve(__dirname, '../../..');
const agentsRoot = path.join(repositoryRoot, 'agents');
const adapter = JSON.parse(
  fs.readFileSync(path.join(agentsRoot, '.claude-plugin', 'plugin.json'), 'utf8')
);
const marketplace = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, '.claude-plugin', 'marketplace.json'), 'utf8')
);
const rootProfiles = fs
  .readdirSync(agentsRoot, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith('.agent.md'))
  .map((entry) => `./${entry.name}`)
  .sort();
const claudeAdapterProfiles = ['./adapters/claude/plan.agent.md'];
const expectedAgentPaths = [
  ...rootProfiles.filter((profile) => profile !== './plan.agent.md'),
  ...claudeAdapterProfiles,
].sort();

describe('Claude agent adapter', () => {
  it('maps every root profile exactly once', () => {
    expect(rootProfiles.length).toBeGreaterThan(0);
    expect(Array.isArray(adapter.agents)).toBe(true);
    expect([...adapter.agents].sort()).toEqual(expectedAgentPaths);
    expect(new Set(adapter.agents).size).toBe(adapter.agents.length);
  });

  it('lists only direct canonical profiles and the approved Claude adapter', () => {
    for (const agentPath of adapter.agents) {
      expect(
        /^\.\/[^/]+\.agent\.md$/.test(agentPath) || claudeAdapterProfiles.includes(agentPath)
      ).toBe(true);
      expect(fs.statSync(path.join(agentsRoot, agentPath)).isFile()).toBe(true);
    }
  });

  it('requires a Claude-resolvable tool for every exported explicit tools list', () => {
    const exportedRootProfiles = adapter.agents.filter((agentPath) =>
      /^\.\/[^/]+\.agent\.md$/.test(agentPath)
    );
    const invalidProfiles = [...exportedRootProfiles, ...claudeAdapterProfiles].filter(
      (agentPath) => {
        const content = fs.readFileSync(path.join(agentsRoot, agentPath), 'utf8');
        const frontmatter = parseFrontmatter(content);
        if (!Object.prototype.hasOwnProperty.call(frontmatter, 'tools')) {
          return false;
        }
        return !Array.isArray(frontmatter.tools) || !frontmatter.tools.some(isClaudeResolvableTool);
      }
    );

    expect(invalidProfiles).toEqual([]);
  });

  it('gives the linting profile a Claude shell tool so it can run its lint checks', () => {
    const content = fs.readFileSync(path.join(agentsRoot, 'linting-agent.agent.md'), 'utf8');
    const frontmatter = parseFrontmatter(content);

    expect(adapter.agents).toContain('./linting-agent.agent.md');
    expect(frontmatter.tools).toEqual(expect.arrayContaining(['Read', 'Bash']));
  });

  it('gives every TDD profile the Claude tools needed to implement and test changes', () => {
    const requiredTools = ['Edit', 'Write', 'Bash'];
    const tddProfiles = ['tdd-green', 'tdd-red', 'tdd-refactor'];

    for (const profile of tddProfiles) {
      const content = fs.readFileSync(path.join(agentsRoot, `${profile}.agent.md`), 'utf8');
      const frontmatter = parseFrontmatter(content);

      expect(frontmatter.tools).toEqual(expect.arrayContaining(requiredTools));
    }
  });

  it('gives the release profile the Claude tools needed to validate and publish', () => {
    const content = fs.readFileSync(path.join(agentsRoot, 'release-agent.agent.md'), 'utf8');
    const frontmatter = parseFrontmatter(content);

    expect(frontmatter.tools).toEqual(
      expect.arrayContaining(['Read', 'Bash', 'Edit', 'Write', 'Grep', 'Glob'])
    );
  });

  it('rejects a fixture whose tools list contains only unknown identifiers', () => {
    const frontmatter = parseFrontmatter(allUnknownToolsFixture);

    expect(frontmatter.tools.some(isClaudeResolvableTool)).toBe(false);
  });

  it('recognises Claude built-ins and fully qualified MCP tool names', () => {
    expect(isClaudeResolvableTool('Read')).toBe(true);
    expect(isClaudeResolvableTool('mcp__github__get_issue')).toBe(true);
    expect(isClaudeResolvableTool('mcp__github')).toBe(false);
  });

  it('keeps the planning adapter restricted to Claude tool names', () => {
    const adapterPath = path.join(agentsRoot, 'adapters/claude/plan.agent.md');
    const content = fs.readFileSync(adapterPath, 'utf8');
    const frontmatter = parseFrontmatter(content);
    expect(frontmatter.tools).toEqual(['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch']);
  });

  it('resolves the canonical planning profile from a relocated plugin root', () => {
    const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-agent-adapter-'));
    const installedPluginRoot = path.join(temporaryRoot, 'installed-plugin');
    const outsideRepository = path.join(temporaryRoot, 'outside-repository');
    const originalCwd = process.cwd();

    try {
      fs.cpSync(agentsRoot, installedPluginRoot, { recursive: true });
      fs.mkdirSync(outsideRepository);
      process.chdir(outsideRepository);

      expect(process.cwd()).toBe(outsideRepository);
      const content = fs.readFileSync(
        path.join(installedPluginRoot, 'adapters/claude/plan.agent.md'),
        'utf8'
      );
      const canonicalReference = '${CLAUDE_PLUGIN_ROOT}/plan.agent.md';
      expect(content).toContain(canonicalReference);

      const resolvedPromptPath = path.resolve(
        canonicalReference.replace('${CLAUDE_PLUGIN_ROOT}', installedPluginRoot)
      );
      expect(fs.readFileSync(resolvedPromptPath, 'utf8')).toBe(
        fs.readFileSync(path.join(agentsRoot, 'plan.agent.md'), 'utf8')
      );
    } finally {
      process.chdir(originalCwd);
      fs.rmSync(temporaryRoot, { recursive: true, force: true });
    }
  });

  it('excludes legacy AGENT.md files and templates', () => {
    const excludedPaths = adapter.agents.filter(
      (agentPath) =>
        /(^|\/)AGENT\.md$/i.test(agentPath) ||
        /(^|\/)templates?\//i.test(agentPath) ||
        /(^|\/)[^/]*\.template\.md$/i.test(agentPath)
    );

    expect(excludedPaths).toEqual([]);
  });
});

describe('Claude agent marketplace', () => {
  it('identifies the marketplace and its owner', () => {
    expect(marketplace.name).toBe('lightspeed-agent-marketplace');
    expect(marketplace.owner).toEqual({ name: 'LightSpeed Team' });
    expect(Array.isArray(marketplace.plugins)).toBe(true);
  });

  it('resolves the named adapter from ./agents exactly once', () => {
    const adapterEntries = marketplace.plugins.filter((plugin) => plugin.name === adapter.name);

    expect(adapter.name).toBe('lightspeed-agents');
    expect(adapterEntries).toHaveLength(1);
    expect(adapterEntries[0].source).toBe('./agents');
    expect(path.resolve(repositoryRoot, adapterEntries[0].source)).toBe(agentsRoot);
  });
});

describe('Claude adapter documentation workflow', () => {
  const workflow = YAML.parse(
    fs.readFileSync(path.join(repositoryRoot, '.github/workflows/documentation.yml'), 'utf8')
  );
  const job = workflow.jobs['claude-agent-adapter'];

  it('pins Claude Code 2.1.332 and validates only the adapter and root marketplace', () => {
    expect(job).toBeDefined();
    const installStep = job.steps.find((step) => step.name === 'Install Claude Code 2.1.332');
    const validationCommands = job.steps
      .filter((step) => typeof step.run === 'string' && step.run.includes('claude plugin validate'))
      .map((step) => step.run.trim());

    expect(installStep.run).toContain('@anthropic-ai/claude-code@2.1.332');
    expect(installStep.run).toContain('--include=optional');
    expect(installStep.run).toContain('--foreground-scripts');
    expect(installStep.run).not.toContain('@latest');
    expect(validationCommands).toEqual([
      'claude plugin validate agents --strict --json',
      'claude plugin validate .claude-plugin/marketplace.json --strict --json',
    ]);
  });

  it('triggers for root marketplace changes', () => {
    expect(workflow.on.pull_request.paths).toContain('.claude-plugin/**');
    expect(workflow.on.push.paths).toContain('.claude-plugin/**');
  });
});
