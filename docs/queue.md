# Queue

## Work core

- Limits on spend and on how deep workers may delegate are not enforced.
- The branch of a finished task stays until a person merges it from the page; nothing removes the branch of a task whose pull request was merged elsewhere, or the folder and branch of a task that failed or was given up.
- A stop between committing a worker's leftovers and recording the settle is not repaired: the attempt stays running with a report and no turn left to end it.
- A vote on the board is counted by the agents who read it; the program records the posts and does not tally them.
- The page shows a task's branch and offers to merge it, and does not yet show a pull request the worker opened; its address is in the worker's report on the board.
- A worker names the session that gave it its task as `parent`; it cannot name the dispatching session of another task, only that task's worker.
- A model bridge can offer tools of its own that never pass through DSH's tool list. Seen with a real model: a worker reached a bridge tool that opens a new top-level session and had the work done there, outside the ledger. The bridge has to leave such a tool out, per preset.
- A worker whose model refuses the task (a turn that ends with no report, no tool call and no change) is settled like any other silent end; trying once more on another route waits until a refusal has been seen on each bridge and can be told from an ordinary stop.
- The dispatch tools are given by preset when a session is made. A session made before its preset was listed gets them the next time the program sends it a message or DSH starts.
- A worker that waits for a board answer from the session that gave it its task waits until that session answers; nothing times it out. The page shows what it waits for.
- Whatever a worker leaves uncommitted is committed as it lies when its task settles, build caches included when the repository ignores none.
