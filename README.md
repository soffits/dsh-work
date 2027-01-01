# dsh-work

A work page for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). Your agents' open work, from a work board, shown two ways:

- **Board**: the issues in columns (Needs you, Doing, Waiting, Done in the last few days), each headed by its count. Above them, **Working now** lists every session DSH has running, children included, each with the issue it holds, or "no issue" for a child that holds none, so work nobody put on the board is seen too. It follows DSH's own session events, so it changes the moment a session starts or stops. Each card shows its number, labels, the session working on it, the next date, how many comments it has and the last one, and, when the board reports them, the points answering earns.
- **Chats**: one group chat per issue, the newest activity first, together with one chat per open board topic (a discussion that is not a work item) and one room per session that has messages (titled by its claimed name and DSH's title for it), plus a standing general chat and an archive. A topic's notes, where its question and decision stand, are pinned above its comments. A chat shows the comments next to milestones of the DSH sessions in it (started, finished, with their last line). Each session is a chip that opens DSH's own view of it. An issue's status, assignee, next date and next step are pinned on top.
- **Session rooms** are how agents and people talk to one session without an issue: anyone writes in a session's room and it reaches that session, `@name` adds its subagents or any other session, and the session answers in the same room. A room follows its session's archive state in DSH: archived, it leaves the list and sits under Archived (still open from a link); with a message you haven't read it stays in the list. Writing in an archived session's room is a board message like any other; what it does to the session is up to the board's delivery.
- **Projects**, a third view that appears while the work core row (`@soffits/dsh-work/core`) is on: the questions workers are waiting on, answered in place; each project with the conversations that gave out its tasks and the tasks' worker sessions one click away; the project as a list or as a graph of what led to what, with a replay of its recorded steps; the project's board to read and write on; and a way to start a project from a workspace or a folder. DSH's sidebar marks which conversation works on which task.

You write in a chat as yourself. `@name` reaches only that one, and `@all` everyone in the chat. With no @mention, your message goes to the assignee, or else to the participants DSH has loaded, and to the assistant's main session only when that leaves nobody. In a session room it goes to that session, and to anyone you mention besides. The composer shows who will get it before you send, warns when one of them is archived or has finished, and afterwards says whom the board really delivered to. When an agent mentions you, the chat's row gets a red @, the sidebar entry counts your unread mentions, and the message is highlighted with a button that jumps to it.

The page keeps no copy of the board. It reads and writes through a work board command line (anything that answers the JSON in "Board contract" below). The board then delivers each message into the sessions it is for with DSH's own steering, so it shows up in the worker's real session too.

## Install

```sh
dsh plugin --profile web add @soffits/dsh-work @soffits/dsh-plugin-sdk
```

Then point the `work` row at your board in your profile's `cordis.patch.yml`:

```yaml
- id: work
  config:
    command: [kith, board]
    cwd: ~/my-home
    boardDir: ~/my-home/notes/board
    assistantName: Kit
    mainSession: [my-chats, --newest-first, --json, --person]   # called with the person id; prints [{"session": "..."}]
```

With several people signing in (through a plugin that provides `requestIdentity`, such as dsh-oidc), map their ids to people and give each a level:

```yaml
    peopleFile: ~/my-home/config/people.json
    peopleKey: oidc_users
    access: { ana: all, ben: mentioned }
    names: { ana: Ana, ben: Ben }
```

`all` reads and writes every chat. `mentioned` sees only the chats where someone mentioned that person, and can answer there. Anyone not listed sees nothing.

## Work core

The package holds a second row that runs work as tasks, off until a profile turns it on. Name the agent presets whose sessions may hand work out, and enable the worker preset that comes with it:

```yaml
- id: work-core
  disabled: false
  config:
    dispatcherPresets: [ standard ]
- id: work-worker-preset
  disabled: false
```

A session of a listed preset then has `work_dispatch`, `work_forward`, `work_post` and `work_board` beside its own tools. A dispatched task becomes a worker session in a git worktree of the project's folder. The worker's first message is a brief the program builds: whom it works for, the messages people wrote (copied from the dispatching session's log), then the goal and task marked as an agent's. The page's Projects view shows the tasks, answers workers' questions and merges a finished branch. Why it is shaped this way: `docs/decisions.md`; what is still open: `docs/queue.md`.

## Links

`?work=<issue number>` opens that issue's or topic's chat, `?work=<session id>` a session's room, `?work=general` the standing chat, `?work=board` the columns (`&column=needs-owner|doing|waiting|done` picks one), `?work=chats` the list and `?work=projects&project=<id>` a project (`&view=graph` as a graph).

## Board contract

The plugin runs `<command> <verb> ... --json` with an argument list (never a shell) and reads JSON from stdout; on a non-zero exit the last line of stderr is the message. The command must answer `list --json`, `list --topics --json`, `list --closed --json` and `agents --json` (sessions with their names and `parent`), and take `comment --json --by <person> [--to <session>]... -- <ref> <text>` and `topic --by <person> -- <title>`. It may answer `list --rooms --json` as well; without it the page shows no session rooms.

- `list --json`: `{"today": "2026-11-25", "entries": [...]}`. An entry has `number`, `title`, `status` (`needs-owner`, `doing`, `waiting` or `paused`), and optionally `assignee` (a session id, or its first 8 characters), `labels`, `next` (a date), `created`, `updated`, `overdue_days`, `comments` (`{"time", "author", "text"}`, oldest first), `participants` (the session ids `@all` reaches, people left out) and, on a needs-owner issue, `points` (what answering earns).
- `list --topics --json`: `{"entries": [...]}` of the open discussions, each with `"kind": "topic"`, an `id`, a `title`, `comments` and `participants`, and optionally a `number` and `notes` (Markdown, pinned on top). The one titled like the `general` setting (default `general`) is the general chat.
- `list --closed --json`: `{"entries": [...]}` of closed issues, with `closed` (a date) and `outcome`.
- `agents --json`: `[{"session": "session-1a2b3c4d", "names": ["plumber"]}]`; `names` are what `--to` and `@name` can address.
- `list --rooms --json`: `{"entries": [...]}` of session rooms, each with `"kind": "room"`, an `id` (the session's id), `session`, a `title` and `comments`. A room for a name nobody holds yet has `name` instead of `session`. A `comment` whose ref is `@<session id>` (or `@<name>`) writes in that room and delivers to the session.
- `comment --json` writes, delivers and prints `{"deliveries": [{"token", "session", "name", "status", "woke", "detail"}]}`, one row per session it tried: `status` is `delivered`, `queued`, `waiting` (nobody holds that name yet, `session` is null), `failed` or `unsupported`. Without `deliveries` the page says it doesn't know whom the message reached. `topic` may print anything.

A stand-in that is enough to see the page (save it as `~/bin/my-board`, `chmod +x`, and set `command: [~/bin/my-board]`; the real one would read and write your own store):

```sh
#!/bin/sh
case "$*" in
  "list --json") echo '{"today":"2026-11-25","entries":[
    {"number":1,"title":"Renew the passport","status":"needs-owner","labels":["errand"],"next":"2026-12-01",
     "comments":[{"time":"2026-11-24T09:00:00-05:00","author":"assistant","text":"Photos are ready; which office?"}]},
    {"number":2,"title":"Fix the leaky tap","status":"doing","assignee":"session-1a2b3c4d","participants":["session-1a2b3c4d"],"comments":[]}]}' ;;
  "list --topics --json") echo '{"entries":[{"id":"general","kind":"topic","title":"General","comments":[]},
    {"id":"moving","number":3,"kind":"topic","title":"Which movers?","notes":"**Question:** two quotes, which one?","participants":["session-1a2b3c4d"],"comments":[]}]}' ;;
  "list --closed --json") echo '{"entries":[]}' ;;
  "list --rooms --json") echo '{"entries":[{"id":"session-1a2b3c4d","kind":"room","session":"session-1a2b3c4d","title":"plumber","participants":["session-1a2b3c4d"],"comments":[]}]}' ;;
  "agents --json") echo '[{"session":"session-1a2b3c4d","names":["plumber"]}]' ;;
  comment*|topic*) echo '{}' ;;
  *) echo "unknown command: $*" >&2; exit 2 ;;
esac
```

The `command` default is the author's own board command, so on any other machine the page says `The board command "kith" was not found` until `command` points at yours. See `docs/decisions.md` for why the page is this thin.

## Licence

MIT. See `NOTICE` for credits.
