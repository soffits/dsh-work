# Queue

## Work core

- Questions (`work/ask` is emitted, nothing listens), the project list and the board have no page yet; a project is adopted only through the `workCore` service.
- In a profile that mounts tools at the root instead of in presets, the `work-worker` preset does not slim a worker's tool list (seen in the e2e: 25 tools).
- Limits on spend and on how deep workers may delegate are not enforced.
- The worktree and branch of a task that did not land (review, failed, blocked) stay until a person lands it; nothing removes those of a task that is requeued or given up.
- A stop between committing a worker's leftovers and recording the settle is not repaired: the attempt stays running with a report and no turn left to end it.
- A write area is checked when the task settles, not while the worker writes; a worker can still write anywhere its sandbox lets it, the result just does not land.
- Where a profile mounts DSH's subagent tools at the root, a worker on a DSH model is told by DSH's own runtime text that it is the root agent and may use `send_message`, which the core has taken away.
