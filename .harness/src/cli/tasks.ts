// `flows merge-branch <task>` and `flows discard <task>`: what a task's dialog in flows watch does with the branch of a
// loop of its own (`flows ralph`), from the command line. The same checks and the same code, see web/actions.ts.
import type { Client } from '@temporalio/client';
import { actions, parseAction } from '../web/actions';
import { collect } from '../web/collect';
import { wiring } from '../web/server';
import { agent, repoDir } from './common';

export async function onTask(client: Client, kind: 'mergeBranch' | 'discard', task: string | undefined): Promise<number> {
  if (!task) {
    console.error(`Usage: flows ${kind === 'mergeBranch' ? 'merge-branch' : 'discard'} <task>`);
    return 1;
  }
  const dir = repoDir();
  const snapshot = await collect(client, dir);
  const { workflows, repo } = wiring(dir, () => client);
  console.log(await actions(dir, () => snapshot, workflows, repo, agent).act(parseAction(JSON.stringify({ kind, task }))));
  return 0;
}
