const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const HOOK = path.join(ROOT, '.claude', 'hooks', 'restrict-agent-writes.mjs');

function run(payload, raw) {
  return spawnSync('node', [HOOK], {
    input: raw ?? JSON.stringify(payload),
    env: { ...process.env, CLAUDE_PROJECT_DIR: ROOT },
    encoding: 'utf8',
  });
}
const call = (agent, tool, input) => run({ agent_type: agent, tool_name: tool, tool_input: input });
const RESEARCHER = 'Task Researcher Instructions';

describe('restrict-agent-writes hook', () => {
  test.each([
    ['inside .copilot-tracking', { file_path: `${ROOT}/.copilot-tracking/research/a.md` }, 0],
    ['relative path', { file_path: '.copilot-tracking/plans/p.md' }, 2],
    ['outside the directory', { file_path: `${ROOT}/README.md` }, 2],
    ['dot-dot traversal', { file_path: `${ROOT}/.copilot-tracking/../README.md` }, 2],
    ['absolute elsewhere', { file_path: '/etc/passwd' }, 2],
    ['the directory itself', { file_path: `${ROOT}/.copilot-tracking` }, 2],
    ['sibling prefix', { file_path: `${ROOT}/.copilot-tracking-x/a.md` }, 2],
    ['missing path', {}, 2],
  ])('researcher write: %s', (_n, input, code) => {
    expect(call(RESEARCHER, 'Write', input).status).toBe(code);
  });

  test.each([
    'Task Planner Instructions',
    'my-plugin:task-planner',
    'lightspeedwp:Task Researcher Instructions',
    'task-planner',
    'task-researcher',
    'TASK PLANNER',
  ])('restricts name form %s', (name) => {
    expect(call(name, 'Edit', { file_path: `${ROOT}/x.md` }).status).toBe(2);
  });

  test('NotebookEdit uses notebook_path', () => {
    expect(call(RESEARCHER, 'NotebookEdit', { notebook_path: `${ROOT}/n.ipynb` }).status).toBe(2);
    expect(
      call(RESEARCHER, 'NotebookEdit', { notebook_path: `${ROOT}/.copilot-tracking/n.ipynb` })
        .status
    ).toBe(0);
  });

  test('other agents, the main session and non-edit tools are untouched', () => {
    expect(call('ai-team-dev', 'Write', { file_path: `${ROOT}/README.md` }).status).toBe(0);
    expect(run({ tool_name: 'Write', tool_input: { file_path: `${ROOT}/README.md` } }).status).toBe(
      0
    );
    expect(call(RESEARCHER, 'Read', { file_path: `${ROOT}/README.md` }).status).toBe(0);
  });

  test('a symbolic link inside .copilot-tracking cannot lead outside it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'raw-'));
    fs.mkdirSync(path.join(dir, '.copilot-tracking'));
    fs.mkdirSync(path.join(dir, 'src'));
    fs.symlinkSync(path.join(dir, 'src'), path.join(dir, '.copilot-tracking', 'link'));
    const at = (file_path) =>
      spawnSync('node', [HOOK], {
        input: JSON.stringify({
          agent_type: RESEARCHER,
          tool_name: 'Write',
          tool_input: { file_path },
        }),
        env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
        encoding: 'utf8',
      }).status;
    expect(at(path.join(dir, '.copilot-tracking', 'link', 'new.js'))).toBe(2);
    expect(at(path.join(dir, '.copilot-tracking', 'deep', 'new.md'))).toBe(0);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('a file name that merely starts with two dots is allowed, a parent segment is not', () => {
    expect(
      call(RESEARCHER, 'Write', { file_path: `${ROOT}/.copilot-tracking/..notes.md` }).status
    ).toBe(0);
    expect(call(RESEARCHER, 'Write', { file_path: `${ROOT}/.copilot-tracking/..` }).status).toBe(2);
  });

  test('only the exact profile names are restricted, not names that merely start with them', () => {
    const out = { file_path: `${ROOT}/README.md` };
    expect(call('Task Planner Instructions', 'Write', out).status).toBe(2);
    expect(call('task-planner', 'Write', out).status).toBe(2);
    expect(call('Task Planner Helper', 'Write', out).status).toBe(0);
    expect(call('Task Researcher Notes', 'Write', out).status).toBe(0);
    // The nested, read-only Copilot profile "Task Researcher Agent" has no edit tools to restrict.
    expect(call('Task Researcher Agent', 'Write', out).status).toBe(0);
  });

  test('a missing component directly below the filesystem root keeps its whole name', () => {
    // /zz-missing-root-dir/x.md must resolve to itself, not a truncated name, and be refused.
    expect(call(RESEARCHER, 'Write', { file_path: '/zz-missing-root-dir/x.md' }).status).toBe(2);
  });

  test('the path a tool really edits is the one checked', () => {
    const ok = `${ROOT}/.copilot-tracking/research/a.md`;
    const bad = `${ROOT}/README.md`;
    expect(call(RESEARCHER, 'NotebookEdit', { notebook_path: bad, file_path: ok }).status).toBe(2);
    expect(call(RESEARCHER, 'NotebookEdit', { notebook_path: ok, file_path: bad }).status).toBe(0);
    expect(call(RESEARCHER, 'Write', { file_path: bad, notebook_path: ok }).status).toBe(2);
  });

  test("a '..' segment is refused even when it follows a link that points outside", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'raw-'));
    fs.mkdirSync(path.join(dir, '.copilot-tracking'));
    fs.mkdirSync(path.join(dir, 'src', 'nested'), { recursive: true });
    fs.symlinkSync(path.join(dir, 'src', 'nested'), path.join(dir, '.copilot-tracking', 'link'));
    const at = (file_path) =>
      spawnSync('node', [HOOK], {
        input: JSON.stringify({
          agent_type: RESEARCHER,
          tool_name: 'Write',
          tool_input: { file_path },
        }),
        env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
        encoding: 'utf8',
      }).status;
    expect(at(`${dir}/.copilot-tracking/link/../notes.md`)).toBe(2);
    expect(at('.copilot-tracking/research/../notes.md')).toBe(2);
    expect(at(path.join(dir, '.copilot-tracking', 'research', 'notes.md'))).toBe(0);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('a dangling symbolic link is refused, leaf or intermediate', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'raw-'));
    fs.mkdirSync(path.join(dir, '.copilot-tracking'));
    fs.symlinkSync(
      path.join(dir, 'missing-outside'),
      path.join(dir, '.copilot-tracking', 'dangling')
    );
    const at = (file_path) =>
      spawnSync('node', [HOOK], {
        input: JSON.stringify({
          agent_type: RESEARCHER,
          tool_name: 'Write',
          tool_input: { file_path },
        }),
        env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
        encoding: 'utf8',
      }).status;
    expect(at(path.join(dir, '.copilot-tracking', 'dangling'))).toBe(2);
    expect(at(path.join(dir, '.copilot-tracking', 'dangling', 'new.md'))).toBe(2);
    expect(at(path.join(dir, '.copilot-tracking', 'plain.md'))).toBe(0);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('unreadable input does not block', () => {
    expect(run(null, 'not json').status).toBe(0);
  });

  test('settings.json registers the hook for every edit tool', () => {
    const settings = JSON.parse(
      fs.readFileSync(path.join(ROOT, '.claude', 'settings.json'), 'utf8')
    );
    const entry = settings.hooks.PreToolUse.find((e) =>
      e.hooks.some((h) => h.command.includes('restrict-agent-writes.mjs'))
    );
    expect(entry).toBeDefined();
    expect(entry.matcher.split('|').sort()).toEqual(['Edit', 'MultiEdit', 'NotebookEdit', 'Write']);
    // A hook that cannot start must refuse the edit, not let it through unchecked.
    expect(entry.hooks.find((h) => h.command.includes('restrict-agent-writes.mjs')).onFailure).toBe(
      'block'
    );
  });
});
