// `flows wait`: waits until something needs you, and says what, with the commands that answer it. For steering the
// pipeline from a chat with an agent instead of flows watch: the flows skill runs it in the background, and each
// need names the page of the skill that says how to handle it. It sees what flows watch sees, see web/collect.ts.
import type { Client } from '@temporalio/client';
import { branchOf } from '../config';
import { collect } from '../web/collect';
import type { Snapshot } from '../web/view-model';
import { describe, needs } from '../web/view-model';
import { repoDir, sleep } from './common';

const SKILL = '.agents/skills/flows';

// The workflows that still run, or wait for you
export function running(s: Snapshot): string[] {
  const busy = (state: string) => state === 'running' || state === 'you';
  return [s.pipeline, ...s.loops, ...s.others].filter((w) => w && busy(w.state)).map((w) => w!.workflowId);
}

// A loop of its own (`flows ralph`) that is done, and its branch isn't merged: yours to merge or throw away
export function unmerged(s: Snapshot): string[] {
  return s.loops
    .filter((l) => l.workflowId.startsWith('ralph-') && l.state === 'done' && l.merged === false)
    .flatMap((l) => [`${l.workflowId} is done, ${branchOf(l.task)} isn't merged yet`, `  flows merge-branch ${l.task}, or flows discard ${l.task}`, `  How: ${SKILL}/standalone.md`]);
}

// What needs you in the snapshot, and what ended of what ran before, `started`. Empty while nothing does.
export function report(s: Snapshot, started: string[]): string[] {
  const lines: string[] = [];
  if (s.temporal && !s.worker) lines.push("The worker isn't running, so nothing goes on. Start it: task flows:start");
  // Why what the agents wrote couldn't come onto your branch at a checkpoint, for example uncommitted changes
  const problem = s.pipeline?.status?.mergeProblem;
  for (const need of needs(s)) {
    lines.push(describe(need));
    if (problem && (need.kind === 'approveSpecification' || need.kind === 'approvePlan')) {
      const on = need.kind === 'approvePlan' ? 'plan' : 'specification';
      lines.push(`  It couldn't come onto your branch: ${problem}. Once that's fixed, flows approve ${on} tries again`);
    }
    switch (need.kind) {
      case 'approveSpecification':
        lines.push('  flows approve specification, or flows revise specification "<feedback>"', `  How: ${SKILL}/checkpoints/specification.md`);
        break;
      case 'approvePlan':
        lines.push('  flows approve plan [<task> ...], or flows revise plan "<feedback>"', `  How: ${SKILL}/checkpoints/plan.md`);
        break;
      case 'decideMerge':
        if (need.problem) lines.push(`  It couldn't merge yet: ${need.problem}. Once that's fixed: flows merge --yes`);
        lines.push('  flows merge --yes, or flows merge --no', `  How: ${SKILL}/checkpoints/merge.md`);
        break;
      case 'answer':
        lines.push(`  flows answer ${need.workflowId} "<answer>"`, `  How: ${SKILL}/checkpoints/questions.md`);
        break;
      case 'failed':
      case 'stuck':
        lines.push(`  flows status ${need.workflowId}, and the worker's output: flows logs`);
        break;
    }
  }
  const now = running(s);
  for (const id of started.filter((id) => !now.includes(id))) {
    const loop = s.loops.find((l) => l.workflowId === id);
    if (id === 'pipeline' && s.pipeline?.state === 'done') {
      const p = s.pipeline.status;
      lines.push(`The pipeline is done. Merged: ${p?.merged.join(' ') || 'none'}`);
      for (const line of p?.notMerged ?? []) lines.push(`  Not merged: ${line}`);
      for (const line of p?.unfinished ?? []) lines.push(`  Not finished: ${line}`);
    } else if (loop?.state === 'done' && loop.merged === false && id.startsWith('ralph-')) {
      lines.push(...unmerged({ ...s, loops: [loop] }));
    } else if (!loop || loop.state !== 'failed') {
      // A failed one is a need above already
      lines.push(`${id} ended${loop ? `: ${loop.state}` : ''}. See flows status ${id}`);
    }
  }
  return lines;
}

export async function wait(client: Client, now: boolean): Promise<number> {
  const dir = repoDir();
  let s = await collect(client, dir);
  const started = running(s);
  if (!now && !started.length && !report(s, []).length) {
    console.log(['Nothing runs, and nothing waits for you.', ...unmerged(s)].join('\n'));
    return 0;
  }
  // A decision you just sent takes the workflow a moment, so it looks again before it reports
  if (!now) await sleep(3_000);
  for (;;) {
    if (!now) s = await collect(client, dir);
    const lines = report(s, started);
    if (lines.length || now) {
      console.log(lines.join('\n') || 'Nothing waits for you.');
      const more = now ? [...(running(s).length ? [] : ['Nothing runs.']), ...unmerged(s)] : [];
      if (more.length) console.log(more.join('\n'));
      return 0;
    }
    await sleep(3_000);
  }
}
