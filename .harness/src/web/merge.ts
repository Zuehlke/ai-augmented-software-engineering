// Bringing the branch of a finished `flows ralph` loop into yours from `flows watch`, by rebase. Only a pipeline merges by itself.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rebaseAndFastForward } from '../lib/git';
import { branchOf, worktreeName } from '../config';

const git = (repoDir: string, ...args: string[]) => execFileSync('git', args, { cwd: repoDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

// At most this many diffs open at once, so a big branch doesn't flood the IDE with tabs
const MAX_DIFFS = 20;

// Opens what the branch brings in the IDE (VS Code's `code`), one side-by-side diff per file: on the left
// as it was where the branch split off, on the right as the branch has it. Says what it did.
export function openDiff(repoDir: string, branch: string, code = 'code'): string {
  const base = git(repoDir, 'merge-base', 'HEAD', branch).trim();
  const changes = git(repoDir, 'diff', '--name-status', '--no-renames', base, branch).split('\n').filter(Boolean).map((line) => line.split('\t'));
  if (!changes.length) return `${branch} changes nothing.`;
  const dir = mkdtempSync(path.join(os.tmpdir(), `flows-diff-${branch.replace(/\//g, '-')}-`));
  // A file as it is in a commit, empty where it doesn't exist (added or deleted)
  const side = (name: string, rev: string, file: string, exists: boolean) => {
    const target = path.join(dir, name, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, exists ? execFileSync('git', ['show', `${rev}:${file}`], { cwd: repoDir, stdio: ['ignore', 'pipe', 'ignore'] }) : '');
    return target;
  };
  try {
    for (const [status, file] of changes.slice(0, MAX_DIFFS)) {
      const before = side('before', base, file, status !== 'A');
      const after = side('after', branch, file, status !== 'D');
      execFileSync(code, ['--reuse-window', '--diff', before, after], { stdio: 'ignore', timeout: 10_000 });
    }
  } catch {
    return `Couldn't open the IDE, is \`${code}\` on the PATH? In a terminal: git diff HEAD...${branch}`;
  }
  const more = changes.length > MAX_DIFFS ? `, the first ${MAX_DIFFS} of ${changes.length}` : '';
  return `Opened the diff of ${changes.length === 1 ? '1 file' : `${changes.length} files`} in the IDE${more}.`;
}

// The GitLab of the course, where the lecturers show a loop's work as a merge request
export const GITLAB_HOST = 'codehub.zuehlke.com';

export interface MergeRequestOptions {
  token: string; // GITLAB_TOKEN in .devcontainer/.env, a token with the api scope
  host?: string;
  fetch?: typeof fetch;
  pushTo?: string; // where to push instead of the GitLab remote, for the tests
}

// Create merge request in a task's dialog, for the lecturers' demo: pushes the branch you're on as demo/<it> and the
// loop's branch as demo/<branch>, then opens a merge request between the two. Under demo/, so a merge in GitLab never
// changes a lab branch. Says what it did, with the merge request's link, or what's missing.
export async function createMergeRequest(repoDir: string, branch: string, title: string, options: MergeRequestOptions): Promise<string> {
  const host = options.host ?? GITLAB_HOST;
  const project = gitlabProject(repoDir, host);
  if (!project) return `This checkout has no remote on ${host}, so there's nowhere to open a merge request.`;
  const into = git(repoDir, 'rev-parse', '--abbrev-ref', 'HEAD').trim();
  const [source, target] = [`demo/${branch}`, `demo/${into}`];

  // The token goes to git as an HTTP header in the environment, so it's neither in the command line nor in .git/config
  const pushTo = options.pushTo ?? `https://${host}/${project}.git`;
  const header = `Authorization: Basic ${Buffer.from(`oauth2:${options.token}`).toString('base64')}`;
  try {
    execFileSync('git', ['push', '--force', '--quiet', pushTo, `HEAD:refs/heads/${target}`, `${branch}:refs/heads/${source}`], {
      cwd: repoDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.extraHeader', GIT_CONFIG_VALUE_0: header },
    });
  } catch (err) {
    const why = String((err as { stderr?: Buffer }).stderr ?? '').trim().split('\n').pop();
    return `Couldn't push ${source} and ${target} to ${host}: ${why || 'git push failed'}. Does GITLAB_TOKEN have the api scope?`;
  }

  const api = `https://${host}/api/v4/projects/${encodeURIComponent(project)}/merge_requests`;
  const call = options.fetch ?? fetch;
  const headers = { 'PRIVATE-TOKEN': options.token, 'content-type': 'application/json' };
  const created = await call(api, { method: 'POST', headers, body: JSON.stringify({ source_branch: source, target_branch: target, title, remove_source_branch: true }) });
  if (created.ok) {
    const mr = (await created.json()) as { iid: number; web_url: string };
    return `Opened merge request !${mr.iid} from ${source} into ${target}: ${mr.web_url}`;
  }
  // 409: one is open already, from an earlier click. It shows the new push too.
  if (created.status === 409) {
    const open = await call(`${api}?state=opened&source_branch=${encodeURIComponent(source)}&target_branch=${encodeURIComponent(target)}`, { headers });
    const [mr] = open.ok ? ((await open.json()) as { iid: number; web_url: string }[]) : [];
    if (mr) return `Merge request !${mr.iid} was already open, now with the latest push: ${mr.web_url}`;
  }
  return `Pushed ${source} and ${target}, but ${host} didn't open the merge request (${created.status}). Open it by hand from ${source} into ${target}.`;
}

// The GitLab project of the remote on that host, for example ai-augmented-software-engineering/lab
function gitlabProject(repoDir: string, host: string): string | undefined {
  for (const line of git(repoDir, 'remote', '-v').split('\n')) {
    const url = line.split(/\s+/)[1] ?? '';
    const found = url.match(new RegExp(`^(?:https://(?:[^@/]+@)?${host.replace(/\./g, '\\.')}/|git@${host.replace(/\./g, '\\.')}:)(.+?)(?:\\.git)?$`));
    if (found) return found[1];
  }
  return undefined;
}

// Merge in a task's dialog: rebases the branch onto the one you're on and fast-forwards that, see lib/git.ts.
// Then removes the loop's worktree and branch. Says what it did, or how to do it by hand.
export async function mergeIntoYours(repoDir: string, branch: string): Promise<string> {
  const into = git(repoDir, 'rev-parse', '--abbrev-ref', 'HEAD').trim();
  const { result, worktree } = await rebaseAndFastForward(repoDir, branch);
  if (result === 'conflict') {
    const byHand = worktree ? `git -C ${path.relative(repoDir, worktree) || '.'} rebase ${into}` : `git rebase ${into} ${branch}`;
    return `Couldn't rebase ${branch} onto ${into}, nothing changed. Do it by hand: ${byHand}`;
  }
  if (result === 'not fast-forward') {
    return `Rebased ${branch}, but couldn't fast-forward ${into}, maybe your uncommitted changes are in the way: git merge --ff-only ${branch}`;
  }
  // The loop's worktree and branch are done with, so a later loop on the task starts fresh
  try {
    if (worktree) git(repoDir, 'worktree', 'remove', worktree);
    git(repoDir, 'branch', '-d', branch);
  } catch {
    return `Rebased ${branch} onto ${into} and fast-forwarded it, but kept its worktree: it has changes the loop didn't commit. Run the tests: task test`;
  }
  return `Rebased ${branch} onto ${into} and fast-forwarded it, and removed the branch. Run the tests: task test`;
}

// Throw away in a task's dialog: throws a loop's work away, so the next loop on the task starts fresh. Removes its
// worktree, uncommitted changes and all, and deletes its branch, merged or not. Says what it did.
export function discardBranch(repoDir: string, task: string): string {
  const branch = branchOf(task);
  const worktree = path.join(repoDir, '.harness/worktrees', worktreeName(task));
  const removed: string[] = [];
  if (existsSync(worktree)) {
    git(repoDir, 'worktree', 'remove', '--force', worktree);
    removed.push(path.relative(repoDir, worktree));
  }
  if (git(repoDir, 'branch', '--list', branch).trim()) {
    git(repoDir, 'branch', '-D', branch);
    removed.push(branch);
  }
  return removed.length ? `Threw away ${removed.join(' and ')}.` : `${task} has no worktree or branch.`;
}
