import { LIMITS, POST_KINDS, REPORT_STATES, Refused } from './ledger.js'

const words = LIMITS.words
const text = (description) => ({ type: 'string', description })
const output = { schema: { type: 'object' }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] }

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

const postTool = (engine, session) => tool(
  'work_post',
  `Put one finding, dead end or note on the project's board, where every worker and the people read it. At most ${words.post} words. It wakes only the tasks named in names.`,
  { text: text('What others should know, in a sentence or two.'), kind: { type: 'string', enum: POST_KINDS.filter((kind) => kind !== 'report' && kind !== 'notice') }, names: { type: 'array', items: { type: ['integer', 'string'] }, description: 'Task ids to wake with this post, or "lead". Leave out to wake nobody.' } },
  ['text'],
  (args) => engine.post(session, args),
)

const boardTool = (engine, session) => tool(
  'work_board',
  "Read the project's board: tasks and their states, posts, open questions to people, and the recent messages of people with their source ids. With source, the whole text of one message.",
  { after: { type: 'integer', description: 'Only posts after this post id.' }, source: { type: 'integer', description: 'A source id: return that message whole.' } },
  [],
  async (args) => engine.board(session, args),
)

export function leadTools(engine, session) {
  return [
    tool(
      'work_dispatch',
      'Give one piece of the work to a worker. The program builds the brief from the people\'s own messages (sources) and these fields, starts the worker, checks the result and tells you when it settles; end your turn after dispatching. A task whose write area overlaps a running one waits for it.',
      {
        title: text(`Which piece this is, at most ${words.title} words. It adds no requirement.`),
        task: text(`Which part of the request this piece is, at most ${words.task} words. Leave it out when the piece is the whole request. It adds no requirement and no instruction: what the people asked is in their own words, and a fact you found that the worker should know goes on the board with work_post before you dispatch.`),
        areas: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'Paths inside the project this worker may write. "." is the whole project.' },
        done_when: text(`What is true when the piece is done, at most ${words.doneWhen} words.`),
        check: text('One shell command, run by the program in the worker\'s folder after its report, that exits 0 when the piece is done. Empty when no command can tell.'),
        report: text(`What the worker should report back, at most ${words.report} words.`),
        sources: { type: 'array', items: { type: 'integer' }, description: 'Source ids of the people\'s messages this piece comes from (work_board lists them). Left out: the newest message a person wrote to you.' },
        route: text('provider/model, or provider/model@effort, for this worker. Left out: the project\'s default.'),
      },
      ['title', 'areas', 'done_when', 'report'],
      ({ done_when: doneWhen, ...rest }) => engine.dispatch(session, { ...rest, doneWhen }),
    ),
    tool(
      'work_forward',
      'Deliver one message of a person, whole and unchanged, to the running worker of a task.',
      { source: { type: 'integer', description: 'The source id of the message.' }, task: { type: 'integer', description: 'The task whose worker should get it.' } },
      ['source', 'task'],
      (args) => engine.forward(session, args),
    ),
    postTool(engine, session),
    boardTool(engine, session),
  ]
}

export function workerTools(engine, session) {
  return [
    tool(
      'work_report',
      'Report this piece once, when you are done or cannot go on. After it the program runs the check itself.',
      {
        state: { type: 'string', enum: REPORT_STATES, description: 'pass: done as asked. issues: done, with something a person should look at. blocked: cannot go on.' },
        changed: text('What changed, with paths.'),
        checked: text('What you checked and how: the command and what it printed.'),
        not_checked: text('What you did not check.'),
        open: text('What is still open.'),
      },
      ['state'],
      async ({ not_checked: notChecked, ...rest }) => engine.report(session, { ...rest, notChecked }),
    ),
    tool(
      'work_ask',
      'Ask the people one concrete question. It reaches them directly; nobody else answers for them. Go on with what does not depend on the answer, which arrives here as a message.',
      { question: text('One question, with what you need to know to go on.'), options: { type: 'array', items: { type: 'string' }, description: 'The choices, when there are a few.' } },
      ['question'],
      (args) => engine.ask(session, args),
    ),
    postTool(engine, session),
    boardTool(engine, session),
  ]
}
