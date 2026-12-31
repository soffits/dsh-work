# Queue

## Work core

- Questions (`work/ask` is emitted, nothing listens), the project list and the board have no page yet; a project is adopted only through the `workCore` service.
- Limits on spend and on how deep workers may delegate are not enforced.
- The worktree and branch of a task that did not land (review, failed, blocked) stay until a person lands it; nothing removes those of a task that is requeued or given up.
- A stop between committing a worker's leftovers and recording the settle is not repaired: the attempt stays running with a report and no turn left to end it.
- A write area is checked when the task settles, not while the worker writes; a worker can still write anywhere its sandbox lets it, the result just does not land.
- Where a profile mounts DSH's subagent tools at the root, a worker on a DSH model is told by DSH's own runtime text that it is the root agent and may use `send_message`, which the core has taken away.
- A model bridge can offer tools of its own that never pass through DSH's tool list. Seen with a real model: a worker reached a bridge tool that opens a new top-level session and had the work done there, outside the ledger. The core cannot take such a tool away; the bridge has to, per preset.
- The lead's fields (`title`, `task`, `done_when`, `report`) are capped and the brief says they add no requirement, but a lead can still phrase an instruction inside them; nothing reads them for that.
- A worker's environment still carries the home's credentials (git, package registries); the publish gate is a pattern on shell commands.
- A held task carries `hold` (`code`, `paths`, `text`) beside the English sentence in `held`; the page still shows the sentence.
- A worker whose model refuses the task (a turn that ends with no report, no tool call and no change) is settled like any other silent end; trying once more on another route waits until a refusal has been seen on each bridge and can be told from an ordinary stop.
- A guard on DSH's `bash` does not see a command a vendor program runs with its own shell; the publish gate holds only where the bridge routes the shell through DSH.
