---
name: review
description: Review the review branch, where the tasks built by other agents are merged, like a stranger's pull request, against their tasks in backlog/, and end with APPROVE or REJECT.
disable-model-invocation: true
---

## TASK

You review a branch where the branches built by other agents are merged, one per task: the pipeline asks
whether to merge it. You don't know how they were built: review it like a stranger's pull request. Read any
file you need, but don't change any. Every task is checked against its file in `backlog/`, the task id is in
its branch's name.

---

## STEPS

1. Check every task against what was asked. Every acceptance criterion of the task is met by the change
   itself, not only by its tests, and nothing outside its scope changed.
   A `.harness/progress.md` on the branch means a loop didn't finish.

2. Check the tasks together: they fit, and none undoes or breaks another.

3. Check it against the checklist in `.agents/skills/change-quality/SKILL.md`. The pipeline ran the tests
   on the branch, you don't need to run them: failing tests are a reason to REJECT. An item that doesn't
   hold is a reason to REJECT: say which.

---

## VERDICT

End without any formatting, no bullets, no bold, no backticks:

One line, the last line of your answer: `APPROVE`, or `REJECT: <reason>`, naming the task. Without it, the
branch counts as rejected.
