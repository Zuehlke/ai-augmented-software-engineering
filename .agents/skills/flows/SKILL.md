---
name: flows
description: Steer the orchestration pipeline from chat instead of flows watch. Start it on a feature request, answer its judges, approve or revise the specification and the plan, decide the merge, run a loop on a task of its own.
disable-model-invocation: true
---

Use this skill to run the `flows` CLI for the user, here in chat, instead of the page of `flows watch`. The user decides, you operate the commands.
How the harness works is in `.harness/README.md`, the usage in `flows --help`: don't repeat them here.

## Commands

| Intent | Command |
| --- | --- |
| Start the pipeline on a feature request (research, specification approval, design, plan, plan approval, implement, review, merge decision) | `flows start "<request>"` |
| Wait until something needs the user (in the background) | `flows wait` |
| What needs the user right now | `flows wait --now` |
| See state | `flows status [workflow]` |
| Worker and agent output | `tail -n 100 ~/.flows/worker.log` |
| Answer a judge | `flows answer <workflow> "<answer>"` |
| Approve the specification, or the plan with the tasks to build | `flows approve specification`, `flows approve plan TASK-1 TASK-2` |
| Send the specification or the plan back with feedback | `flows revise specification "<feedback>"`, `flows revise plan "<feedback>"` |
| Merge decision | `flows merge --yes`, `flows merge --no` |
| A loop on one task of its own, outside the pipeline | `flows ralph <task> --detach` |
| Bring a finished loop's branch into the user's branch, or throw its work away | `flows merge-branch <task>`, `flows discard <task>` |
| Stop and clean up | `flows cleanup` |

Workflow IDs: `pipeline`, `pipeline-<TASK>` (the pipeline's loops), `ralph-<TASK>` (a loop of its own).
Each runs once at a time: starting one that is already running follows it instead.

## Only the pipeline

Work runs through the pipeline, so every implemented task gets the review agent and the merge decision. Its agents do the research, the design and the plan: you don't write them in chat.
`flows ralph` is the one exception, and only when the user asks to build one task on its own: it gets no review agent, see `standalone.md`.
There is no command for one other step on its own here, such as planning only: when the user asks for that, say so, and offer the pipeline instead.

## Rules

- Run `flows status` before starting. If a workflow is already running, follow it instead of starting it twice.
- Never run `flows watch`, `flows worker` or `flows logs`: they don't return. Never run `flows start` again to follow a pipeline, or `flows merge` without `--yes` or `--no`: they ask on a terminal you don't have, and no answer counts as no.
- When `flows` says Temporal or the worker isn't running, tell the user to run `task flows:start`.
- Report workflow IDs, `flows watch` (http://localhost:8234) and the Temporal UI (http://localhost:8233) to the user. They can decide on the page too: it sends the same signals.
- `AGENT=copilot` selects Copilot CLI for the workflow's agents, the default is Claude.

## Waiting for the user

The pipeline runs for minutes to hours. Don't poll `flows status`: after every command that starts or moves it (`start`, `approve`, `revise`, `answer`, `merge`, `ralph`), run `flows wait` with `run_in_background`. It returns once something needs the user, or something ended, and you get a turn then.
For each need it prints the commands that answer it, and the page of this skill that says how: read that page, then follow it.

- a checkpoint: `checkpoints/specification.md`, `checkpoints/plan.md`, `checkpoints/merge.md`
- a judge's question: `checkpoints/questions.md`
- a loop of its own that is done: `standalone.md`
- a failed or stuck workflow: tell the user why, and what `flows status <workflow>` and the worker's output say
- the pipeline is done: report its `Merged`, `Not merged` and `Not finished` lines

Keep one `flows wait` running at a time. When it returns a need the user leaves open for now, don't start it again until they decided: it would return the same need at once. A failed workflow stays a need until `flows cleanup`.

## Ask the user

Ask every decision with the AskUserQuestion tool, never as plain text in the chat, after you presented what it decides on. Never preselect or recommend an option.
Feedback the user types under "Other" goes word for word into `flows revise`; when they only pick Revise, ask what to change before you send anything.
Only send decisions the user has just given in this conversation. Never approve, merge, discard or run `flows cleanup` on your own initiative.

## Cleanup and the user's branch

- `flows cleanup` stops every running workflow and removes the agents' worktrees: only when the user asks for it. It deletes only merged `agent/*` branches, unmerged ones stay unless `--discard` is given (it deletes their work). `--forget` also deletes the finished workflows, so `flows watch` starts empty.
- The pipeline commits its specification, design and tasks onto the branch the user is on. Stopping it doesn't undo those commits, so tell the user about them.
