// What `flows watch` shows, worked out from a snapshot of Temporal and backlog/. No I/O here.
import type { PipelineStatus, Task } from '../types/pipeline';
import { BOXES, boxOf } from '../workflows/map';

// running: an agent works on it. you: it waits for a person. failed: it stopped with an error.
// done: finished. stopped: finished without being done (out of runs, or stopped by `flows cleanup`).
export type State = 'running' | 'you' | 'failed' | 'done' | 'stopped';

// One Ralph loop: `pipeline-<task>` in the pipeline (Lab 13), `ralph-<task>` on its own (Labs 10, 12)
export interface Loop {
  workflowId: string;
  task: string;
  state: State;
  run?: number;
  question?: string;
  judging?: boolean;
  failure?: string;
  trouble?: string;
  merged?: boolean; // whether its branch agent/<task> is merged, once it's done. Unset if the branch is gone.
  inReview?: boolean; // a pipeline's loop: its branch is merged into the review branch, not yet onto yours
  costUsd?: number | null; // what its agent runs cost so far
}

export interface Pipeline {
  workflowId: string;
  state: State;
  status?: PipelineStatus; // from its `status` query while it runs, from its result once it's done
  failure?: string;
  trouble?: string;
}

// Any other workflow, for example `plan`
export interface Other {
  workflowId: string;
  state: State;
  question?: string;
  trouble?: string;
}

export type { Task };

export interface Snapshot {
  temporal: boolean;
  worker: boolean;
  pipeline?: Pipeline;
  loops: Loop[];
  others: Other[];
  backlog: Task[];
  log: string[];
}

// What waits for a person, in the order they should look at it
type Need =
  | { kind: 'approveSpecification'; workflowId: string }
  | { kind: 'approvePlan'; workflowId: string; tasks: string[] }
  | { kind: 'decideMerge'; workflowId: string; branch: string; into: string; tasks: string[]; verdict: string[]; approved: boolean; testsPass?: boolean; notMerged: string[]; problem?: string }
  | { kind: 'answer'; workflowId: string; task?: string; question: string }
  | { kind: 'failed'; workflowId: string; reason: string }
  // It still runs, but an activity keeps failing and Temporal retries it, for example an agent that isn't logged in
  | { kind: 'stuck'; workflowId: string; reason: string };

// What a pipeline's agent runs cost so far. Its own status counts its loops only once they all finished,
// so while they work, their cost so far is added here.
function soFar(status: PipelineStatus | undefined, loops: (number | null | undefined)[]): number | null | undefined {
  const own = status?.costUsd;
  if (status?.step !== 'implementing') return own;
  if (own === null || loops.includes(null)) return null;
  return [own, ...loops].reduce<number>((sum, cost) => sum + (cost ?? 0), 0);
}

export function pipelineCost(s: Snapshot): number | null | undefined {
  return soFar(s.pipeline?.status, s.loops.filter((loop) => loop.workflowId.startsWith('pipeline-')).map((loop) => loop.costUsd));
}

export function needs(s: Snapshot): Need[] {
  const out: Need[] = [];
  const p = s.pipeline;
  if (p?.state === 'running' && p.status) {
    if (p.status.step === 'waiting for your specification approval') out.push({ kind: 'approveSpecification', workflowId: p.workflowId });
    if (p.status.step === 'waiting for your plan approval') out.push({ kind: 'approvePlan', workflowId: p.workflowId, tasks: p.status.tasks });
    if (p.status.step === 'waiting for your merge decision') {
      const { reviewBranch, into, inReview, review, approved, testsPass, notMerged, mergeProblem: problem } = p.status;
      const tasks = (inReview ?? []).map((branch) => branch.split('/').pop()!.toUpperCase());
      out.push({ kind: 'decideMerge', workflowId: p.workflowId, branch: reviewBranch ?? '', into: into ?? '', tasks, verdict: verdict(review), approved: !!approved, testsPass, notMerged, problem });
    }
    if (p.status.question) out.push({ kind: 'answer', workflowId: p.workflowId, question: p.status.question });
  }
  for (const loop of s.loops) {
    if (loop.question) out.push({ kind: 'answer', workflowId: loop.workflowId, task: loop.task, question: loop.question });
  }
  for (const other of s.others) {
    if (other.question) out.push({ kind: 'answer', workflowId: other.workflowId, question: other.question });
  }
  for (const w of [p, ...s.loops, ...s.others]) {
    if (w?.state !== 'failed' && w?.trouble) out.push({ kind: 'stuck', workflowId: w.workflowId, reason: w.trouble });
  }
  if (p?.state === 'failed') out.push({ kind: 'failed', workflowId: p.workflowId, reason: p.failure ?? 'it failed' });
  for (const loop of s.loops) {
    if (loop.state === 'failed') out.push({ kind: 'failed', workflowId: loop.workflowId, reason: loop.failure ?? 'it failed' });
  }
  return out;
}

// The banner line for a need
export function describe(need: Need): string {
  switch (need.kind) {
    case 'approveSpecification':
      return 'Approve the specification, or send it back with feedback';
    case 'approvePlan':
      return `Approve the plan and the tasks dispatch picked, or send it back with feedback: ${need.tasks.join(', ') || 'none'}`;
    case 'decideMerge':
      return `Decide whether to merge ${need.branch}, with ${need.tasks.join(', ')}: the review says ${need.approved ? 'APPROVE' : 'REJECT'}`;
    case 'answer':
      return `${need.task ?? need.workflowId} · the judge asks: "${need.question}"`;
    case 'failed':
      return `${need.workflowId} failed: ${need.reason}`;
    case 'stuck':
      return `${need.workflowId} is stuck: ${need.reason}`;
  }
}

type StageState = 'done' | 'running' | 'you' | 'failed' | 'todo';

// A box of the pipeline map: its state, and what it says under its name
interface BoxState {
  state: StageState;
  label: string;
}

// Each box of BOXES, as the pipeline is at. Without a pipeline, all of them wait.
export function boxStates(p: Pipeline | undefined, loops: Loop[]): BoxState[] {
  const todo = (i: number): BoxState => ({ state: 'todo', label: BOXES[i].who === 'you' ? 'you decide' : '' });
  if (!p) return BOXES.map((_, i) => todo(i));
  // A finished pipeline is done, also one whose step it can't read, for example one from older code
  if (p.state === 'done') return BOXES.map(() => ({ state: 'done', label: 'done' }));
  const step = p.status?.step ?? 'researching';
  const current = boxOf(step);
  const inPipeline = loops.filter((loop) => loop.workflowId.startsWith(`${p.workflowId}-`));
  return BOXES.map((box, i): BoxState => {
    if (i < current) {
      if (box.name === 'Plan' && box.who === 'you' && p.status) return { state: 'done', label: `${inPipeline.length} of ${p.status.tasks.length} approved` };
      return { state: 'done', label: box.who === 'you' ? 'approved' : 'done' };
    }
    if (i > current) return todo(i);
    if (p.state === 'failed') return { state: 'failed', label: 'failed' };
    if (p.state === 'stopped') return { state: 'todo', label: 'stopped' };
    if (p.state !== 'running') return { state: 'done', label: 'done' }; // only a running pipeline has a running box
    if (box.who === 'you' || p.status?.question) return { state: 'you', label: p.status?.question ? 'the judge asks' : 'you decide' };
    if (p.trouble) return { state: 'you', label: 'stuck, see why' };
    if (box.role === 'implement') {
      const waiting = inPipeline.filter((loop) => loop.state === 'you').length;
      const running = inPipeline.filter((loop) => loop.state === 'running').length;
      // A loop that waits for you makes the whole box wait for you
      if (waiting) return { state: 'you', label: `${waiting} of ${inPipeline.length} need${waiting === 1 ? 's' : ''} you` };
      return { state: 'running', label: `${running} of ${inPipeline.length} running` };
    }
    const run = box.runs && p.status?.run ? `${p.status.run}/${box.runs}` : step;
    return { state: 'running', label: run };
  });
}

// Loops that wait for you first, then the running ones, then the rest
export function byUrgency(loops: Loop[]): Loop[] {
  const rank: Record<State, number> = { you: 0, failed: 1, running: 2, stopped: 3, done: 4 };
  return [...loops].sort((a, b) => rank[a.state] - rank[b.state] || taskNumber(a.task) - taskNumber(b.task));
}

function taskNumber(task: string): number {
  return Number(/\d+/.exec(task)?.[0] ?? 0);
}

// The end of what the review agent says, its verdict last
function verdict(review: string): string[] {
  return review.split('\n').map((line) => line.trim()).filter(Boolean).slice(-6);
}

// Is the judge of this box checking the agent's work right now?
export function judging(s: Snapshot, box: number): boolean {
  if (BOXES[box]?.role === 'implement') return s.loops.some((loop) => loop.state === 'running' && loop.judging);
  const status = s.pipeline?.state === 'running' ? s.pipeline.status : undefined;
  return !!status && boxOf(status.step) === box && status.judging === true && !!BOXES[box].check;
}
