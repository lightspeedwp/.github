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
  'runCommands',
  'runTasks',
  'runTests',
];
const MUTATING_TOOLS = [...FILE_EDIT_TOOLS, ...COMMAND_TOOLS];
// Merging stays with a human: an agent cannot give the human approval or perform the merge
// (Ash's 2027 agent PRD, \"Independent peer review and QA gatekeeping\"). Checked in every provider form.
const MERGE_TOOLS = [
  'merge_pull_request',
  'mcp__github__merge_pull_request',
  'github/merge_pull_request',
];

// Profiles whose own text says they never change files; they must not hold a mutating tool.
const READ_ONLY_PROFILES = {
  'tech-debt-remediation-plan.agent.md': MUTATING_TOOLS,
  // Producer and QA may run commands (git, gh, tests) but must not edit files.
  'ai-team-producer.agent.md': FILE_EDIT_TOOLS,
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

const agentFiles = fs
  .readdirSync(agentsDir)
  .filter((name) => name.endsWith('.agent.md'))
  .map((name) => ({ name, file: path.join(agentsDir, name) }));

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
    expect(tools.filter((tool) => MUTATING_TOOLS.includes(tool))).toEqual(['Edit']);
  });

  it('flags command-execution identifiers from both providers', () => {
    const tools =
      toolsOf('name: x\ntools:\n  - execute\n  - execute/runInTerminal\n  - Read\n') || [];
    expect(tools.filter((tool) => MUTATING_TOOLS.includes(tool))).toEqual([
      'execute',
      'execute/runInTerminal',
    ]);
  });

  it('flags retired GitHub tool names written bare or with the mcp prefix', () => {
    const tools =
      toolsOf(
        'name: x\ntools:\n  - create_issue\n  - mcp__github__get_issue\n  - issue_write\n  - issue_read\n'
      ) || [];
    const retired = tools.filter((tool) =>
      RETIRED_GITHUB_TOOLS.some((name) => tool === name || tool === `mcp__github__${name}`)
    );
    expect(retired).toEqual(['create_issue', 'mcp__github__get_issue']);
  });

  it('flags a merge tool written in any provider form', () => {
    const tools =
      toolsOf(
        'name: x\ntools:\n  - merge_pull_request\n  - mcp__github__merge_pull_request\n  - github/merge_pull_request\n  - mcp__github__create_pull_request\n'
      ) || [];
    expect(tools.filter((tool) => MERGE_TOOLS.includes(tool))).toHaveLength(3);
  });

  it('treats the all-tools wildcard as a violation for restricted profiles', () => {
    expect(toolsOf("name: x\ntools: ['*']\n")).toContain('*');
    expect(toolsOf('name: x\ntools:\n  - "*"\n')).toContain('*');
  });

  it('flags Copilot file-editing identifiers as well as Claude Code names', () => {
    const tools = toolsOf('name: x\ntools:\n  - edit/editFiles\n  - new\n  - Bash\n') || [];
    expect(tools.filter((tool) => FILE_EDIT_TOOLS.includes(tool))).toEqual([
      'edit/editFiles',
      'new',
    ]);
  });
});

describe('agent tool permissions', () => {
  it.each(agentFiles)('$name declares an explicit tools list', ({ file }) => {
    expect(toolsOf(frontmatterOf(file))).not.toBeNull();
  });

  it.each(agentFiles)('$name holds no merge tool (a human merges)', ({ file }) => {
    const tools = toolsOf(frontmatterOf(file)) || [];
    expect(tools.filter((tool) => MERGE_TOOLS.includes(tool))).toEqual([]);
  });

  it.each(agentFiles)('$name does not allow retired GitHub MCP tools', ({ file }) => {
    const tools = toolsOf(frontmatterOf(file)) || [];
    const retired = tools.filter((tool) =>
      RETIRED_GITHUB_TOOLS.some((name) => tool === name || tool === `mcp__github__${name}`)
    );
    expect(retired).toEqual([]);
  });

  it.each(Object.entries(READ_ONLY_PROFILES))(
    '%s holds no file-mutating tool',
    (name, forbidden) => {
      const tools = toolsOf(frontmatterOf(path.join(agentsDir, name))) || [];
      expect(tools).not.toContain('*');
      expect(tools.filter((tool) => forbidden.includes(tool))).toEqual([]);
    }
  );
});
