// The agent the commands run with: AGENT if it is set, else the one you picked last in flows watch, else Claude
// Code. flows watch keeps your pick in .harness/agent, ignored by git, so the next command starts with it too:
// flows and the next flows watch.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Agent } from '../config';

const FILE = path.resolve(__dirname, '../../agent');

export function chosenAgent(env = process.env.AGENT, file = FILE): Agent {
  let picked = '';
  try {
    picked = readFileSync(file, 'utf8').trim();
  } catch {
    // Not picked in flows watch yet
  }
  return (env || picked) === 'copilot' ? 'copilot' : 'claude';
}

export function saveAgent(agent: Agent, file = FILE): void {
  writeFileSync(file, `${agent}\n`);
}
