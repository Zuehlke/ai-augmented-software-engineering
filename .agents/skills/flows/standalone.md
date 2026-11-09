# A loop on one task of its own

Only when the user asks to build one task on its own, outside the pipeline: there is no review agent and no merge decision, the user decides on the branch.

1. Only a task marked `ready` in `backlog/` can start. Then `flows ralph <task> --detach`, and `flows wait` in the background. It works in `.harness/worktrees/task-<n>`, on the branch `agent/task-<n>`.
2. Its judge's questions go as in `checkpoints/questions.md`, with `flows answer ralph-<TASK> "<answer>"`.
3. Once `flows wait` says it's done, present what the branch brings: `git log --oneline <your branch>..agent/task-<n>` and `git diff <your branch>...agent/task-<n> --stat`. Then ask "Merge agent/task-<n> into <your branch>?" with Merge, Throw away and Keep for now.
   - Merge: `flows merge-branch <task>`. It rebases the branch onto the user's and fast-forwards it, then removes the worktree and the branch. Report what it says, and that the tests should run: `task test`.
   - Throw away: `flows discard <task>`. It removes the workflow, the worktree and the branch, merged or not: only with the user's yes just now.
   - Keep for now: nothing.

When it failed or ran out of runs, tell the user why, from `flows status ralph-<TASK>`: `flows ralph <task> --detach` again goes on from its branch.
