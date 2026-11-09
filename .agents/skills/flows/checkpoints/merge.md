# The merge decision

The loops are done, each finished task is merged into the review branch, and the review agent read it. It's the user's decision.

1. Read `flows status pipeline`: `reviewBranch` (what a yes merges), `inReview` (the tasks' branches in it), `testsPass` (the tests on it), `review` (the review agent's verdict, APPROVE or REJECT for the whole branch), `notMerged` (the tasks that conflicted with the review branch), `unfinished` (the tasks whose loop failed or ran out of runs) and `into` (the user's branch).
2. Present them, and list each task's `## Manual checks` from `backlog/`, if it has any: nobody has done them yet, the user does them before saying yes.
   - Don't run the tests yourself: the pipeline ran them on the review branch.
3. Ask "Merge <reviewBranch> into <into>?" with Merge and Don't merge. A yes fast-forwards `<into>` to it.
   - Merge: `flows merge --yes`. Don't merge: `flows merge --no`.
4. Report its `Merged` and `Not merged` lines.

If it says `Not merged yet` (for example uncommitted changes in the user's checkout), tell the user what to fix, then `flows merge --yes` again once they did.
