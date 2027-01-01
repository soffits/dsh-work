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
- There is no lead. Any session whose preset a profile lists in `dispatcherPresets` gets the four dispatch tools and keeps every other tool it has; a task records the session that gave it out, and that session is told when it settles. An earlier design gave each project one lead session with its tools taken away. It added a layer that had to relay everything, and it took from the person the one assistant they can reach anywhere.
- A project is a folder, named by its path in the dispatch call. Its id is the DSH workspace of that folder, made when there is none, so DSH's sidebar groups a project's workers under it.
- What stops an agent's own rules from reaching a worker as requirements is the brief, not a missing tool. The program builds it in a fixed order: the worker's page, the people's messages copied whole with name and time, then the goal and the task, each under a heading that says an agent wrote it. There is no field for rules. The page tells the worker whom it works for, that only the part under "Their words" comes from people, and that a limit or step an agent added can be set aside and is then named in the report (`set_aside`). The dispatching session has a shell and can still leave text in the project's files; the page covers that too, and git shows it.
- People's messages are read from the dispatching session's own log at the moment they are named or listed, so an agent can point at a message but cannot write one. Left out, the source is the newest message a person wrote in that session; an empty list means nobody asked, and the brief says so in the program's words.
- A fix round or a follow-up is a new task that `continues` an earlier one: a fresh worker starts from the earlier branch and gets the earlier report. A finished worker is not sent back in; it would carry the whole first round in its context.
- The program runs the check command itself, in the worker's folder, after the report. A failing check goes back to the same worker once; a second failure fails the task. The bar written in the brief is the whole bar: the worker's page forbids extra gates above it.
- A turn settles an attempt only when it consumed a message the program sent (the brief, a check result, an answer). A turn a person starts by typing into the worker's session settles nothing; their message is recorded as a source of the project and noted on the board.
- Agents talk on the board and nowhere hidden. A post wakes the tasks it names, or the session that gave a worker its task (`parent`), and they answer the same way, so two workers can settle something between them with everyone able to read along. No agent ranks above another: the worker's page and the dispatch tool both say that a disagreement about something that can be undone is settled by a vote on the board, one vote each. An agent's post holds at most 2048 characters (`limits.json`); a person's message from the page is not capped by that. A worker that ends its turn with no report while its last post names someone who can still answer is waiting, not finished: the answer starts its next turn, and when the task it asked settles without answering, the program says so and it goes on.
- A worker asks people only before something that cannot be undone (a deploy, deleted data, a force-push to a shared branch, a message to someone outside). The question goes to the page; no agent can answer it. A question still open when its attempt settles is closed as moot.
- The program does not merge. When a task settles it commits what the worker left uncommitted; for a finished task it removes the working folder and keeps the branch. Where the repository has a remote the worker opens the pull request itself, ready for review, in a fixed form. Where it has none, a person merges the branch from the page (`land`): every repository is checked first (clean, and mergeable by a merge that touches nothing) and all are merged or none.
- A project is a folder, not a repository. When the folder is a repository, a task gets one worktree of it. When it holds repositories, a task gets a folder of its own with a worktree of each repository its scope touches, at the same relative paths; the rest of the project is read from the project folder, which the brief names. When it holds none, the work happens in place. A scope that is partly in repositories and partly not is refused, since half of its changes could not be kept apart. Tasks of one project run side by side up to its width; nothing queues on shared paths, since each worker has its own copy and the pull requests show a collision.
- A worker's permissions are its preset's. The core takes no tool away and guards no command: which tools a light worker has, and which of a home's rules it carries, is the profile's to say.
- Program messages enter a session as user messages whose request id starts with `work:`. A message with an unknown source kind is context only and does not start a model step, so a kind of our own cannot carry a brief.
- A worker without a route runs on the model of the session that dispatched it. Before a worker opens, the core asks whoever listens (`work/route`, with the project, the task, the dispatching session and the route) and a listener that answers with a sentence refuses it; the task then fails with that sentence. Which model may see which project is a home's policy, kept by whatever plugin holds its rules.
- A worker that cannot start (no such route, the session cannot be created, its preset is unusable) fails its task at once, and the dispatching session reads the reason in the answer to its call. A route named on a task is waited for, since bridges register their provider a moment after DSH starts. DSH falls back to a bare session when a preset is unusable, so a worker session that did not get its preset is refused.
- Delivering the brief is itself a recorded step, so a restart sends it again only to an attempt that never got it, and opens the session of an attempt that never had one. A settle notice that was never delivered is delivered then.
- The core is a separate row in this package, so the page works without it and a profile turns it on by itself.
- Projects are a third view, not a new shape for Board and Chats: those read the board command, projects read the core's ledger. The page reads the core only through its service (`summary`, `overview`, `questions`, `roles`) and writes only through `answer`, `say`, `land`, `create`. It keeps no copy: every recorded step arrives as one `core` notice on the page's event stream and the open views read again.
- Open questions sit above everything and across projects, because a worker waits on each of them. A choice answers with one click.
- A board message from the page reaches the tasks it names (`@t3`); any other `@name` is refused with the name, before anything is posted.
- The graph of a project is the flow of its work: each message of a person, the tasks that quote it, their workers, where each stands. Tasks nobody asked for form a group of their own. The mark where a message becomes tasks opens the session the message was written in.
- The graph is laid out by the page itself in fixed columns and row heights, one row per task, and scrolls with the page: no layout library, no pan or zoom. `src/graph.js` decides what is in it (groups, folds, the life of each task, attempt and question, the steps) and is tested; `client.js` only places and draws. The replay is the ledger's event list read again, with people's messages put in by their time; it keeps the newest 500 steps.
- A person's message to a worker is recorded when it arrives in the session's inbox, not when the model reads it: a worker inside a long command reads it minutes later, and the board and the graph must show the words at once.
