# The merge decision

The loops are done and the review agent read their branches. It's the user's decision.

1. Read `flows status pipeline`: `review` (the review agent's verdict), `approvedBranches` (what a yes merges), `unfinished` (the tasks whose loop failed or ran out of runs) and `into` (the user's branch).
2. Present them, and list each approved task's `## Manual checks` from `backlog/`, if it has any: nobody has done them yet, the user does them before saying yes.
   - Check for conflicts between the branches with `git merge-tree --write-tree --name-only <into> <branch>`. Real conflicts are the user's to resolve or to hand to you: show them before you resolve any.
   - Don't run the tests yourself: each loop ran them, and the merge runs them again on the user's branch, once the branches are merged.
3. Ask "Merge these branches into <into>?" with Merge and Don't merge.
   - Merge: `flows merge --yes`. Don't merge: `flows merge --no`.
4. Report its `Merged`, `Not merged` and `Tests after the merge` lines.

If it says `Not merged yet` (for example uncommitted changes in the user's checkout), tell the user what to fix, then `flows merge --yes` again once they did.
