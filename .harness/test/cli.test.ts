import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Client } from '@temporalio/client';
import type { PipelineStatus } from '../src/types/pipeline';
import type { Snapshot } from '../src/web/view-model';
import { approve } from '../src/cli/pipeline';
import { report, running, unmerged } from '../src/cli/wait';

// The commands for steering from a chat (`flows wait`, `flows approve plan <task> ...`), without Temporal

const status = (step: PipelineStatus['step'], extra: Partial<PipelineStatus> = {}): PipelineStatus => ({
  step,
  tasks: ['TASK-1', 'TASK-3'],
  review: '',
  unfinished: [],
  approvedBranches: [],
  merged: [],
  notMerged: [],
  ...extra,
});

const quiet: Snapshot = { temporal: true, worker: true, loops: [], others: [], backlog: [], log: [] };

test('wait: a checkpoint says how to decide it, and which page of the skill says how', () => {
  const s: Snapshot = { ...quiet, pipeline: { workflowId: 'pipeline', state: 'running', status: status('waiting for your plan approval') } };
  const lines = report(s, ['pipeline']);
  assert.match(lines[0], /Approve the plan/);
  assert.ok(lines.includes('  flows approve plan [<task> ...], or flows revise plan "<feedback>"'));
  assert.ok(lines.includes('  How: .agents/skills/flows/checkpoints/plan.md'));
});

test('wait: a judge’s question names the workflow to answer', () => {
  const s: Snapshot = {
    ...quiet,
    pipeline: { workflowId: 'pipeline', state: 'running', status: status('implementing') },
    loops: [{ workflowId: 'pipeline-TASK-3', task: 'TASK-3', state: 'you', question: 'Minutes or late/on time?' }],
  };
  assert.deepEqual(report(s, running(s)), [
    'TASK-3 · the judge asks: "Minutes or late/on time?"',
    '  flows answer pipeline-TASK-3 "<answer>"',
    '  How: .agents/skills/flows/checkpoints/questions.md',
  ]);
});

test('wait: nothing to say while the agents work, then what ended', () => {
  const working: Snapshot = {
    ...quiet,
    pipeline: { workflowId: 'pipeline', state: 'running', status: status('implementing') },
    loops: [{ workflowId: 'ralph-TASK-4', task: 'TASK-4', state: 'running' }],
  };
  const started = running(working);
  assert.deepEqual(started, ['pipeline', 'ralph-TASK-4']);
  assert.deepEqual(report(working, started), []);

  const ended: Snapshot = {
    ...quiet,
    pipeline: { workflowId: 'pipeline', state: 'done', status: status('done', { merged: ['agent/task-1'], notMerged: ['agent/task-3: tests fail'] }) },
    loops: [{ workflowId: 'ralph-TASK-4', task: 'TASK-4', state: 'done', merged: false }],
  };
  assert.deepEqual(report(ended, started), [
    'The pipeline is done. Merged: agent/task-1',
    '  Not merged: agent/task-3: tests fail',
    "ralph-TASK-4 is done, agent/task-4 isn't merged yet",
    '  flows merge-branch TASK-4, or flows discard TASK-4',
    '  How: .agents/skills/flows/standalone.md',
  ]);
  assert.equal(unmerged(ended).length, 3);
});

test('wait: a worker that doesn’t run is said first', () => {
  assert.deepEqual(report({ ...quiet, worker: false }, []), ["The worker isn't running, so nothing goes on. Start it: task flows:start"]);
});

// A client whose pipeline waits for the plan's approval, and keeps the signals it gets
function fakeClient(sent: unknown[][]): Client {
  const handle = {
    query: async () => status('waiting for your plan approval'),
    signal: async (signal: { name: string }, ...args: unknown[]) => void sent.push([signal.name, ...args]),
  };
  return { workflow: { getHandle: () => handle } } as unknown as Client;
}

test('approve plan: with the tasks you name, with all of them without, and never one the plan doesn’t offer', async () => {
  const sent: unknown[][] = [];
  assert.equal(await approve(fakeClient(sent), 'plan', ['TASK-3']), 0);
  assert.equal(await approve(fakeClient(sent), 'plan'), 0);
  assert.equal(await approve(fakeClient(sent), 'plan', ['TASK-3', 'TASK-9']), 1);
  assert.equal(await approve(fakeClient(sent), 'specification', ['TASK-3']), 1);
  assert.deepEqual(sent, [
    ['approveTasks', ['TASK-3']],
    ['approveTasks', ['TASK-1', 'TASK-3']],
  ]);
});
