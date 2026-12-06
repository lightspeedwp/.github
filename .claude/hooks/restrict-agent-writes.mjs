#!/usr/bin/env node
/**
 * PreToolUse hook: keep the Task Researcher and Task Planner subagents inside
 * `.copilot-tracking/`.
 *
 * Those two profiles need a file-writing tool to produce their research and
 * plan documents, but a profile's `tools` list cannot scope Edit or Write to a
 * path. This hook adds the missing boundary: when the calling subagent is one of
 * them, an edit tool is allowed only for a path inside `<project>/.copilot-tracking/`.
 *
 * Every other agent, and the main session, is untouched. Exit 0 allows; exit 2
 * refuses and the stderr text is shown to the model.
 *
 * `agent_type` is the subagent's `name` frontmatter ("Task Researcher
 * Instructions"), verified against a live Claude Code run on 2026-12-06, so the
 * match is on a normalised name and tolerates the file-name form too.
 */
import { resolve, relative, isAbsolute, sep } from 'node:path';
import { readFileSync } from 'node:fs';

const RESTRICTED = ['taskresearcher', 'taskplanner'];
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const ALLOWED_DIR = '.copilot-tracking';

const normalise = (value) =>
  String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');

function deny(reason) {
  process.stderr.write(`${reason}\n`);
  process.exit(2);
}

let input;
try {
  input = JSON.parse(readFileSync(0, 'utf8'));
} catch {
  // Unreadable input is not a call we can attribute to a restricted agent.
  process.exit(0);
}

const agent = normalise(input.agent_type);
if (!RESTRICTED.some((name) => agent.startsWith(name))) process.exit(0);
if (!EDIT_TOOLS.has(input.tool_name)) process.exit(0);

const projectDir = resolve(process.env.CLAUDE_PROJECT_DIR || process.cwd());
const toolInput = input.tool_input || {};
const target = toolInput.file_path || toolInput.notebook_path;

if (!target || typeof target !== 'string') {
  deny(`${input.agent_type} may only write inside ${ALLOWED_DIR}/, and this call named no path.`);
}

const rel = relative(resolve(projectDir, ALLOWED_DIR), resolve(projectDir, target));
const inside =
  rel !== '' && !rel.startsWith('..') && !isAbsolute(rel) && !rel.split(sep).includes('..');

if (!inside) {
  deny(
    `${input.agent_type} may only write inside ${ALLOWED_DIR}/ (refused: ${target}). ` +
      'Hand code and documentation changes to a profile that edits the repository.'
  );
}
process.exit(0);
