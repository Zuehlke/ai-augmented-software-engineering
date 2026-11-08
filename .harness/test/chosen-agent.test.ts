import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { chosenAgent, saveAgent } from '../src/lib/agent';

test('the agent: AGENT first, then the one picked in flows watch, else claude', () => {
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'agent-')), 'agent');
  assert.equal(chosenAgent(undefined, file), 'claude'); // nothing picked yet
  saveAgent('copilot', file);
  assert.equal(chosenAgent(undefined, file), 'copilot');
  assert.equal(chosenAgent('claude', file), 'claude');
  assert.equal(chosenAgent('', file), 'copilot'); // AGENT= set but empty counts as unset
});
