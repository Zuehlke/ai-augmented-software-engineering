import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createMergeRequest, discardBranch, mergeIntoYours, openDiff } from '../src/web/merge';

// A repository on main with the branch agent/task-5, the way a `flows ralph` loop leaves it
function repo(conflicting = false): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'merge-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  writeFileSync(path.join(dir, 'a.txt'), 'one\n');
  git('add', '.');
  git('commit', '-qm', 'Start');
  git('checkout', '-qb', 'agent/task-5');
  writeFileSync(path.join(dir, 'a.txt'), 'two\n');
  git('commit', '-qam', 'Change a');
  git('checkout', '-q', 'main');
  if (conflicting) {
    writeFileSync(path.join(dir, 'a.txt'), 'three\n');
    git('commit', '-qam', 'Change a too');
  }
  return dir;
}

const run = (dir: string, ...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();

test('it rebases onto main without a merge commit, then the branch goes', async () => {
  const dir = repo();
  writeFileSync(path.join(dir, 'b.txt'), 'main moved on\n');
  run(dir, 'add', '.');
  run(dir, 'commit', '-qm', 'Main moves on');
  assert.match(await mergeIntoYours(dir, 'agent/task-5'), /^Rebased agent\/task-5 onto main/);
  assert.equal(run(dir, 'log', '--format=%s'), 'Change a\nMain moves on\nStart');
  assert.equal(run(dir, 'rev-list', '--merges', 'HEAD'), '');
  assert.equal(run(dir, 'branch', '--list', 'agent/task-5'), ''); // it's in, so the branch goes
});

test('a branch checked out in the loop’s worktree rebases there, then the worktree and the branch go', async () => {
  const dir = repo();
  writeFileSync(path.join(dir, 'b.txt'), 'main moved on\n');
  run(dir, 'add', '.');
  run(dir, 'commit', '-qm', 'Main moves on');
  run(dir, 'worktree', 'add', '-q', '.harness/worktrees/task-5', 'agent/task-5');
  assert.match(await mergeIntoYours(dir, 'agent/task-5'), /^Rebased .* and removed the branch/);
  assert.equal(run(dir, 'log', '--format=%s'), 'Change a\nMain moves on\nStart');
  assert.equal(existsSync(path.join(dir, '.harness/worktrees/task-5')), false);
  assert.equal(run(dir, 'branch', '--list', 'agent/task-5'), '');
});

test('on a conflict, rebasing changes nothing', async () => {
  const dir = repo(true);
  const head = run(dir, 'rev-parse', 'HEAD');
  const branch = run(dir, 'rev-parse', 'agent/task-5');
  assert.match(await mergeIntoYours(dir, 'agent/task-5'), /^Couldn't rebase/);
  assert.equal(run(dir, 'rev-parse', 'HEAD'), head);
  assert.equal(run(dir, 'rev-parse', 'agent/task-5'), branch);
  assert.equal(run(dir, 'status', '--porcelain'), '');
  assert.equal(run(dir, 'worktree', 'list').split('\n').length, 1); // the temporary worktree is gone
});

test('the diff opens in the IDE, one side-by-side diff per file the branch changes', () => {
  const dir = repo();
  run(dir, 'checkout', '-q', 'agent/task-5');
  writeFileSync(path.join(dir, 'new.txt'), 'new\n');
  run(dir, 'add', '.');
  run(dir, 'commit', '-qm', 'Add new');
  run(dir, 'checkout', '-q', 'main');
  // A fake `code` that writes down the files it was asked to compare
  const calls = path.join(dir, 'calls.txt');
  const code = path.join(dir, 'code');
  writeFileSync(code, `#!/bin/sh\nshift 2\nprintf '%s|%s\\n' "$1" "$2" >> ${calls}\n`);
  chmodSync(code, 0o755);
  assert.equal(openDiff(dir, 'agent/task-5', code), 'Opened the diff of 2 files in the IDE.');
  const pairs = readFileSync(calls, 'utf8').trim().split('\n').map((line) => line.split('|').map((file) => readFileSync(file, 'utf8')));
  assert.deepEqual(pairs, [['one\n', 'two\n'], ['', 'new\n']]);
  assert.match(openDiff(dir, 'agent/task-5', 'no-such-ide'), /^Couldn't open the IDE/);
});

test('a merge request pushes the loop\'s branch and opens one into yours as GitLab has it, or finds the open one', async () => {
  const dir = repo();
  const remote = mkdtempSync(path.join(os.tmpdir(), 'gitlab-'));
  run(remote, 'init', '-q', '--bare');
  run(dir, 'push', '-q', remote, 'main');
  const remoteMain = run(remote, 'rev-parse', 'main');
  writeFileSync(path.join(dir, 'b.txt'), 'not pushed\n');
  run(dir, 'add', '.');
  run(dir, 'commit', '-qm', 'Only local');
  run(dir, 'remote', 'add', 'origin', 'https://codehub.zuehlke.com/ai-augmented-software-engineering/lab.git');
  // A fake GitLab API: the first POST opens !7, the next one finds it open already
  const calls: { url: string; method: string; body?: Record<string, unknown> }[] = [];
  const fakeFetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const mr = { iid: 7, web_url: 'https://codehub.zuehlke.com/ai-augmented-software-engineering/lab/-/merge_requests/7' };
    if (init?.method === 'POST') return calls.length === 1 ? Response.json(mr, { status: 201 }) : Response.json({ message: ['exists'] }, { status: 409 });
    return Response.json([mr]);
  }) as typeof fetch;
  const options = { token: 'secret', fetch: fakeFetch, pushTo: remote };

  assert.equal(
    await createMergeRequest(dir, 'agent/task-5', 'TASK-5 Change a', options),
    'Opened merge request !7 from agent/task-5 into main: https://codehub.zuehlke.com/ai-augmented-software-engineering/lab/-/merge_requests/7',
  );
  assert.equal(run(remote, 'rev-parse', 'agent/task-5'), run(dir, 'rev-parse', 'agent/task-5'));
  assert.equal(run(remote, 'rev-parse', 'main'), remoteMain); // your branch is never pushed
  assert.equal(calls[0].url, 'https://codehub.zuehlke.com/api/v4/projects/ai-augmented-software-engineering%2Flab/merge_requests');
  assert.deepEqual(calls[0].body, { source_branch: 'agent/task-5', target_branch: 'main', title: 'TASK-5 Change a', remove_source_branch: true });

  assert.match(await createMergeRequest(dir, 'agent/task-5', 'TASK-5 Change a', options), /^Merge request !7 was already open/);
  assert.match(calls[2].url, /\?state=opened&source_branch=agent%2Ftask-5&target_branch=main$/);
  assert.doesNotMatch(run(dir, 'config', '--list'), /extraheader|secret/i); // the token never lands in .git/config
});

test('a merge request needs a remote on codehub', async () => {
  const dir = repo();
  run(dir, 'remote', 'add', 'origin', 'https://github.com/Zuehlke/ai-augmented-software-engineering.git');
  assert.equal(await createMergeRequest(dir, 'agent/task-5', 'TASK-5', { token: 'secret' }), "This checkout has no remote on codehub.zuehlke.com, so there's nowhere to open a merge request.");
});

test('throwing a loop away removes its worktree, uncommitted changes and all, and its unmerged branch', () => {
  const dir = repo();
  run(dir, 'worktree', 'add', '-q', '.harness/worktrees/task-5', 'agent/task-5');
  writeFileSync(path.join(dir, '.harness/worktrees/task-5/c.txt'), 'not committed\n');
  assert.equal(discardBranch(dir, 'TASK-5'), 'Threw away .harness/worktrees/task-5 and agent/task-5.');
  assert.equal(existsSync(path.join(dir, '.harness/worktrees/task-5')), false);
  assert.equal(run(dir, 'branch', '--list', 'agent/task-5'), '');
  assert.equal(run(dir, 'log', '--format=%s'), 'Start'); // your branch stays as it was
  assert.equal(discardBranch(dir, 'TASK-5'), 'TASK-5 has no worktree or branch.');
});
