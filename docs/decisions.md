# Decisions

## A lens over DSH, not a second chat app (2026-11)

The real conversation with a worker lives in its DSH session. So a chat here shows the board's comments (the durable thread everyone shares) next to short milestones read from DSH's own session log: when a session started and how it finished, with the first line of its last answer. Each session is a chip that opens DSH's own session view, and the page never re-renders transcripts or tool steps. Names, titles and running state come from DSH's services (`sessionQuery`, `agents`) at request time, not from a registry of our own. A reply is a board comment, delivered by the board into the session through DSH's own steering (`agent.steer`, and the subagent host for children), so it also shows up in the worker's real session.

The data stays in the board's command line, which works with any harness, and the page stays thin. If DSH's own agent teams or an inbox grows into this, the page can move to it without moving the data.

Compared: [dsh-chat](https://github.com/baixianger/dsh-chat) keeps rooms in memory, adds model tools, queues messages for the next turn and can't reach subagents. Its mention chips inspired the kit's composer. Slack and Zulip topic threads gave us one thread per subject. Telegram gave the bubble layout, with your own messages on the right.

## Working now comes from DSH, not from the board (2026-11)

Who is running is DSH's fact, so the strip above the columns reads the agent registry at request time (`agents.list()`) and matches each running session to the open issues that name it as assignee. A child that holds no issue is flagged "no issue": the board can't show work it doesn't know about. It is a main session or a child that decides this, not a title or a name. Nothing is polled: DSH's `agent/created`, `agent/status` and `agent/disposed` events become a `live` notice on the page's event stream (bursts merged for 150 ms), and the strip refetches only itself. A session's title is named to people, so only viewers who read every room see the strip.

## Who gets a message

The board owns two answers and the page asks for them: who is in a chat (`participants`, which is also what `@all` reaches) and who a message was really delivered to (`comment --json`). Before 0.4 the page worked out both itself, and the two disagreed.

The page keeps one decision, because it needs DSH's live state. With no mention from a person, a message goes to the assignee; when there is none, or its session is archived, to the participants loaded in DSH; and when that leaves nobody, to the main session. `@name` goes to that name alone. Nobody is added silently, and the composer says what will happen before the message is sent.

The main session is looked up, not configured. A name claimed on the board stayed with the session that claimed it long after that session was archived, so messages went there. The harness already knows which chat a person wrote in last, so `mainSession` asks it, per person.

A mention of a person is for readers: the page shows it to them, and the board doesn't wait for a session to claim it.

## Topics are chats (2026-12)

A board topic is a discussion between sessions with nobody assigned: notes that hold the question and the decision, and comments under them. The page shows every open one, with the notes pinned on top. It leaves out the start and finish of the sessions in it, which mostly belong to other work. Opening, inviting to and closing a discussion stay with the board.

## Read marks

A count of comments seen per room, per person (`<dataDir>/<person>/read.json`). Comments are append-only, so a count is an exact cursor. On a first visit everything counts as read up to where it stands, but a room whose first comment came after that starts unread, so a new mention isn't missed.

## Links by query, not path

DSH serves plugin pages as panels without their own paths, and plugin HTTP routes live only under `/api`. So links use a query (`?work=...`), which the client reads and removes, as the inbox's `?notify-inbox=` does.

## One room per session (2026-12)

Issue chats cover talk that belongs to a piece of work; agents in different trees had no place to talk without opening an issue, so they mostly didn't. The board now keeps a room per session (`<board>/rooms/`, read with `list --rooms`), and the page lists them among the issue chats in one list, newest message first, titled by the session's claimed name and DSH's title for it. A room is the same lens as an issue chat: the board's comments, DSH's milestones, no transcript of ours. Writing in a room is a board comment on the session's room, delivered by the board to the session (and to anyone `@`-mentioned).

Archive state is DSH's fact, read from its workspace registry on each request and never copied, so a room is archived exactly when its session is, and unarchiving brings it back. An archived session's room leaves the list and sits under Archived; it stays in the list while it holds a message the viewer hasn't read, since a job run archives itself right after speaking and a reply to it would otherwise vanish. Archive and unarchive events become a page notice after a short settle (DSH fires the unarchive event before the flag changes).

Not done: an own archive flag per room, rooms for people, a transcript of the session inside its room.

## Work core

- State belongs to the program: every dispatch, attempt, report, check, question and wake-up is a row the core writes in one SQLite file through one writer. A model never keeps the list by running commands, so a forgotten command cannot lose work.
- The lead's words cannot reach a worker except through four word-limited fields and through forwarding a person's message whole. There is no free-text slot, so requirements can only come from people; the limits live in `limits.json`.
- A task names its write area, and two tasks whose areas overlap never run together. Parallel workers are only faster when they do not write the same files, so the core enforces the condition instead of leaving it to judgment.
- The program builds the brief: a fixed page, the people's messages quoted as written, the four fields. The brief text and the commit each write area started from are stored with the attempt, so any attempt can be run again later.
- The program, not the worker, runs the check command, in the worker's worktree, after the report. A failing check goes back to the same worker once; a second failure fails the task.
- A turn settles an attempt only when it consumed a message the program sent (the brief, a check result, an answer). A turn a person starts by typing into the worker's session settles nothing; their message is recorded as a source and noted on the board.
- Agents have no messages to each other. The board is the one shared place; a post wakes only the tasks it names.
- A lead keeps an allow-list of read-only tools, found by asking DSH which of the configured names it inherits (`tools.restrict` refuses a name that is not inherited). It gets no shell: a read-only shell needs a sandbox this kind of host may not have.
- Program messages enter a session as user messages whose request id starts with `work:`. A message with an unknown source kind is context only and does not start a model step, so a kind of our own cannot carry a brief.
- A worker without a route runs on its lead's model.
- The core is a separate row in this package, so the page works without it and a profile turns it on by itself.
- The program lands the work. When a task settles, it commits whatever the worker left uncommitted in its worktree, and for a task that passed it merges that commit into the project folder and removes the worktree and branch. It does not merge when the project folder has uncommitted changes, when the merge is not clean, or when the diff touches a path outside the task's write areas; the task then waits in review with the reason on the board, and a person lands it (`land`) once the reason is gone. A report with issues is never merged by the program. Merges into one project run one at a time.
- A worker that cannot start (no such route, the session cannot be created) fails its task at once: the lead reads the reason in the answer to its dispatch call, or on the board when the task started later from the queue. A route named on a task is waited for, since bridges register their provider a moment after DSH starts.
- Delivering the brief is itself a recorded step, so a restart sends it again only to an attempt that never got it, and opens the session of an attempt that never had one.
- A project is its DSH workspace when there is one: adopting a session attaches it to the workspace of the folder and pins it, so the sidebar lists the lead first with its workers under the same workspace. A project keeps one lead; adopting a second is refused.
- A lead or worker session that did not get its preset is refused, and its task fails with the reason. DSH falls back to a bare session when a preset is unusable (one row with an invalid config is enough), and a bare session has only the work tools: a real model given a task and no shell found another way to get one. The end-to-end run is on the web layout for the same reason: the stdio layout mounts every tool at the root, so a broken preset goes unnoticed there.
- Projects are a third view, not a new shape for Board and Chats: those read the board command, projects read the core's ledger, and one list fed by two sources would hide which one a row came from. The view and the sidebar occupants exist only while the `workCore` service runs.
- The page reads the core only through its service (`summary`, `overview`, `questions`, `roles`) and writes only through `answer`, `say`, `land`, `create`, `adopt`. It keeps no copy: every recorded step of the core arrives as one `core` notice on the page's event stream and the open views read again.
- Open questions sit above everything and across projects, because a worker waits on each of them. A choice answers with one click.
- The left column stays DSH's own sidebar. Workers are root sessions attached to the project's workspace and the lead is pinned there, so the sidebar already groups a project's conversations; the page only adds marks to rows through `sidebar.session.row.trailing` and `.hover`. The leading seat is the row's status cell and is shown only while a row is idle, so it cannot carry a mark that must always show. What a click on a workspace's header opens cannot be changed from a plugin.
- A board message from the page reaches only `@lead` and tasks of that project; any other `@name` is refused with the name, before anything is posted.
- A project is a folder, not a repository. When the folder is a repository, a task gets one worktree of it. When it holds repositories, a task gets a folder of its own with a worktree of each repository its write areas touch, at the same relative paths; the rest of the project is read from the project folder, which the brief names. When it holds none, the work happens in place and nothing is merged. A task whose areas are partly in repositories and partly not is refused, since half of its changes could not be kept apart. Landing checks every repository first (clean, and mergeable by a merge that touches nothing) and merges only when all would go through, so a task is in the project whole or not at all.
- A worker does not publish. Its shell refuses the ordinary commands for it (`git push`, package publishing, pull requests and releases through `gh`), and its page says so. This stops the ordinary case, not a worker set on it: a script or an alias gets through, and only taking the credentials out of a worker's environment would close that.
- The privacy of a home cannot reach a worker as a rule, since workers carry none of the home's rules. So the program reads what a task added against a file of patterns the home keeps, and does not merge a match; the board names the files, never the text.
- The `task` field is optional and short. Real leads used it for instructions and hints of their own ("fix causes; don't weaken tests", "the test script starts its own interpreter"). A piece that is the whole request needs no words of the lead at all, and a fact the lead found belongs on the board, where the people and every worker read it and where it stays on record.
- The graph of a project is the flow of its work, not who talks to whom. Workers speak to the lead and the board only, so a graph of conversations is a star whatever happens; the flow (message, task, attempts, where it stands) is what differs from project to project. The lead is drawn where a message becomes tasks, once per message, because as one node every line would pass through it.
- The graph is laid out by the page itself in fixed columns and row heights, one row per task, and scrolls with the page: no layout library, no pan or zoom. `src/graph.js` decides what is in it (groups, folds, the life of each task, attempt and question, the steps) and is tested; `client.js` only places and draws. Two parts have no DSH primitive: the lines are one inline SVG under the nodes, and the replay handle is the browser's own range input.
- The replay is the ledger's event list read again, with people's messages put in by their time; nothing is recorded for it. It keeps the newest 500 steps. Which task waited for which at a step comes from the tasks' shared write areas and their states then.
- The page words a held task from the core's code (`hold.code`, with `hold.paths` apart) and falls back to the core's English sentence for a code it does not know; a test reads the codes out of the core's source so a new one cannot ship unworded.
- A question still open when its attempt settles is closed as moot: the worker reported without the answer, so an answer would reach nobody, and it must not keep asking a person.
- A person's message is recorded when it arrives in a session's inbox, not when the model reads it: a worker inside a long command reads it minutes later, and the board and the graph must show her words at once. The same message read later is the same source.
- Before a worker opens, the core asks whoever listens (`work/route`, with the project, the task and the route the worker would run on, the lead's own when the task names none) and a listener that answers with a sentence refuses it; the task then fails with that sentence. The core holds no table of routes: which model may see which project is a home's policy, kept by whatever plugin holds its rules.
