# A judge's question

A judge found something only the user can decide, in the research, the design, the plan or a loop. `flows wait` says which workflow asks, and the question.

1. Show the question, and what it's about: the task (`backlog/<TASK>-*.md`) for a loop, the specification or the design for the others.
2. Ask it with AskUserQuestion as it is, with the plausible answers it names as options. Don't reword it.
3. Never answer it unless the user supplied the answer. Send it word for word, the label they picked or what they typed under "Other":
   - in the pipeline's research, design or planning: `flows answer pipeline "<answer>"`
   - in one of its loops: `flows answer pipeline-<TASK> "<answer>"`
   - in a loop of its own: `flows answer ralph-<TASK> "<answer>"`
4. Run `flows wait` in the background. The agent's next run gets the answer.
