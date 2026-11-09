import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PipelineStatus } from '../src/types/pipeline';
import type { Snapshot } from '../src/web/view-model';
import { boxStates, judging, needs, pipelineCost } from '../src/web/view-model';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { handler } from '../src/web/server';
import { pageState } from '../src/web/state';
import type { TaskView, Workflows } from '../src/web/actions';
import { actions, parseAction } from '../src/web/actions';
import { BOXES } from '../src/workflows/map';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// `flows watch` without Temporal: snapshots in, what it shows out

const status = (step: PipelineStatus['step'], extra: Partial<PipelineStatus> = {}): PipelineStatus => ({
  step,
  tasks: ['TASK-1', 'TASK-3', 'TASK-7'],
  review: '',
  unfinished: [],
  inReview: [],
  merged: [],
  notMerged: [],
  ...extra,
});

const implementing: Snapshot = {
  temporal: true,
  worker: true,
  pipeline: { workflowId: 'pipeline', state: 'running', status: status('implementing') },
  loops: [
    { workflowId: 'pipeline-TASK-1', task: 'TASK-1', state: 'done' },
    { workflowId: 'pipeline-TASK-3', task: 'TASK-3', state: 'running', run: 1 },
    { workflowId: 'pipeline-TASK-7', task: 'TASK-7', state: 'you', run: 3, question: 'Count delays in minutes or as late/on time?' },
  ],
  others: [],
  backlog: [
    { id: 'TASK-1', title: 'Normalize the delay data model', status: 'ready', blockedBy: [] },
    { id: 'TASK-2', title: 'Airline overview dashboard', status: 'blocked', blockedBy: ['TASK-1'] },
    { id: 'TASK-3', title: 'Flight status lookup', status: 'ready', blockedBy: [] },
    { id: 'TASK-4', title: 'Airport reference enrichment', status: 'ready', blockedBy: [] },
    { id: 'TASK-7', title: 'Delayed departures per airport on the dashboard', status: 'ready', blockedBy: [] },
  ],
  log: ['[pipeline-TASK-7] == implement: AMBIGUOUS Count delays in minutes or as late/on time?'],
};

test('the current box runs, the ones before are done, the ones after wait', () => {
  const noQuestion = implementing.loops.map((loop) => ({ ...loop, state: loop.state === 'you' ? ('running' as const) : loop.state, question: undefined }));
  assert.deepEqual(boxStates(implementing.pipeline!, noQuestion).map((s) => s.state), ['done', 'done', 'done', 'done', 'done', 'running', 'todo', 'todo', 'todo']);
});

test('a loop that waits for you makes the Implement box wait for you', () => {
  const current = boxStates(implementing.pipeline!, implementing.loops)[5];
  assert.deepEqual(current, { state: 'you', label: '1 of 3 needs you' });
});

test('a checkpoint waits for you', () => {
  const pipeline = { workflowId: 'pipeline', state: 'running' as const, status: status('waiting for your merge decision') };
  assert.deepEqual(boxStates(pipeline, []).map((s) => s.state), ['done', 'done', 'done', 'done', 'done', 'done', 'done', 'you', 'todo']);
  assert.equal(needs({ ...implementing, pipeline, loops: [] })[0].kind, 'decideMerge');
  const specification = { ...pipeline, status: status('waiting for your specification approval') };
  assert.deepEqual(boxStates(specification, []).map((s) => s.state).slice(0, 3), ['done', 'you', 'todo']);
  assert.equal(needs({ ...implementing, pipeline: specification, loops: [] })[0].kind, 'approveSpecification');
});

test('a finished pipeline has no running box, also one whose step it can’t read', () => {
  const { step: _, ...rest } = status('done');
  const fromOlderCode = { ...rest, phase: 'done' } as unknown as PipelineStatus; // its result says `phase`, not `step`
  for (const p of [
    { workflowId: 'pipeline', state: 'done' as const, status: fromOlderCode },
    { workflowId: 'pipeline', state: 'done' as const },
    { workflowId: 'pipeline', state: 'done' as const, status: status('reviewing') },
  ]) {
    assert.deepEqual(new Set(boxStates(p, []).map((s) => s.state)), new Set(['done']));
  }
});

test('needs: the approval, then the judges’ questions, then what failed', () => {
  const snapshot: Snapshot = {
    ...implementing,
    pipeline: { workflowId: 'pipeline', state: 'running', status: status('waiting for your plan approval') },
    loops: [
      { workflowId: 'ralph-TASK-4', task: 'TASK-4', state: 'failed', failure: 'Out of runs: 10 runs without a PASS' },
      ...implementing.loops,
    ],
  };
  assert.deepEqual(needs(snapshot).map((n) => `${n.kind} ${n.workflowId}`), [
    'approvePlan pipeline',
    'answer pipeline-TASK-7',
    'failed ralph-TASK-4',
  ]);
});

test('the judge lights up for the box whose agent it is checking', () => {
  assert.equal(judging(implementing, 5), false);
  const checking = { ...implementing, loops: implementing.loops.map((l) => (l.task === 'TASK-3' ? { ...l, judging: true } : l)) };
  assert.equal(judging(checking, 5), true);
  assert.equal(judging(checking, 6), false);
  const planning: Snapshot = { ...implementing, pipeline: { workflowId: 'pipeline', state: 'running', status: { ...status('planning'), judging: true } } };
  assert.equal(judging(planning, 3), true);
  assert.equal(judging(planning, 2), false);
  const designing: Snapshot = { ...implementing, pipeline: { workflowId: 'pipeline', state: 'running', status: { ...status('designing'), judging: true } } };
  assert.equal(judging(designing, 2), true);
});

test('the page state: the map, what needs you, the loops with their titles, and the tasks you can start on their own', () => {
  const state = pageState(implementing, 'lab/orchestration', 'claude');
  assert.equal(state.boxes.length, 9);
  assert.deepEqual(state.boxes.map((b) => b.state), ['done', 'done', 'done', 'done', 'done', 'you', 'todo', 'todo', 'todo']);
  assert.equal(state.boxes[0].model, 'opus');
  assert.equal(state.current, 5);
  assert.deepEqual(state.needs.map((n) => n.text), ['TASK-7 · the judge asks: "Count delays in minutes or as late/on time?"']);
  assert.equal(state.loops[0].task, 'TASK-7'); // the one that needs you first
  assert.equal(state.loops[0].title, 'Delayed departures per airport on the dashboard');
  assert.deepEqual(state.ready.map((t) => t.id), ['TASK-1', 'TASK-4']); // ready, and no loop works on it right now
});

test('the page state: the specification waits for you, it was sent back once, and what the agents cost so far', () => {
  const pipeline = { workflowId: 'pipeline', state: 'running' as const, status: status('waiting for your specification approval', { revised: { specification: 1 }, costUsd: 0.5 }) };
  const state = pageState({ ...implementing, pipeline, loops: [] }, undefined, 'copilot');
  assert.deepEqual(state.needs.map((n) => n.kind), ['approveSpecification']);
  assert.equal(state.boxes[1].state, 'you');
  assert.deepEqual(state.pipeline?.revised, { specification: 1 });
  assert.equal(state.pipeline?.cost, 0.5);
  assert.equal(state.agent, 'copilot');
});

test('the page state: the map names the models of the agent you start next', () => {
  const models = (agent: 'claude' | 'copilot') => pageState(implementing, undefined, agent).boxes.map((b) => b.model).filter(Boolean);
  assert.deepEqual(models('claude'), ['opus', 'opus', 'opus', 'sonnet', 'opus']);
  assert.deepEqual(models('copilot'), ['gpt-6.1-sol', 'gpt-6.1-sol', 'gpt-6.1-sol', 'claude-sonnet-5.5', 'gpt-6.1-sol']);
});

test('the server answers the page and its files, its state and a task, and sends your actions on', async () => {
  const acted: string[] = [];
  const view = { id: 'TASK-1', content: '# Normalize' } as TaskView;
  const server = http.createServer(handler({
    state: () => pageState(implementing, 'main', 'claude'),
    task: (id) => (id === 'TASK-1' ? view : undefined),
    act: async (body) => {
      acted.push(body);
      parseAction(body); // throws for an action that isn't right, the server answers 400
      return 'Approved.';
    },
  }));
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const post = (body: string) => fetch(`${base}/api/action`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  try {
    assert.match(await (await fetch(`${base}/`)).text(), /<title>flows watch<\/title>[\s\S]*page\.js/);
    assert.match(await (await fetch(`${base}/page.js`)).text(), /function renderPipeline/);
    assert.match((await fetch(`${base}/page.css`)).headers.get('content-type') ?? '', /text\/css/);
    assert.equal((await (await fetch(`${base}/api/state`)).json()).boxes.length, BOXES.length);
    assert.equal((await (await fetch(`${base}/api/task?id=TASK-1`)).json()).content, '# Normalize');
    assert.equal((await fetch(`${base}/api/task?id=TASK-9`)).status, 404);
    const res = await post(JSON.stringify({ kind: 'approveSpecification', workflowId: 'pipeline' }));
    assert.deepEqual(await res.json(), { message: 'Approved.' });
    const bad = await post(JSON.stringify({ kind: 'launchRockets' }));
    assert.equal(bad.status, 400);
    assert.deepEqual(await bad.json(), { message: 'There is no action launchRockets.' });
    assert.equal((await post('not json')).status, 400);
    assert.equal((await post('x'.repeat(200_000))).status, 413);
  } finally {
    server.close();
  }
});

test('every box says what it is on the command line, and every checkpoint you can send back names its checkpoint', () => {
  for (const box of BOXES) {
    assert.ok(box.note, `${box.name} has no note`);
    if (box.who === 'agent') assert.match(box.command, /^flows /, `${box.name} has no command`);
    if (box.sendsBackTo !== undefined) {
      assert.ok(box.checkpoint === 'specification' || box.checkpoint === 'plan', `${box.name} sends back, but to which checkpoint?`);
      assert.ok(box.sendsBack);
      assert.ok(box.sendsBackTo < BOXES.indexOf(box));
    }
  }
});

test('an action is checked before anything happens: its kind, its fields, the task and the agent', () => {
  assert.deepEqual(parseAction('{"kind":"revise","workflowId":"pipeline","on":"plan","feedback":" one task "}'), { kind: 'revise', workflowId: 'pipeline', on: 'plan', feedback: 'one task' });
  assert.deepEqual(parseAction('{"kind":"ralph","task":"TASK-5","runs":1}'), { kind: 'ralph', task: 'TASK-5', runs: 1 });
  assert.throws(() => parseAction('{"kind":"revise","workflowId":"pipeline","on":"merge","feedback":"x"}'), /Only the specification or the plan/);
  assert.throws(() => parseAction('{"kind":"answer","workflowId":"pipeline","text":"  "}'), /needs text/);
  assert.throws(() => parseAction('{"kind":"discard","task":"../../etc"}'), /is not a task/);
  assert.throws(() => parseAction('{"kind":"agent","agent":"gpt"}'), /claude or copilot/);
  assert.throws(() => parseAction('{"kind":"decideMerge","workflowId":"pipeline","yes":"yes"}'), /yes: true or false/);
});

// The actions with fakes: a backlog in a temporary folder, Temporal and git that only say what they were asked
function withActions(s: Snapshot, branches: string[] = [], mergeRequests = false) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'watch-'));
  mkdirSync(path.join(dir, 'backlog'));
  for (const t of s.backlog) writeFileSync(path.join(dir, 'backlog', `${t.id}-x.md`), `# ${t.title}\n`);
  const done: string[] = [];
  const workflows: Workflows = {
    start: async (workflow, workflowId) => void done.push(`start ${workflow} ${workflowId}`),
    signal: async (workflowId, signal, ...args) => void done.push(`signal ${workflowId} ${signal.name} ${JSON.stringify(args)}`),
    remove: async (workflowId) => void done.push(`remove ${workflowId}`),
  };
  const repo = {
    discardBranch: (task: string) => (done.push(`discard ${task}`), 'Threw it away.'),
    mergeIntoYours: async (branch: string) => (done.push(`merge ${branch}`), 'Rebased.'),
    openDiff: (branch: string) => (done.push(`diff ${branch}`), 'Opened.'),
    createMergeRequest: async (branch: string, title: string) => (done.push(`merge request ${branch} ${title}`), 'Opened merge request !1.'),
    mergeRequests,
    hasBranch: (task: string) => branches.includes(task),
  };
  return { ...actions(dir, () => s, workflows, repo, 'claude', (agent) => void done.push(`save ${agent}`)), done };
}

test('the actions send the same signals as the commands, and start the same workflows', async () => {
  const { act, done } = withActions(implementing);
  assert.equal(await act({ kind: 'approvePlan', workflowId: 'pipeline', tasks: ['TASK-1'] }), 'Approved: TASK-1');
  await act({ kind: 'revise', workflowId: 'pipeline', on: 'specification', feedback: 'Count cancelled flights' });
  await act({ kind: 'decideMerge', workflowId: 'pipeline', yes: false });
  await act({ kind: 'ralph', task: 'TASK-4', runs: 1 });
  assert.deepEqual(done.slice(0, 4), [
    'signal pipeline approveTasks [["TASK-1"]]',
    'signal pipeline revise ["specification","Count cancelled flights"]',
    'signal pipeline decideMerge [false]',
    'start ralph ralph-TASK-4',
  ]);
  assert.equal(await act({ kind: 'start', request: 'Show delays' }), 'A pipeline is already running.');
});

test('picking the agent keeps it for the next commands, and new workflows start with it', async () => {
  const { act, agent, done } = withActions(implementing);
  assert.equal(await act({ kind: 'agent', agent: 'copilot' }), 'New workflows start with copilot.');
  assert.equal(agent(), 'copilot');
  assert.deepEqual(done, ['save copilot']);
});

test('a task offers what you can do with it now, and the server refuses the rest', async () => {
  const s: Snapshot = {
    ...implementing,
    loops: [
      { workflowId: 'pipeline-TASK-1', task: 'TASK-1', state: 'done', merged: false, inReview: true }, // the pipeline's: it merges it, into its review branch
      { workflowId: 'ralph-TASK-3', task: 'TASK-3', state: 'stopped' }, // its own, it left a branch: throw it away
    ],
  };
  const { act, task, done } = withActions(s, ['TASK-1', 'TASK-3']);
  assert.deepEqual([task('TASK-1')?.merge, task('TASK-1')?.discard], [false, false]);
  assert.deepEqual([task('TASK-3')?.start, task('TASK-3')?.discard, task('TASK-3')?.branch], [true, true, 'agent/task-3']);
  assert.equal(task('TASK-9'), undefined);
  await assert.rejects(act({ kind: 'discard', task: 'TASK-1' }), /TASK-1 can't be thrown away now/);
  await assert.rejects(act({ kind: 'mergeBranch', task: 'TASK-3' }), /TASK-3 can't be merged now/);
  await assert.rejects(act({ kind: 'mergeBranch', task: 'TASK-1' }), /TASK-1 can't be merged now/);
  await assert.rejects(act({ kind: 'ralph', task: 'TASK-2' }), /TASK-2 can't be started now/); // blocked
  assert.equal(await act({ kind: 'discard', task: 'TASK-3' }), 'Threw it away.');
  assert.deepEqual(done, ['remove ralph-TASK-3', 'discard TASK-3']);
});

test('with a GitLab token, a finished loop is shown as a merge request, without one as a diff', async () => {
  const s: Snapshot = { ...implementing, loops: [{ workflowId: 'ralph-TASK-1', task: 'TASK-1', state: 'done', merged: false }] };
  const lecturer = withActions(s, ['TASK-1'], true);
  assert.equal(lecturer.task('TASK-1')?.mergeRequest, true);
  assert.equal(await lecturer.act({ kind: 'mergeRequest', task: 'TASK-1' }), 'Opened merge request !1.');
  assert.deepEqual(lecturer.done, [`merge request agent/task-1 TASK-1 ${s.backlog.find((t) => t.id === 'TASK-1')!.title}`]);
  await assert.rejects(lecturer.act({ kind: 'mergeRequest', task: 'TASK-2' }), /TASK-2 can't be merged now/);

  const participant = withActions(s, ['TASK-1']);
  assert.equal(participant.task('TASK-1')?.mergeRequest, false);
  assert.match(await participant.act({ kind: 'mergeRequest', task: 'TASK-1' }), /needs a GitLab token: GITLAB_TOKEN/);
  assert.deepEqual(participant.done, []);
  assert.deepEqual(parseAction(JSON.stringify({ kind: 'mergeRequest', task: 'TASK-1' })), { kind: 'mergeRequest', task: 'TASK-1' });
});


test('the review branch shows as a merge request or a diff only once the review is done and waits for your merge decision', async () => {
  const reviewed = { reviewBranch: 'agent/delays/review', slug: 'delays', inReview: ['agent/delays/task-1', 'agent/delays/task-3'], approved: true };
  const at = (step: PipelineStatus['step']): Snapshot => ({ ...implementing, pipeline: { workflowId: 'pipeline', state: 'running', status: status(step, reviewed) } });
  const early = withActions(at('reviewing'), [], true);
  await assert.rejects(early.act({ kind: 'reviewMergeRequest', workflowId: 'pipeline' }), /no reviewed branch/);
  await assert.rejects(early.act({ kind: 'reviewDiff', workflowId: 'pipeline' }), /no reviewed branch/);

  const lecturer = withActions(at('waiting for your merge decision'), [], true);
  assert.equal(await lecturer.act({ kind: 'reviewMergeRequest', workflowId: 'pipeline' }), 'Opened merge request !1.');
  assert.deepEqual(lecturer.done, ['merge request agent/delays/review delays: TASK-1, TASK-3']);
  const participant = withActions(at('waiting for your merge decision'));
  assert.match(await participant.act({ kind: 'reviewMergeRequest', workflowId: 'pipeline' }), /needs a GitLab token/);
  assert.equal(await participant.act({ kind: 'reviewDiff', workflowId: 'pipeline' }), 'Opened.');
  assert.deepEqual(participant.done, ['diff agent/delays/review']);
  assert.deepEqual(parseAction(JSON.stringify({ kind: 'reviewMergeRequest', workflowId: 'pipeline' })), { kind: 'reviewMergeRequest', workflowId: 'pipeline' });

  const need = needs(at('waiting for your merge decision')).find((n) => n.kind === 'decideMerge');
  assert.deepEqual(need && { branch: need.branch, tasks: need.tasks, approved: need.approved }, { branch: 'agent/delays/review', tasks: ['TASK-1', 'TASK-3'], approved: true });
});
