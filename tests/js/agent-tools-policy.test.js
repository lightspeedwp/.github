/**
 * Agent tool-permission policy (GIT-2878, PR #4193).
 *
 * Claude Code gives a subagent every available tool when `tools` is omitted, so a profile
 * that says it only plans, tests or coordinates must list its tools explicitly. The GitHub MCP
 * server also retired `create_issue`, `update_issue` and `get_issue` in favour of
 * `issue_write` and `issue_read`; an allowlist naming the old tools silently loses access.
 * Both mistakes were found one profile at a time in review, so they are checked for every
 * root profile here.
 *
 * Scope: root profiles only (`agents/<name>.agent.md`), the same set `npm run validate:agents`
 * checks and the canonical location in spec 014 FR-002. The 47 `*.agent.md` files inside
 * implementation folders (for example `agents/meta-agent/`) predate that contract and have no
 * explicit tools lists yet, so including them would fail on existing content; bring them under
 * this policy when each is migrated to a root profile.
 *
 * Why Producer and QA hold no Edit/Write (Claude Code docs, checked 2026-12-04):
 * - `tools` cannot limit Edit to a path or Bash to a command; only whole tools are listed.
 * - A subagent-scoped PreToolUse hook could enforce a path rule, but plugin-distributed
 *   subagents ignore `hooks`, `mcpServers` and `permissionMode`, and these profiles ship in
 *   the `lightspeed-agents` marketplace plugin, so a hook would not be enforced there.
 * - Path-scoped `Edit(docs/**)` permission rules live in settings.json and apply to the whole
 *   session, not to one agent.
 * - The documented read-only reviewer pattern is an explicit list without Edit/Write; Bash
 *   can still change files, so these profiles state that file changes go through Dev.
 * - `Agent(a, b)` in `tools` is documented, but only takes effect when the profile runs as
 *   the main thread (`claude --agent`); a subagent definition ignores the type list.
 */

import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';

const repoRoot = path.resolve(__dirname, '../..');
const agentsDir = path.join(repoRoot, 'agents');

const RETIRED_GITHUB_TOOLS = ['create_issue', 'update_issue', 'get_issue'];
// File-editing identifiers for Claude Code and for GitHub Copilot / VS Code.
const FILE_EDIT_TOOLS = [
  'Edit',
  'MultiEdit',
  'Write',
  'NotebookEdit',
  'edit',
  'edit/editFiles',
  'editFiles',
  'new',
  'runNotebooks',
];
// Anything that can change files, including running commands.
const COMMAND_TOOLS = [
  'Bash',
  'execute',
  'execute/runInTerminal',
  'execute/runTask',
  'execute/runTests',
  'shell',
  'powershell',
  'runCommands',
  'runTasks',
  'runTests',
];
const MUTATING_TOOLS = [...FILE_EDIT_TOOLS, ...COMMAND_TOOLS];
// Merging stays with a human: an agent cannot give the human approval or perform the merge
// (Ash's 2027 agent PRD, \"Independent peer review and QA gatekeeping\"). Checked in every provider form.
const MERGE_TOOL = 'merge_pull_request';

// A GitHub MCP tool reduced to its bare name from any provider form: `name`,
// `mcp__github__name` (Claude Code) or `github/name` (Copilot / VS Code).
function githubToolName(tool) {
  const lower = tool.toLowerCase();
  for (const prefix of ['mcp__github__', 'github/']) {
    if (lower.startsWith(prefix)) return lower.slice(prefix.length);
  }
  return lower;
}
const isMergeTool = (tool) => githubToolName(tool) === MERGE_TOOL;
const isRetiredTool = (tool) => RETIRED_GITHUB_TOOLS.includes(githubToolName(tool));
// Wildcards that grant every tool of the GitHub server (or every tool), merge included.
const GITHUB_WILDCARDS = ['*', 'mcp__github', 'mcp__github__*', 'github/*'];
// Any wildcard widens a profile when a pinned server later adds a tool, so tools are named.
// MCP servers whose tools profiles use. A bare server entry grants every tool the server exposes:
// `mcp__github` in Claude Code, and the server's own name in Copilot, just as a `*` does.
const MCP_SERVERS = ['github', 'playwright', 'context7', 'chrome-devtools', 'sequential-thinking'];
const grantsWholeServer = (tool) =>
  /^mcp__(?!.*__)[a-z0-9_-]+$/i.test(tool) || MCP_SERVERS.includes(tool.toLowerCase());
const hasWildcard = (tool) => tool.includes('*') || grantsWholeServer(tool);

// Profiles whose own text says they never change files; they must not hold a mutating tool.
const READ_ONLY_PROFILES = {
  'tech-debt-remediation-plan.agent.md': MUTATING_TOOLS,
  // Producer has no file-editing tool and no shell, so "cannot merge" is true of the profile;
  // QA may run tests through a shell but must not edit files.
  'ai-team-producer.agent.md': MUTATING_TOOLS,
  'ai-team-qa.agent.md': FILE_EDIT_TOOLS,
};

function frontmatterOf(file) {
  const text = fs.readFileSync(file, 'utf8');
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  return match ? match[1] : '';
}

/**
 * Top-level `tools` array of a profile's frontmatter, parsed as YAML so quotes, trailing
 * comments and flow lists are handled as the loader sees them. Null when absent.
 */
function toolsOf(frontmatter) {
  const data = yaml.load(frontmatter);
  if (!data || !Array.isArray(data.tools)) return null;
  return data.tools.map((tool) => String(tool).trim());
}

// Copilot tool aliases are case-insensitive, so `Shell`, `POWERSHELL` and `EDIT` mean the same as
// `shell`, `powershell` and `edit`. Compare in lower case so a different spelling cannot slip past.
// Group aliases whose qualified members are the same capability: `edit/createFile` is `edit`, and
// `execute/createAndRunTask` is `execute`. A forbidden group forbids its members too.
const GROUP_ALIASES = ['edit', 'execute'];
const inList = (list, tool) =>
  list.some((entry) => {
    const name = entry.toLowerCase();
    const candidate = tool.toLowerCase();
    return name === candidate || (GROUP_ALIASES.includes(name) && candidate.startsWith(`${name}/`));
  });

// Claude Code built-in tools and the Copilot alias each one is paired with. Repository policy for all
// eight pairings, so a profile reads the same on both platforms (FR-002); it is not a platform
// requirement, because Copilot lists these Claude names as compatible aliases and compares names
// without case (`Agent` matches `agent`).
const COPILOT_ALIAS = {
  Read: 'read',
  Grep: 'search',
  Glob: 'search',
  Edit: 'edit',
  Write: 'edit',
  Bash: 'execute',
  WebFetch: 'web',
  Agent: 'agent',
};

// Copilot matches tool names without case, so `Read` and `read` are the same word to it, but they
// are two different entries to Claude Code. The alias must therefore be a separate entry: the
// Claude Code spelling itself never counts, or `Read` would satisfy its own check.
const isClaudeTool = (tool) => Boolean(COPILOT_ALIAS[tool.replace(/\(.*$/, '')]);

// The alias, or a member of its tool set (`edit/editFiles`), counts; names compare without case.
const hasAlias = (tools, alias) =>
  tools
    .filter((tool) => !isClaudeTool(tool))
    .some((tool) => {
      const name = tool.toLowerCase();
      return name === alias || name.startsWith(`${alias}/`);
    });

// Claude Code tools in the list whose Copilot alias is absent. `Agent(a, b)` is `Agent` with a
// type list, so a trailing parenthesis is ignored.
const missingCopilotAliases = (tools) =>
  [
    ...new Set(
      tools
        .map((tool) => tool.replace(/\(.*$/, ''))
        .filter((name) => COPILOT_ALIAS[name] && !hasAlias(tools, COPILOT_ALIAS[name]))
    ),
  ].sort();

// A root profile must declare `tools`: with the property absent the host grants every tool.
function requireTools(file) {
  const tools = toolsOf(frontmatterOf(file));
  expect(tools).not.toBeNull();
  return tools;
}

const agentFiles = fs
  .readdirSync(agentsDir)
  .filter((name) => name.endsWith('.agent.md'))
  .map((name) => ({ name, file: path.join(agentsDir, name) }));

describe('Copilot alias check', () => {
  it('reports a Claude Code tool with no alias, once, sorted', () => {
    expect(missingCopilotAliases(['Read', 'Grep', 'Glob', 'Bash', 'WebFetch', 'Agent'])).toEqual([
      'Agent',
      'Bash',
      'Glob',
      'Grep',
      'Read',
      'WebFetch',
    ]);
  });

  it('accepts the alias or a member of its tool set, in any case', () => {
    expect(
      missingCopilotAliases(['Read', 'READ', 'Grep', 'search', 'Edit', 'Write', 'edit/editFiles'])
    ).toEqual([]);
  });

  it('shares one alias between Grep and Glob, and between Edit and Write', () => {
    expect(missingCopilotAliases(['Grep', 'Glob', 'search'])).toEqual([]);
    expect(missingCopilotAliases(['Edit', 'Write'])).toEqual(['Edit', 'Write']);
  });

  it('ignores an Agent type list and tools that have no Claude Code built-in name', () => {
    expect(missingCopilotAliases(['Agent(a, b)', 'agent', 'mcp__github__issue_read'])).toEqual([]);
    expect(missingCopilotAliases(['Agent(a, b)'])).toEqual(['Agent']);
  });
});

describe('whole-server grants', () => {
  test.each([
    'mcp__github',
    'mcp__chrome-devtools',
    'mcp__chrome_devtools',
    'mcp__my_server',
    'github',
    'playwright',
  ])('treats %s as a grant of every tool', (entry) => expect(grantsWholeServer(entry)).toBe(true));

  test.each([
    'mcp__github__issue_read',
    'mcp__chrome_devtools__browser_click',
    'mcp__playwright__browser_navigate',
    'github/issue_read',
  ])('treats the named tool %s as specific', (entry) =>
    expect(grantsWholeServer(entry)).toBe(false)
  );
});

describe('tool list parsing', () => {
  it('reads quoted names, trailing comments and flow lists as YAML does', () => {
    expect(
      toolsOf('name: x\ntools:\n  - \'Edit\'\n  - "mcp__github__get_issue"\n  - Read\n')
    ).toEqual(['Edit', 'mcp__github__get_issue', 'Read']);
    expect(toolsOf('name: x\ntools:\n  - Edit # may change files\n  - Read\n')).toEqual([
      'Edit',
      'Read',
    ]);
    expect(toolsOf("name: x\ntools: ['Write', Bash]\n")).toEqual(['Write', 'Bash']);
    expect(toolsOf('name: x\n')).toBeNull();
  });

  it('still flags a forbidden tool written with a comment', () => {
    const tools = toolsOf('name: x\ntools:\n  - Edit # explanation\n') || [];
    expect(tools.filter((tool) => inList(MUTATING_TOOLS, tool))).toEqual(['Edit']);
  });

  it('flags command-execution identifiers from both providers', () => {
    const tools =
      toolsOf('name: x\ntools:\n  - execute\n  - execute/runInTerminal\n  - Read\n') || [];
    expect(tools.filter((tool) => inList(MUTATING_TOOLS, tool))).toEqual([
      'execute',
      'execute/runInTerminal',
    ]);
  });

  it('flags qualified members of a forbidden group, not only the group alias', () => {
    const tools =
      toolsOf(
        'name: x\ntools:\n  - edit/createFile\n  - execute/createAndRunTask\n  - search/codebase\n  - Read\n'
      ) || [];
    expect(tools.filter((tool) => inList(MUTATING_TOOLS, tool))).toEqual([
      'edit/createFile',
      'execute/createAndRunTask',
    ]);
    // QA may run commands, so only its file-editing group is forbidden.
    expect(tools.filter((tool) => inList(FILE_EDIT_TOOLS, tool))).toEqual(['edit/createFile']);
  });

  it('flags MultiEdit as a file-editing tool', () => {
    const tools = toolsOf('name: x\ntools:\n  - Read\n  - read\n  - MultiEdit\n') || [];
    expect(tools.filter((tool) => inList(MUTATING_TOOLS, tool))).toEqual(['MultiEdit']);
    expect(tools.filter((tool) => inList(FILE_EDIT_TOOLS, tool))).toEqual(['MultiEdit']);
  });

  it('flags the qualified execute/runTests identifier as a command tool', () => {
    const tools = toolsOf('name: x\ntools:\n  - execute/runTests\n  - Read\n') || [];
    expect(tools.filter((tool) => inList(MUTATING_TOOLS, tool))).toEqual(['execute/runTests']);
  });

  it('flags retired GitHub tool names written bare or with the mcp prefix', () => {
    const tools =
      toolsOf(
        'name: x\ntools:\n  - create_issue\n  - mcp__github__get_issue\n  - issue_write\n  - issue_read\n'
      ) || [];
    expect(tools.filter(isRetiredTool)).toEqual(['create_issue', 'mcp__github__get_issue']);
  });

  it('flags retired GitHub tool names in the github/ namespace and keeps the current ones valid', () => {
    const tools =
      toolsOf(
        'name: x\ntools:\n  - github/get_issue\n  - github/create_issue\n  - github/update_issue\n  - github/issue_read\n  - github/issue_write\n  - mcp__github__issue_read\n'
      ) || [];
    expect(tools.filter(isRetiredTool)).toEqual([
      'github/get_issue',
      'github/create_issue',
      'github/update_issue',
    ]);
  });

  it('flags a merge tool written in any provider form', () => {
    const tools =
      toolsOf(
        'name: x\ntools:\n  - merge_pull_request\n  - mcp__github__merge_pull_request\n  - github/merge_pull_request\n  - mcp__github__create_pull_request\n'
      ) || [];
    expect(tools.filter(isMergeTool)).toHaveLength(3);
  });

  it('treats every wildcard as a violation, including those of non-GitHub servers', () => {
    const tools =
      toolsOf('name: x\ntools:\n  - mcp__playwright__*\n  - chrome-devtools/*\n  - Read\n') || [];
    expect(tools.filter(hasWildcard)).toEqual(['mcp__playwright__*', 'chrome-devtools/*']);
  });

  it('compares tool names without regard to case', () => {
    const tools =
      toolsOf('name: x\ntools:\n  - Shell\n  - POWERSHELL\n  - Execute\n  - EDIT\n  - Read\n') ||
      [];
    expect(tools.filter((tool) => inList(MUTATING_TOOLS, tool))).toEqual([
      'Shell',
      'POWERSHELL',
      'Execute',
      'EDIT',
    ]);
    expect(
      ['GitHub/Merge_Pull_Request', 'MCP__GITHUB__GET_ISSUE'].map((t) => [
        isMergeTool(t),
        isRetiredTool(t),
      ])
    ).toEqual([
      [true, false],
      [false, true],
    ]);
  });

  it('treats a bare MCP server entry as a wildcard in either provider form', () => {
    const tools =
      toolsOf(
        'name: x\ntools:\n  - mcp__github\n  - GitHub\n  - mcp__playwright__browser_click\n  - playwright/browser_click\n  - Read\n'
      ) || [];
    expect(tools.filter(hasWildcard)).toEqual(['mcp__github', 'GitHub']);
  });

  it('flags the shell and powershell aliases of execute', () => {
    const tools = toolsOf('name: x\ntools:\n  - shell\n  - powershell\n  - Read\n') || [];
    expect(tools.filter((tool) => inList(MUTATING_TOOLS, tool))).toEqual(['shell', 'powershell']);
  });

  it('treats a wildcard that reaches the GitHub server as a violation', () => {
    const tools =
      toolsOf(
        'name: x\ntools:\n  - github/*\n  - mcp__github__*\n  - mcp__playwright__*\n  - chrome-devtools/*\n  - "*"\n'
      ) || [];
    expect(tools.filter((tool) => GITHUB_WILDCARDS.includes(tool))).toEqual([
      'github/*',
      'mcp__github__*',
      '*',
    ]);
  });

  it('treats the all-tools wildcard as a violation for restricted profiles', () => {
    expect(toolsOf("name: x\ntools: ['*']\n")).toContain('*');
    expect(toolsOf('name: x\ntools:\n  - "*"\n')).toContain('*');
  });

  it('flags Copilot file-editing identifiers as well as Claude Code names', () => {
    const tools = toolsOf('name: x\ntools:\n  - edit/editFiles\n  - new\n  - Bash\n') || [];
    expect(tools.filter((tool) => inList(FILE_EDIT_TOOLS, tool))).toEqual([
      'edit/editFiles',
      'new',
    ]);
  });
});

describe('agent tool permissions', () => {
  it.each(agentFiles)('$name declares an explicit tools list', ({ file }) => {
    expect(toolsOf(frontmatterOf(file))).not.toBeNull();
  });

  it.each(agentFiles)(
    '$name gives every Claude Code tool its Copilot alias (portable across both)',
    ({ file }) => {
      expect(missingCopilotAliases(requireTools(file))).toEqual([]);
    }
  );

  it.each(agentFiles)('$name holds no merge tool (a human merges)', ({ file }) => {
    const tools = requireTools(file);
    expect(tools.filter(isMergeTool)).toEqual([]);
  });

  it.each(agentFiles)(
    '$name names every tool: no wildcard or whole-server entry, so a server upgrade cannot widen it',
    ({ file }) => {
      const tools = requireTools(file);
      expect(tools.filter(hasWildcard)).toEqual([]);
    }
  );

  it.each(agentFiles)('$name does not allow retired GitHub MCP tools', ({ file }) => {
    const tools = requireTools(file);
    expect(tools.filter(isRetiredTool)).toEqual([]);
  });

  it.each(Object.entries(READ_ONLY_PROFILES))(
    '%s holds no file-mutating tool',
    (name, forbidden) => {
      const tools = requireTools(path.join(agentsDir, name));
      expect(tools).not.toContain('*');
      expect(tools.filter((tool) => inList(forbidden, tool))).toEqual([]);
    }
  );
});

describe('.vscode/mcp.json', () => {
  const text = fs.readFileSync(path.join(repoRoot, '.vscode', 'mcp.json'), 'utf8');
  const config = JSON.parse(text);

  it('uses the official GitHub MCP server, which exposes issue_read and issue_write', () => {
    expect(config.servers.github.url).toBe('https://api.githubcopilot.com/mcp/');
    expect(text).not.toContain('@modelcontextprotocol/server-github');
  });

  it('never offers the merge tool and enables the actions toolset the profile needs', () => {
    const { headers } = config.servers.github;
    expect(headers['X-MCP-Exclude-Tools'].split(',').map((name) => name.trim())).toContain(
      MERGE_TOOL
    );
    expect(headers['X-MCP-Toolsets'].split(',').map((name) => name.trim())).toEqual(
      expect.arrayContaining(['issues', 'pull_requests', 'actions'])
    );
  });

  it('prompts for the token instead of storing one', () => {
    expect(config.servers.github.headers.Authorization).toBe('Bearer ${input:github_mcp_pat}');
    expect(config.inputs.find((input) => input.id === 'github_mcp_pat').password).toBe(true);
    expect(text).not.toMatch(/gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/);
  });
});
