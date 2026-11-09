# The specification's approval

The research agent wrote the specification, and its judge passed it. It's the spec engineer's decision.

1. Read it: `flows status pipeline` names it in `specification`, `specs/<slug>/specification.md` on the user's branch.
2. Present it: the goal, the open questions it settled and the acceptance criteria.
3. Ask "Approve the specification?" with Approve and Revise.
   - Approve: `flows approve specification`. The design agent goes on.
   - Revise: `flows revise specification "<their feedback, word for word>"`. The research agent revises it, its judge checks it again, and you ask again.
4. Run `flows wait` in the background.

When the specification couldn't come onto the user's branch, for example because of uncommitted changes, `flows wait` says why. Tell the user, and once they fixed it, `flows approve specification` makes it try again: it doesn't approve anything yet. Then `flows wait`, and ask the user once it's on their branch.
