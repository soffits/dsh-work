# Queue

## Work core

- Landing a done task: the worker's branch (`work/t<task>-…`) stays in its worktree; nothing merges it yet, and finished worktrees are not removed.
- A crash between recording an attempt and opening its session leaves an attempt with no session; `recover` does not reopen it yet.
- Questions (`work/ask` is emitted, nothing listens), the project list and the board have no page yet; a project is adopted only through the `workCore` service.
- A lead preset is not shipped yet; any session can be adopted and is cut down to the allow-list.
- In a profile that mounts tools at the root instead of in presets, the `work-worker` preset does not slim a worker's tool list (seen in the e2e: 25 tools).
- Limits on spend and on how deep workers may delegate are not enforced.
