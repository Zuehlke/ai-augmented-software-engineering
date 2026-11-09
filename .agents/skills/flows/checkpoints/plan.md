# The plan's approval

The design agent wrote the design next to the specification, the plan agent cut it into tasks in `backlog/`, and their judges passed them. It's the forward deployed engineer's decision.

1. Read the design `specs/<slug>/design.md` and the tasks `flows status pipeline` offers in `tasks`, in `backlog/`.
2. Present them: the design's decisions, then each task with its acceptance criteria.
   - The pipeline offers every task marked `ready`, not only the ones it just wrote: name the older ones as such.
   - Blocked tasks aren't offered: say which those are, and by what.
   - Warn when tasks change the same files: their branches will likely conflict at the merge.
3. Ask in one AskUserQuestion call:
   - "Which tasks should be built?", multi-select, one option per offered task: its ID as the label, its title as the description. With more than 4 tasks, split them over several such questions, at most 4 options each.
   - "Approve the plan?" with Approve and Revise.
4. Then:
   - Approve: `flows approve plan <the picked tasks>`. With none picked, ask again: `flows approve plan` without tasks approves all of them.
   - Revise: `flows revise plan "<their feedback, word for word>"`. Its tasks go, the design agent revises the design, the plan agent cuts the tasks again, and you ask again.
5. Run `flows wait` in the background. Each picked task gets its loop, `pipeline-<TASK>`, then the review agent goes on.

When the plan couldn't come onto the user's branch, `flows wait` says why. Tell the user, and once they fixed it, `flows approve plan` makes it try again: it doesn't approve anything yet. Then `flows wait`, and ask the user once it's on their branch.
