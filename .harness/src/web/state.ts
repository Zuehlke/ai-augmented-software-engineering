// What the page of `flows watch` gets from /api/state: the snapshot, shaped into the JSON the page draws. Only what
// the page shows: what it means, the box states, the needs, is worked out in view-model.ts. No I/O here.
import type { Agent } from '../config';
import { AGENT_MODELS, MODELS } from '../config';
import { BOXES, boxOf, STAGES } from '../workflows/map';
import type { Snapshot } from './view-model';
import { boxStates, byUrgency, describe, judging, needs, pipelineCost } from './view-model';

// mergeRequests: GITLAB_TOKEN is set, the review branch shows as a merge request on GitLab, not as a diff in the IDE
export function pageState(s: Snapshot, branch: string | undefined, agent: Agent, mergeRequests = false) {
  const st = boxStates(s.pipeline, s.loops);
  const status = s.pipeline?.status;
  const titles = new Map(s.backlog.map((t) => [t.id, t.title]));
  const busy = new Set(s.loops.filter((l) => l.state === 'running' || l.state === 'you').map((l) => l.task));
  const running = s.pipeline?.state === 'running' && status && status.step !== 'done';
  return {
    temporal: s.temporal,
    worker: s.worker,
    branch,
    agent,
    mergeRequests,
    // The pipeline map: the stages, and each box with its role's model (as the agent you start next runs it), its
    // state and what it says
    stages: STAGES,
    boxes: BOXES.map((box, i) => ({ ...box, model: box.role ? AGENT_MODELS[agent][MODELS[box.role]] : undefined, ...st[i], judging: judging(s, i) })),
    current: running ? boxOf(status.step) : -1, // the box the pipeline is at, -1 when none runs
    pipeline: s.pipeline && { state: s.pipeline.state, run: status?.run, revised: status?.revised ?? {}, specification: status?.specification, cost: pipelineCost(s) },
    // What waits for you, in the order to look at it, each with the line that says so
    needs: needs(s).map((need) => ({ ...need, text: describe(need) })),
    loops: byUrgency(s.loops).map((loop) => ({ ...loop, title: titles.get(loop.task) ?? '' })),
    ready: s.backlog.filter((t) => t.status === 'ready' && !busy.has(t.id)), // the tasks you can start a loop on
    log: s.log,
  };
}

export type PageState = ReturnType<typeof pageState>;
