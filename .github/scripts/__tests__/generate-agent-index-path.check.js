import assert from 'node:assert/strict';
import { toPosixPath } from '../generate-agent-index.js';

assert.equal(toPosixPath('agents\\example.agent.md'), 'agents/example.agent.md');
assert.equal(toPosixPath('agents/example.agent.md'), 'agents/example.agent.md');
console.log('PASS index paths use forward slashes');
