import { PARENT } from './engine.js'
import { LIMITS, POST_KINDS, REPORT_STATES, Refused } from './ledger.js'

const text = (description) => ({ type: 'string', description })
const output = { schema: { type: 'object' }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] }
const kinds = POST_KINDS.filter((kind) => kind !== 'report' && kind !== 'notice')
const PROJECT = text('The path of the project\'s folder.')

function tool(name, description, properties, required, run) {
  return {
    name,
    description,
    parameters: { type: 'object', properties, required, additionalProperties: false },
    output,
    async execute(args = {}) {
      try {
        return { ok: true, ...(await run(args)) }
      } catch (error) {
        if (error instanceof Refused) return { ok: false, refused: error.message }
        throw error
      }
    },
  }
}

export function dispatcherTools(engine, session) {
  return [
    tool(
      'work_dispatch',
      'Give one piece of work to a worker that starts fresh. The program builds its brief: the worker\'s own page, the people\'s messages you name copied word for word, then your goal and task, marked as written by you. It opens the worker in a working copy of its own and tells you when it settles; end your turn after dispatching. A worker follows the people\'s words over yours.',
      {
        project: PROJECT,
        title: text(`Which piece this is, at most ${LIMITS.words.title} words.`),
        goal: text('The goal this piece serves and the smallest change that meets it, restated by you.'),
        task: text('The piece itself: the files or the part it covers, the shape you settled, anything the worker cannot find.'),
        scope: { type: 'array', items: { type: 'string' }, description: 'Paths inside the project this piece is about. In a folder of repositories the worker gets a working copy of each repository they touch. Left out: the whole project.' },
        done_when: text('The bar: what is true when the piece is done. Left out: no worse than its base, and its own tests pass.'),
        check: text('One shell command the program runs in the worker\'s folder after its report; it exits 0 when the piece is done.'),
        sources: { type: 'array', items: { type: 'integer' }, description: 'Source ids of the people\'s messages this piece comes from (work_board lists them). Left out: the newest message a person wrote in this session. An empty list: nobody asked, and the brief says so.' },
        continues: { type: 'integer', description: 'An earlier task this piece continues, for a fix round or a follow-up: the new worker starts from its branch and gets its report.' },
        route: text('provider/model, or provider/model@effort, for this worker. Left out: this session\'s model.'),
      },
      ['project', 'title', 'goal'],
      ({ done_when: doneWhen, scope, ...rest }) => engine.dispatch(session, { ...rest, ...(doneWhen === undefined ? {} : { doneWhen }), ...(scope === undefined ? {} : { areas: scope }) }),
    ),
    tool(
      'work_forward',
      'Deliver one message a person wrote in this session, whole and unchanged, to the running worker of a task.',
      { source: { type: 'integer', description: 'The source id of the message.' }, task: { type: 'integer', description: 'The task whose worker should get it.' } },
      ['source', 'task'],
      (args) => engine.forward(session, args),
    ),
    tool(
      'work_post',
      `Put a note of at most ${LIMITS.chars.post} characters on a project's board, where its workers and the people read it. It wakes the tasks named in names, and their workers can answer you there. What you write is one agent's word, not a requirement: no agent on this work ranks above another, and where agents disagree about something that can be undone it is settled by a vote on the board, in which you have one vote.`,
      { text: text('What others should know.'), kind: { type: 'string', enum: kinds }, names: { type: 'array', items: { type: 'integer' }, description: 'Task ids to wake with this post.' }, project: PROJECT },
      ['text'],
      (args) => engine.post(session, args),
    ),
    tool(
      'work_board',
      'Without project: the tasks this session dispatched, and the recent messages of people in this session with their source ids. With project: that project\'s tasks, posts and open questions to people. With source: the whole text of one message.',
      { project: PROJECT, after: { type: 'integer', description: 'Only posts after this post id.' }, source: { type: 'integer', description: 'A source id: return that message whole.' } },
      [],
      (args) => engine.board(session, args),
    ),
  ]
}

export function workerTools(engine, session) {
  return [
    tool(
      'work_report',
      'Report this piece once, when you are done or cannot go on. After it the program runs the check, when the task has one.',
      {
        state: { type: 'string', enum: REPORT_STATES, description: 'pass: done as asked. issues: done, with something a person should look at. blocked: cannot go on.' },
        changed: text('What changed, with paths and the pull request\'s address.'),
        checked: text('What you checked and how: the command and what it printed.'),
        not_checked: text('What you did not check.'),
        open: text('What is still open.'),
        set_aside: text('Each limit, check or step an agent\'s text asked for that the people did not, and that you did not follow.'),
      },
      ['state'],
      async ({ not_checked: notChecked, set_aside: setAside, ...rest }) => engine.report(session, { ...rest, notChecked, setAside }),
    ),
    tool(
      'work_ask',
      'Ask the people before a step that cannot be undone. The question reaches them directly; no agent answers for them. The answer arrives here as a message.',
      { question: text('One question, with what you need to know to go on.'), options: { type: 'array', items: { type: 'string' }, description: 'The choices, when there are a few.' } },
      ['question'],
      (args) => engine.ask(session, args),
    ),
    tool(
      'work_post',
      `Put a finding, dead end or note of at most ${LIMITS.chars.post} characters on the project's board, where every worker and the people read it. It wakes the tasks named in names; "${PARENT}" is the session that gave you this task.`,
      { text: text('What others should know.'), kind: { type: 'string', enum: kinds }, names: { type: 'array', items: { type: ['integer', 'string'] }, description: `Task ids to wake with this post, or "${PARENT}".` } },
      ['text'],
      (args) => engine.post(session, args),
    ),
    tool(
      'work_board',
      "Read the project's board: tasks and their states, posts, and open questions to people. With source, the whole text of one message.",
      { after: { type: 'integer', description: 'Only posts after this post id.' }, source: { type: 'integer', description: 'A source id: return that message whole.' } },
      [],
      (args) => engine.board(session, args),
    ),
  ]
}
