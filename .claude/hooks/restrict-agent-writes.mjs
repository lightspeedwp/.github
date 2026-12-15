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
import { resolve, relative, isAbsolute, sep, basename } from 'node:path';
import { readFileSync, realpathSync, lstatSync } from 'node:fs';

// Normalised names: the profile `name` ("Task Researcher Instructions") and the bare file-name form.
const RESTRICTED = new Set([
  'taskresearcher',
  'taskresearcherinstructions',
  'taskplanner',
  'taskplannerinstructions',
]);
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

// A plugin subagent reports a scoped identity such as `my-plugin:task-planner`.
const agent = normalise(
  String(input.agent_type ?? '')
    .split(':')
    .pop()
);
if (!RESTRICTED.has(agent)) process.exit(0);
if (!EDIT_TOOLS.has(input.tool_name)) process.exit(0);

const projectDir = resolve(process.env.CLAUDE_PROJECT_DIR || process.cwd());
const toolInput = input.tool_input || {};
// Check the path the tool actually edits: NotebookEdit takes notebook_path, the rest take file_path.
const target = input.tool_name === 'NotebookEdit' ? toolInput.notebook_path : toolInput.file_path;

if (!target || typeof target !== 'string') {
  deny(`${input.agent_type} may only write inside ${ALLOWED_DIR}/, and this call named no path.`);
}

// Claude Code passes absolute paths. A relative one would resolve against the hook's own working
// directory rather than the tool's, so it cannot be checked reliably: refuse it.
if (!isAbsolute(target)) {
  deny(
    `${input.agent_type} may only write inside ${ALLOWED_DIR}/ (refused: ${target}, which is not an absolute path).`
  );
}

// The write tool opens the path exactly as written, so `link/..` follows `link` before the `..`
// applies, while resolve() would fold it away and hide the escape. A legitimate target never needs
// a `..` segment, so refuse any.
if (target.split(/[\\/]+/).includes('..')) {
  deny(
    `${input.agent_type} may only write inside ${ALLOWED_DIR}/ (refused: ${target}, which contains a '..' segment).`
  );
}

// Resolve symbolic links on the deepest existing ancestor so a link inside
// .copilot-tracking/ cannot lead a write out of it.
function real(p) {
  let current = resolve(projectDir, p);
  const tail = [];
  for (;;) {
    try {
      return resolve(realpathSync(current), ...tail.reverse());
    } catch {
      // A dangling link has no target to check, so refuse it instead of ascending past it.
      if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) return null;
      const parent = resolve(current, '..');
      if (parent === current) return resolve(projectDir, p);
      tail.push(basename(current));
      current = parent;
    }
  }
}

const base = real(ALLOWED_DIR);
const resolved = real(target);
const rel = base === null || resolved === null ? '..' : relative(base, resolved);
const inside = rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);

if (!inside) {
  deny(
    `${input.agent_type} may only write inside ${ALLOWED_DIR}/ (refused: ${target}). ` +
      'Hand code and documentation changes to a profile that edits the repository.'
  );
}
process.exit(0);
