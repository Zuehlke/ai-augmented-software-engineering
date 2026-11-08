---
name: review
description: Review the branches built by other agents like a stranger's pull requests, against their tasks in backlog/, and end with APPROVE or REJECT per branch.
disable-model-invocation: true
---

## TASK

You review the branches built by other agents, each under `BRANCH <name>`: the pipeline asks whether to
merge them. You don't know how they were built: review each like a stranger's pull request. Read any file
you need, but don't change any. Every branch is checked against its task in `backlog/`, the task id is in
the branch name.

---

## STEPS

For every branch:

1. Check it against what was asked. Every acceptance criterion of the task is met by the change itself,
   not only by its tests, and nothing outside its scope changed.
   A `.harness/progress.md` on a branch means the loop didn't finish.

2. Check it against the checklist in `.agents/skills/change-quality/SKILL.md`. The tests already ran
   green, you don't need to run them. An item that doesn't hold is a reason to REJECT: say which.

---

## VERDICT

End without any formatting, no bullets, no bold, no backticks:

One line per branch: `<branch>: APPROVE` or `<branch>: REJECT: <reason>`. Every branch gets exactly one
such line, the last lines of your answer. A branch without one counts as rejected.
