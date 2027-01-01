# Changelog

## 0.5.1

- Only what a person typed is a person's message. A prompt another session sent with a session tool, a scheduled job's prompt and an outside caller's message carry a sender DSH records (`dsh-session`, `cron-job`, `external`) and are no longer quoted under "Their words" or recorded as a person writing to a worker. The program's own messages (briefs, check results, answers, notices) now carry a sender too, so plugins that act on a person's message leave them alone and nothing mirrors them as the owner's typing.

## 0.5.0

- A work core as a second row, `@soffits/dsh-work/core`, off by default. A session whose preset is listed in `dispatcherPresets` gets four tools (`work_dispatch`, `work_forward`, `work_post`, `work_board`) and keeps every tool it has; there is no lead session and no tool is taken away. A dispatched task becomes a worker session in its own git worktree. Its first message is a brief the program builds: a page that says whom the worker works for, the people's own messages copied from the dispatching session's log (a message over 6000 characters is cut there, with the way to read the rest), then the goal and the task marked as written by an agent. A piece nobody asked for says so. The program records every step in a ledger, runs the task's check command itself when the worker's turn ends, sends a failed check back once, and tells the dispatching session when the task settles. A fix round is a new worker that starts from the earlier branch with the earlier report. Workers decide what can be undone and ask people, through `work_ask`, only before what cannot; no agent can answer for them. Agents talk on the project's board, by name, in posts of at most 2048 characters. A project is a folder: one repository, a folder of repositories (each task gets a worktree of every repository its scope touches), or neither, in which case workers write in the folder itself. A finished task stays on its branch; the worker opens the pull request where there is a remote, and a person can merge the branch from the page. A `work-worker` preset comes with it, off until a profile enables it.
- A Projects view on the page, beside Board and Chats, while the work core runs. On top, every open question of every project, answered in place with one of its choices or in your own words. Under it the projects, each with the conversations that gave out its tasks one click away, and the open project: its tasks with their state, goal, scope, worker sessions (one click each, with the route a task named for them), check result, what a queued task waits for and the branch a finished task is on, with a button to merge it; and the project's board with what people said, where you can write and name `@t3` to tell that worker now. "New project" starts one from a workspace that has none or from a folder path. `?work=projects&project=<id>` opens one.
- A project can be shown as a graph instead of a list (a switch beside the project's name; a third tab on a phone; `&view=graph` in a link). Each message of a person fans out into the tasks that quote it; each task leads to its worker sessions, and the last column says where it stands: done on its branch, in the project with its commit, waiting for your answer, check failed. An older message with two or more tasks, all done, folds into one row. The mark beside a message opens the conversation it was written in, and every worker opens its own; a task or a message opens under the graph as the list shows it. A strip under the graph holds every recorded step: drag it or press play to see the project as it stood at that step.
- In DSH's own sidebar, a worker's row carries its task number, and the hover card says which task and how it stands. The Work badge counts open questions with mentions.

## 0.4.0

- Every open board topic is a chat now, not only the one called `general`. Topics sit in the chat list with a "Discussions" filter, and a topic's notes (its question, state or decision) are pinned above the comments and can be folded. `?work=<topic number>` opens one.
- Who a message goes to is plain and visible. `@name` reaches only that name. Without a mention it goes to the assignee, else to the participants DSH has loaded, and only when that leaves nobody to the main session. The assistant is no longer added to every message.
- The composer warns before you send when a target is archived or has finished its work, when an archived assignee is passed over, and when nobody would get the message. After sending, it says whom the board really delivered to, and what failed or waits.
- **Changed settings:** `assistant` is gone. `mainSession`, a command that prints the sessions a person wrote in, newest first, finds the main session each time, so it can't point at an old one. `assistantName` stays.
- **Changed board contract:** entries carry `participants`, and `comment --json` prints `deliveries`. The page no longer works out members itself. See "Board contract" in the README.

## 0.3.7

- The page opens quickly again: 0.3.6 read the whole log of every last-message author on each refresh. A stored session's log is now read once and again only when it changes.

## 0.3.6

- The "last message" line on cards and in the chat list names its author the same way as the rest of the page, instead of showing a short session id for a session that has claimed no board name.

## 0.3.5

- Subagents show a name again instead of a short session id. Since DSH 0.3 a subagent's brief no longer counts as a person's message, so DSH writes no title for it; the page now reads the description the subagent was started with, and a title a person gave it still wins. Where a session has claimed no board name, its agent name (or else its title) is shown on cards, in chats and in "Working now".
- "Working now" names the parent session in the tooltip, and on the chip itself when two running sessions have the same title.

## 0.3.4

- Runs on DSH 0.4 as well: `engines.dsh` now ends below 0.5.0 (it ended below 0.4.0, which made DSH 0.4 refuse the plugin). Checked on 0.4.0-rc.1. Needs @soffits/dsh-plugin-sdk 0.7.0, the first that runs on DSH 0.4.
- On a narrow phone the marker of the column switcher sits on the chosen column again. The four labels did not fit, which pushed them away from it; the switcher scrolls sideways now.

## 0.3.3

- Runs on DSH 0.3 as well: `engines.dsh` is now `>=0.2.2-rc.1 <0.4.0-0` (it was `<0.3.0-0`, which made DSH 0.3 refuse the plugin). Checked on DSH 0.3.0-rc.1; nothing else changed, and 0.2.2 keeps working.

## 0.3.2

- Chats: issue chats and session rooms are one list, newest message first, instead of the session rooms sitting under every issue chat. The two kinds keep their own icons and titles, the "In progress" and "Sessions" headings are gone, and Archived works as before. `/overview` returns the list as `chats` and no longer returns `sessionRooms`.
- An issue with no comments of its own now takes the time zone of the board's newest comment, so its unzoned stamp no longer reads as "just now" and floats to the top.

## 0.3.1

- The list showed "just now" for every issue and ordered it wrongly when the server's time zone differed from the board's: a board stamp has no zone, and is now read in the zone of the entry's own comments.
- In a session room, the line above the message box names the room's own session as well as the sessions you mention; it only named the mentioned ones.

## 0.3.0

- Session rooms: every session that has messages gets a room next to the issue chats, titled by its claimed name and DSH's title for it. You write in it as in an issue chat; the message goes to that session (woken if idle), `@name` adds its subagents or another session, `@all` everyone in the room. The room follows its session's archive state in DSH: archived rooms leave the list and sit under Archived, and come back on unarchive or while they hold something unread. The board command now needs `list --rooms --json` for this (without it no rooms show); a board comment on `@<session id>` is how a message is written in one.
- Open pages update when a session is archived or unarchived.

## 0.2.6

- Depends on `@soffits/dsh-plugin-sdk` `^0.2.0` (it was `^0.1.0`, which a profile with the current SDK 0.2.0 could not share, so npm kept a second copy of 0.1.0 beside it). 0.2.0 only added an option to `buildClient`; nothing here changes.
- A missing or failing board command is named on the page (`command not found`, not JSON, or the command's own error) instead of a bare "Something went wrong".

## 0.2.5

- Shared parts now come from `@soffits/dsh-plugin-sdk`, which replaced `@soffits/dsh-host-kit`, `@soffits/dsh-ui-kit` and `@soffits/dsh-ui-actions`; the page loads after it. Install `@soffits/dsh-plugin-sdk` in the profile alongside this plugin.

## 0.2.4

- An open work page's event stream now ends when the plugin is unloaded or updated, so the page reconnects to the new version; before, it stayed open and silent.
- The person mapping, the words and the event stream come from the shared `@soffits/dsh-host-kit` instead of copies kept here. A broken language file is now skipped with a warning instead of failing the words for every language.

## 0.2.3

Open event streams stop hearing notices when the plugin is unloaded or reloaded; before, they kept listening to the old copy.

## 0.2.2

The page's words are read on each request and not kept by the browser, so an update that adds words shows them at once instead of raw keys like `live.title` until a restart.

## 0.2.1

On a phone the Working now strip wraps its chips instead of stacking one per line, so many running sessions no longer push the columns off the screen.

## 0.2.0

The Board view starts with **Working now**: every session DSH has running, children included, with the issue it holds or "no issue" for a child that holds none. It follows DSH's session events, so it changes as soon as a session starts or stops, without polling. Only people who read every chat see it. Column counts stand out: Needs you turns amber when something waits.

A needs-owner issue shows the points answering it earns, when the board reports them (`points` in `list --json`), to people who read every chat.

## 0.1.8

Title, start time and last answer of a session now come from one DSH observation of it. The title read before listed every stored session for each worker, which was most of the time a chat took to open.

## 0.1.7

A chat whose sessions already finished opens fast: the last answer is read from DSH's own observation of the session instead of a full copy and replay of its log.

## 0.1.6

The message box shows focus with its own border only, without a second ring inside it.

## 0.1.5

The assistant is counted once among a message's recipients when its main session is also the one working on the issue.

## 0.1.4

On a phone the chat list keeps to the screen width (long titles end in an ellipsis), and a chat says it is loading while DSH reads its sessions.

## 0.1.3

Session titles and last answers are read from DSH each time instead of kept for a while, so a chat never shows an old one.

## 0.1.2

A closed issue says how it ended once, under the chat in up to three lines, instead of also filling the pinned facts on a phone; "nobody yet" shows only when no session is working on it.

## 0.1.1

The bundle layer is valid YAML again, so the work row loads; a test parses it.

## 0.1.0

First release. The Work page shows the board in columns, and each issue as a chat of its comments with DSH session milestones and chips that open the session. Messages are written as the signed-in person and delivered by rule: workers and the assistant by default, `@name`, `@all`. It has mention badges, a Mentions filter, jump to mention and jump to latest, per-person access, live updates over SSE, and words in en, fr and zh.
