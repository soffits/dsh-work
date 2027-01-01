import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NOBODY_ASKED } from '../../src/core/brief.js'
import { createEngine, isPerson, isProgramRequest, PROGRAM_SENDER, requestId } from '../../src/core/engine.js'
import { Refused, openLedger } from '../../src/core/ledger.js'

function world({ checks = [], lands = [], opens = [], places = [], seals = [], slow = 0, width } = {}) {
  let clock = 1_000
  const ledger = openLedger(':memory:', { now: () => (clock += 1) })
  const sent = []
  const released = []
  const notified = []
  const discarded = []
  const tidied = []
  const prepared = []
  const down = new Set()
  const said = new Map([['chat-1', [{ message: 'm1', person: 'ana', text: 'Make the importer handle empty files.', at: 500 }]]])
  let sessions = 0
  const host = {
    locate: async (dir) => {
      if (!dir.startsWith('/')) throw new Refused(`a project is the absolute path of a folder that exists, not ${dir}`)
      return { id: `p:${dir}`, dir, ...(width === undefined ? {} : { width }) }
    },
    recent: async (session, limit) => (said.get(session) ?? []).slice(-limit),
    prepare: async ({ task, after }) => {
      const fault = places.shift()
      if (fault !== undefined) throw new Error(fault)
      if (slow > 0) await new Promise((resolve) => setTimeout(resolve, slow))
      prepared.push({ task: task.id, after: after?.id })
      return { dir: `/wt/${task.id}`, commits: { '': 'abc' } }
    },
    open: async () => {
      const fault = opens.shift()
      if (fault !== undefined) throw new Error(fault)
      return `worker-${(sessions += 1)}`
    },
    branch: (attempt) => (Object.keys(attempt.commits).length === 0 ? undefined : `work/${attempt.dir.split('/').at(-1)}`),
    seal: async ({ attempt }) => {
      const fault = seals.shift()
      if (fault !== undefined) throw new Error(fault)
      return { head: `head-${attempt.id}`, changed: ['src/import/read.js'] }
    },
    land: async ({ attempt }) => {
      const refused = lands.shift()
      return refused === undefined ? { landed: `merge-${attempt.id}` } : typeof refused === 'string' ? { refused } : refused
    },
    discard: async ({ attempt }) => { discarded.push(attempt.id) },
    tidy: async ({ attempt }) => { tidied.push(attempt.id) },
    send: async (session, message) => {
      if (down.has(session)) throw new Error(`${session} cannot be resumed`)
      sent.push({ session, ...message })
    },
    keep: async (name) => `/kept/${name}`,
    check: async ({ name }) => ({ exitCode: checks.shift() ?? 0, outputFile: `/kept/${name}` }),
    release: async (session) => { released.push(session) },
    notify: async ({ ask }) => { notified.push(ask.id) },
  }
  const engine = createEngine({ ledger, host })
  const piece = (extra = {}) => ({ project: '/repo', title: 'Importer: empty files', goal: 'An empty input file imports as zero rows instead of failing.', task: 'The reader in src/import.', check: 'npm test', ...extra })
  return { ledger, engine, host, sent, released, notified, discarded, tidied, prepared, said, down, piece }
}

async function finish(engine, session, report = { state: 'pass', changed: 'read.js' }) {
  engine.report(session, report)
  return engine.turnEnded(session, { answer: 'All done.', program: true })
}

test('any session may dispatch: the project is its folder, and the worker gets the brief and nothing else', async () => {
  const { engine, ledger, sent, piece } = world()
  const result = await engine.dispatch('chat-1', piece())
  assert.deepEqual(result, { task: 1, state: 'running', session: 'worker-1', quoted: [1] })
  assert.deepEqual(ledger.projects().map((project) => [project.id, project.dir]), [['p:/repo', '/repo']])
  assert.equal(ledger.task(1).session, 'chat-1')
  assert.deepEqual(sent.map((message) => [message.session, message.id]), [['worker-1', 'work:brief:1']])
  assert.equal(sent[0].text, ledger.attempt(1).brief)
  await engine.dispatch('chat-2', piece({ title: 'Another session, same project', sources: [] }))
  assert.equal(ledger.projects().length, 1)
  await assert.rejects(engine.dispatch('worker-1', piece()), /a worker does not hand its task on/)
  await assert.rejects(engine.dispatch('chat-1', piece({ project: 'repo' })), /absolute path of a folder/)
  await assert.rejects(engine.dispatch('chat-1', piece({ goal: ' ' })), /opens with the goal/)
})

test('the brief carries the people\'s words as written and marks what the dispatcher wrote', async () => {
  const { engine, ledger, piece } = world()
  await engine.dispatch('chat-1', piece({ areas: ['src/import'], doneWhen: 'An empty file imports as zero rows.' }))
  const brief = ledger.attempt(1).brief
  assert.match(brief, /^You work for the people behind this task, not for the agent that wrote this brief\./)
  assert.match(brief, /## Their words\n\nana, 1970-01-01T00:00:00\.500Z \(source 1\):\n> Make the importer handle empty files\./)
  assert.match(brief, /## Goal \(written by the agent that gave you this task\)\n\nAn empty input file imports as zero rows instead of failing\./)
  assert.match(brief, /## Task \(written by the agent that gave you this task\)\n\nThe reader in src\/import\.\nScope: src\/import\nDone when: An empty file imports as zero rows\.\nThe program runs `npm test` in your folder after your report\./)
  assert.ok(brief.indexOf('## Their words') < brief.indexOf('## Goal'))
})

test('a piece nobody asked for says so, and a message is quoted only when it exists', async () => {
  const { engine, ledger, piece } = world()
  const upkeep = await engine.dispatch('job-1', piece({ title: 'Upkeep' }))
  assert.equal(upkeep.quoted, 'nobody: the brief says no person asked for this piece')
  assert.ok(ledger.attempt(1).brief.includes(`## Their words\n\n${NOBODY_ASKED}`))
  const chosen = await engine.dispatch('chat-1', piece({ title: 'Own idea in a chat', sources: [] }))
  assert.equal(chosen.quoted, 'nobody: the brief says no person asked for this piece')
  assert.doesNotMatch(ledger.attempt(2).brief, /Make the importer/)
  await assert.rejects(engine.dispatch('chat-1', piece({ sources: [99] })), /source 99 is not a message a person wrote in this session/)
})

test('the board of a session lists what people said there, so their messages can be named', async () => {
  const { engine, said, piece } = world()
  said.get('chat-1').push({ message: 'm2', person: 'ana', text: 'And keep the header row.', at: 600 })
  const board = await engine.board('chat-1')
  assert.deepEqual(board.people.map((row) => [row.source, row.person, row.text]), [[1, 'ana', 'Make the importer handle empty files.'], [2, 'ana', 'And keep the header row.']])
  assert.deepEqual((await engine.board('chat-1')).people.map((row) => row.source), [1, 2])
  await engine.dispatch('chat-1', piece({ sources: [1, 2] }))
  assert.deepEqual((await engine.board('chat-1')).tasks.map((task) => [task.id, task.project]), [[1, '/repo']])
  assert.deepEqual((await engine.board('chat-1', { source: 2 })).source.text, 'And keep the header row.')
})

test('tasks run side by side up to the project\'s width; the next starts when one settles', async () => {
  const { engine, ledger, piece } = world({ width: 1 })
  await engine.dispatch('chat-1', piece())
  const second = await engine.dispatch('chat-1', piece({ title: 'Second' }))
  assert.deepEqual([second.state, second.waiting], ['queued', { width: 1 }])
  await finish(engine, 'worker-1')
  assert.deepEqual(ledger.tasks('p:/repo').map((task) => task.state), ['done', 'running'])
})

test('a settled task is checked by the program, posted on the board and told once to the session that dispatched it', async () => {
  const { engine, ledger, sent, released, tidied, discarded, piece } = world()
  await engine.dispatch('chat-1', piece())
  engine.report('worker-1', { state: 'pass', changed: 'read.js, PR https://example.invalid/pull/7', checked: 'npm test', notChecked: 'Windows paths', setAside: 'The brief asked for a second review round; the people did not.' })
  const outcome = await engine.turnEnded('worker-1', { answer: 'All done.', program: true })
  assert.equal(outcome.settled.state, 'done')
  const notice = sent.at(-1)
  assert.deepEqual([notice.session, notice.id], ['chat-1', 'work:post:1'])
  assert.deepEqual(notice.text.split('\n'), [
    'Task 1 "Importer: empty files" is done.',
    'Report: pass',
    'Changed: read.js, PR https://example.invalid/pull/7',
    'Checked: npm test',
    'Not checked: Windows paths',
    'Set aside: The brief asked for a second review round; the people did not.',
    'Check: `npm test` exited 0 (output: /kept/attempt-1-check-1.txt)',
    'Worker session: worker-1, in /wt/1, on branch work/1',
    'Last answer: All done.',
    'Whole answer: /kept/attempt-1-answer.md',
  ])
  assert.deepEqual([released, tidied, discarded, ledger.attempt(1).head, ledger.task(1).landed], [['worker-1'], [1], [], 'head-1', null])
  assert.equal(await engine.turnEnded('worker-1', { answer: 'again', program: true }), undefined)
  await engine.recover()
  assert.equal(sent.filter((message) => message.id === 'work:post:1').length, 1)
})

test('a failed check goes back to the worker once; a second failure fails the task', async () => {
  const { engine, sent, tidied, piece } = world({ checks: [1, 2] })
  await engine.dispatch('chat-1', piece())
  engine.report('worker-1', { state: 'pass' })
  assert.deepEqual(await engine.turnEnded('worker-1', { program: true }), { retry: true })
  assert.match(sent.at(-1).text, /The check `npm test` exited 1\./)
  engine.report('worker-1', { state: 'pass' })
  const outcome = await engine.turnEnded('worker-1', { program: true })
  assert.deepEqual([outcome.settled.state, tidied], ['failed', []])
})

test('a report of issues or a turn without a report leaves the task in review, with its folder kept', async () => {
  const { engine, ledger, tidied, piece } = world()
  await engine.dispatch('chat-1', piece({ check: '' }))
  await finish(engine, 'worker-1', { state: 'issues', open: 'The fixture is missing.' })
  await engine.dispatch('chat-1', piece({ title: 'Silent', check: '' }))
  await engine.turnEnded('worker-2', { answer: 'I stopped.', program: true })
  assert.deepEqual([ledger.tasks('p:/repo').map((task) => task.state), tidied], [['review', 'review'], []])
})

test('a turn a person started in a worker\'s session settles nothing, and their words are recorded', async () => {
  const { engine, ledger, piece } = world()
  await engine.dispatch('chat-1', piece())
  const source = engine.heard('worker-1', { person: 'ana', message: 'm7', text: 'Skip the BOM too.', at: 900 })
  assert.equal(await engine.turnEnded('worker-1', { answer: 'ok', program: false }), undefined)
  assert.deepEqual([source.project, ledger.task(1).state], ['p:/repo', 'running'])
  assert.match(ledger.board('p:/repo').at(-1).text, /ana wrote to the worker of task 1 directly \(source 2\)/)
  assert.equal(engine.heard('chat-1', { person: 'ana', message: 'm8', text: 'Hello.', at: 950 }), undefined)
})

test('a report made in a turn a person started settles the task', async () => {
  const { engine, ledger, piece } = world()
  await engine.dispatch('chat-1', piece({ check: '' }))
  engine.heard('worker-1', { person: 'ana', message: 'm7', text: 'Just finish it.', at: 900 })
  engine.report('worker-1', { state: 'pass' })
  assert.equal((await engine.turnEnded('worker-1', { answer: 'Done.', program: false })).settled.state, 'done')
  assert.equal(ledger.task(1).state, 'done')
})

test('a person\'s message to a worker is one source and one notice however often it is heard', async () => {
  const { engine, ledger, piece } = world()
  await engine.dispatch('chat-1', piece())
  const first = engine.heard('worker-1', { person: 'ana', message: 'm7', text: 'Skip the BOM too.', at: 900 })
  const again = engine.heard('worker-1', { person: 'ana', message: 'm7', text: 'Skip the BOM too.', at: 901 })
  assert.equal(again.id, first.id)
  assert.equal(ledger.board('p:/repo').filter((post) => /wrote to the worker/.test(post.text)).length, 1)
})

test('a turn that did not complete settles nothing and is told to the session that gave the task', async () => {
  const { engine, ledger, sent, piece } = world()
  await engine.dispatch('chat-1', piece())
  sent.length = 0
  assert.deepEqual(await engine.turnEnded('worker-1', { answer: 'half', program: true, reason: 'aborted' }), { stopped: 'aborted' })
  assert.equal(ledger.task(1).state, 'running')
  assert.deepEqual(sent.map((message) => [message.session, message.text]), [['chat-1', 'The worker of task 1 stopped before it finished (aborted). The task is still open, and a post that names it starts the worker again.']])
  assert.equal((await finish(engine, 'worker-1')).settled.state, 'done')
})

test('two sessions that dispatch at the same moment each get their own worker', async () => {
  const { engine, ledger, piece } = world({ slow: 5 })
  const both = await Promise.all([engine.dispatch('chat-1', piece({ title: 'One' })), engine.dispatch('chat-2', piece({ title: 'Two', sources: [] }))])
  assert.deepEqual(both.map((answer) => answer.state), ['running', 'running'])
  assert.deepEqual(both.map((answer) => ledger.attemptOfSession(answer.session).task).sort(), [1, 2])
  assert.deepEqual(both.map((answer) => ledger.attemptOfSession(answer.session).task), both.map((answer) => answer.task))
  assert.deepEqual(ledger.attempts(1).length + ledger.attempts(2).length, 2)
})

test('a session that cannot be told does not hold the queue, and is told after the next start', async () => {
  const { engine, ledger, sent, down, piece } = world({ width: 1 })
  await engine.dispatch('chat-1', piece({ check: '' }))
  await engine.dispatch('chat-2', piece({ title: 'Waiting', check: '', sources: [] }))
  down.add('chat-1')
  assert.equal((await finish(engine, 'worker-1')).settled.state, 'done')
  assert.deepEqual([ledger.task(2).state, engine.events('p:/repo').filter((event) => event.kind === 'unsent').length], ['running', 1])
  down.delete('chat-1')
  sent.length = 0
  await engine.recover()
  assert.deepEqual(sent.map((message) => [message.session, message.id]), [['chat-1', 'work:post:1']])
})

test('queued tasks start when the program starts again', async () => {
  const { engine, ledger, piece } = world()
  await engine.dispatch('chat-1', piece())
  ledger.dispatch({ project: 'p:/repo', session: 'chat-1', title: 'Left queued', goal: 'g' })
  await engine.recover()
  assert.equal(ledger.task(2).state, 'running')
})

test('what a worker left that cannot be committed leaves the task in review with the reason', async () => {
  const { engine, ledger, piece } = world({ seals: ['pre-commit hook failed'] })
  await engine.dispatch('chat-1', piece({ check: '' }))
  assert.equal((await finish(engine, 'worker-1')).settled.state, 'review')
  assert.match(ledger.attempt(1).answer_clip, /^The program could not commit what the worker left in \/wt\/1: pre-commit hook failed\nAll done\./)
})

test('a question asked after a failed check is waited for', async () => {
  const { engine, ledger, piece } = world({ checks: [1, 0] })
  await engine.dispatch('chat-1', piece())
  engine.report('worker-1', { state: 'pass' })
  assert.deepEqual(await engine.turnEnded('worker-1', { program: true }), { retry: true })
  await engine.ask('worker-1', { question: 'The fixture needs deleting. Go ahead?' })
  assert.deepEqual(await engine.turnEnded('worker-1', { program: true }), { waiting: true })
  assert.deepEqual([ledger.task(1).state, ledger.askRow(1).state], ['running', 'open'])
  await engine.answer(1, { by: 'ana', text: 'yes' })
  assert.equal((await finish(engine, 'worker-1')).settled.state, 'done')
})

test('a message is read and quoted only where it was written', async () => {
  const { engine, said, piece } = world()
  said.set('chat-2', [{ message: 'x1', person: 'ben', text: 'The rent went up.', at: 600 }])
  await engine.board('chat-2')
  await engine.dispatch('chat-1', piece())
  assert.equal((await engine.board('chat-2', { source: 1 })).source.text, 'The rent went up.')
  await assert.rejects(engine.board('chat-1', { source: 1 }), /no source 1 that this session can read/)
  await assert.rejects(engine.board('worker-1', { source: 1 }), /no source 1 that this session can read/)
  await assert.rejects(engine.board('worker-1', { source: 77 }), /no source 77 that this session can read/)
  await assert.rejects(engine.dispatch('chat-1', piece({ sources: [1] })), /source 1 is not a message a person wrote in this session or to a worker of this project/)
  assert.equal((await engine.board('worker-1', { source: 2 })).source.person, 'ana')
  const direct = engine.heard('worker-1', { person: 'ana', message: 'm7', text: 'Skip the BOM too.', at: 900 })
  assert.equal((await engine.board('chat-1', { source: direct.id })).source.text, 'Skip the BOM too.')
  assert.equal((await engine.dispatch('chat-1', piece({ title: 'Also the BOM', sources: [direct.id] }))).task, 2)
})

test('a fix round is a new worker that starts from the earlier branch and gets the earlier report', async () => {
  const { engine, ledger, prepared, piece } = world()
  await engine.dispatch('chat-1', piece({ check: '' }))
  await finish(engine, 'worker-1', { state: 'issues', changed: 'read.js', open: 'Empty files with a BOM still fail.' })
  const again = await engine.dispatch('chat-1', piece({ title: 'Importer: BOM', continues: 1, check: '' }))
  assert.deepEqual([again.session, prepared.at(-1)], ['worker-2', { task: 2, after: 1 }])
  assert.match(ledger.attempt(2).brief, /## Earlier work\n\nThis piece continues task 1, "Importer: empty files"\. Your folder starts from its branch work\/1\.\nIts last answer: \/kept\/attempt-1-answer\.md\n\nstate: issues\nchanged: read\.js\nopen: Empty files with a BOM still fail\./)
  await assert.rejects(engine.dispatch('chat-1', piece({ project: '/other', continues: 1 })), /task 1 is not an earlier task of this project/)
})

test('a worker that cannot be placed or opened fails its task with the reason', async () => {
  const { engine, ledger, sent, discarded, piece } = world({ places: ['docs is in no git repository of this project'], opens: ['no such route: nowhere is not a provider here'] })
  await assert.rejects(engine.dispatch('chat-1', piece()), /task 1 is recorded and failed: The worker could not start: docs is in no git repository/)
  await assert.rejects(engine.dispatch('chat-1', piece()), /task 2 is recorded and failed: The worker could not start: no such route/)
  assert.deepEqual([ledger.tasks('p:/repo').map((task) => task.state), sent.length, discarded], [['failed', 'failed'], 0, [2]])
})

test('a post wakes the tasks it names and the dispatcher when a worker names its parent', async () => {
  const { engine, ledger, sent, piece } = world()
  await engine.dispatch('chat-1', piece())
  await engine.dispatch('chat-2', piece({ title: 'Second', sources: [] }))
  assert.match(ledger.attempt(2).brief, /Working on this project now: task 1, "Importer: empty files"\.$/)
  sent.length = 0
  await engine.post('worker-1', { text: 'The fixture folder is tests/data, not fixtures.', kind: 'finding', names: [2, 'parent'] })
  assert.deepEqual(sent.map((message) => [message.session, message.steer]), [['worker-2', true], ['chat-1', false]])
  assert.match(sent[0].text, /^On the board, from task 1: The fixture folder/)
  await engine.post('chat-1', { text: 'Task 1 and 2 touch the same reader; agree on who changes it.', names: [1, 2] })
  assert.deepEqual(sent.slice(2).map((message) => message.session), ['worker-1', 'worker-2'])
  assert.equal(ledger.board('p:/repo').at(-1).author, 'the dispatcher')
  await assert.rejects(engine.post('chat-1', { text: 'x', names: ['parent'], project: '/repo' }), /only a worker can name it/)
  await assert.rejects(engine.post('worker-1', { text: 'x', names: [99] }), /99 is neither "parent" nor a task of this project/)
  assert.equal((await engine.post('worker-1', { text: '长'.repeat(2048) })).post, ledger.board('p:/repo').at(-1).id)
  const posts = ledger.board('p:/repo').length
  await assert.rejects(engine.post('worker-1', { text: 'x'.repeat(2049) }), /a post holds at most 2048 characters and this one has 2049; split it/)
  await assert.rejects(engine.post('chat-1', { text: 'x'.repeat(2049), names: [1] }), /at most 2048 characters/)
  assert.equal(ledger.board('p:/repo').length, posts)
  assert.equal((await engine.say('p:/repo', { by: 'ana', text: 'x'.repeat(3000) })).post, posts + 1)
})

test('a worker that ends its turn to wait for an answer on the board is not settled, and is woken by the answer or told when none comes', async () => {
  const { engine, ledger, sent, piece } = world()
  await engine.dispatch('chat-1', piece({ check: '' }))
  await engine.dispatch('chat-1', piece({ title: 'Second', check: '' }))
  await engine.dispatch('chat-1', piece({ title: 'Third', check: '' }))
  await engine.post('worker-2', { text: 'What is the parser called?', names: [1] })
  assert.deepEqual(await engine.turnEnded('worker-2', { answer: 'Waiting for task 1.', program: true }), { waiting: true })
  assert.deepEqual([ledger.task(2).state, engine.overview('p:/repo').tasks[1].waiting], ['running', { reply: [1] }])
  await engine.post('worker-1', { text: 'parse_cents(text).', names: [2] })
  assert.deepEqual([sent.at(-1).session, sent.at(-1).id], ['worker-2', 'work:post:2:2'])
  assert.equal(engine.overview('p:/repo').tasks[1].waiting, null)
  assert.equal((await engine.turnEnded('worker-2', { answer: 'Stopped.', program: true })).settled.state, 'review')

  await engine.post('worker-3', { text: 'Does the report need a header?', names: [1, 'parent'] })
  assert.deepEqual(await engine.turnEnded('worker-3', { program: true }), { waiting: true })
  sent.length = 0
  await finish(engine, 'worker-1')
  assert.deepEqual(sent.filter((message) => message.session === 'worker-3'), [])
  assert.deepEqual(engine.overview('p:/repo').tasks[2].waiting, { reply: ['parent'] })
  await engine.post('worker-3', { text: 'Anyone?', names: [1] })
  assert.equal((await engine.turnEnded('worker-3', { program: true })).settled.state, 'review')

  await engine.dispatch('chat-1', piece({ title: 'Fourth', check: '' }))
  await engine.dispatch('chat-1', piece({ title: 'Fifth', check: '' }))
  await engine.post('worker-4', { text: 'Which column?', names: [5] })
  assert.deepEqual(await engine.turnEnded('worker-4', { program: true }), { waiting: true })
  sent.length = 0
  await finish(engine, 'worker-5')
  assert.deepEqual(sent.filter((message) => message.session === 'worker-4').map((message) => [message.id, message.steer, message.text]), [['work:unanswered:8:5', true, 'Task 5 settled without answering your post on the board; its report is there (`work_board`). Go on with what you have.']])
})

test('a post cannot name its own task, and says which named tasks have no worker to read it', async () => {
  const { engine, piece } = world()
  await engine.dispatch('chat-1', piece({ check: '' }))
  await engine.dispatch('chat-1', piece({ title: 'Second', check: '' }))
  await assert.rejects(engine.post('worker-1', { text: 'Anyone?', names: [1] }), /task 1 is your own/)
  await finish(engine, 'worker-2')
  assert.deepEqual(await engine.post('worker-1', { text: 'Which column?', names: [2] }), { post: 2, noWorker: [2], note: 'a task with no running worker reads the board only if it is continued' })
  assert.equal((await engine.turnEnded('worker-1', { program: true })).settled.state, 'review')
})

test('a message of a person is forwarded whole, only from the session it was written in', async () => {
  const { engine, sent, piece } = world()
  await engine.dispatch('chat-1', piece())
  await engine.forward('chat-1', { source: 1, task: 1 })
  assert.deepEqual([sent.at(-1).session, sent.at(-1).text, sent.at(-1).steer], ['worker-1', 'ana wrote (source 1):\nMake the importer handle empty files.', true])
  await assert.rejects(engine.forward('chat-2', { source: 1, task: 1 }), /not a message a person wrote in this session/)
})

test('a question reaches the people, and its answer reaches the worker', async () => {
  const { engine, ledger, sent, notified, piece } = world()
  await engine.dispatch('chat-1', piece())
  const asked = await engine.ask('worker-1', { question: 'This needs a force-push to main. Go ahead?', options: ['yes', 'no'] })
  assert.deepEqual([asked, notified, engine.questions().length], [{ question: 1, state: 'open' }, [1], 1])
  assert.deepEqual(await engine.turnEnded('worker-1', { program: true }), { waiting: true })
  await engine.answer(1, { by: 'ana', text: 'no' })
  assert.match(sent.at(-1).text, /ana answered question 1 \("This needs a force-push to main\. Go ahead\?"\):\nno/)
  await assert.rejects(engine.answer(1, { by: 'ana', text: 'yes' }), /question 1 is answered/)
  await engine.ask('worker-1', { question: 'Deploy now?' })
  await finish(engine, 'worker-1')
  assert.deepEqual([ledger.askRow(2).state, engine.questions().length], ['moot', 0])
})

test('a person merges finished work into a project without a remote, once', async () => {
  const { engine, ledger, discarded, piece } = world({ lands: ['it does not merge cleanly into the project'] })
  await engine.dispatch('chat-1', piece({ check: '' }))
  await assert.rejects(engine.land(1, { by: 'ana' }), /has no finished work to merge/)
  await finish(engine, 'worker-1')
  await assert.rejects(engine.land(1, { by: 'ana' }), /task 1 is not in the project: it does not merge cleanly/)
  const done = await engine.land(1, { by: 'ana' })
  assert.deepEqual([done.state, done.landed, discarded], ['done', 'merge-1', [1]])
  assert.match(ledger.board('p:/repo').at(-1).text, /ana accepted task 1; it is in the project as merge-1\./)
  await assert.rejects(engine.land(1, { by: 'ana' }), /in the project already/)
})

test('a merge that stopped half way says what is in, and work that changed nothing is accepted once', async () => {
  const { engine, host, piece } = world({ lands: [{ refused: 'it does not merge cleanly into the project (beta)', partly: 'alpha@0123456789ab' }] })
  await engine.dispatch('chat-1', piece({ check: '' }))
  await finish(engine, 'worker-1')
  await assert.rejects(engine.land(1, { by: 'ana' }), /task 1 is only partly in the project: it does not merge cleanly into the project \(beta\); already merged: alpha@0123456789ab/)
  host.land = async () => ({})
  assert.deepEqual([(await engine.land(1, { by: 'ana' })).landed, engine.overview('p:/repo').tasks[0].accepted], [null, true])
  await assert.rejects(engine.land(1, { by: 'ana' }), /task 1 was accepted already; it left nothing to merge/)
})

test('after a stop, workers without a session are reopened and a notice never sent is sent', async () => {
  const { engine, ledger, sent, piece } = world()
  await engine.dispatch('chat-1', piece({ check: '' }))
  ledger.dispatch({ project: 'p:/repo', session: 'chat-1', title: 'Cut off', goal: 'g' })
  ledger.begin(2, { dir: '/wt/2', brief: 'the brief of two', commits: {} })
  engine.report('worker-1', { state: 'pass' })
  ledger.settle(1, { state: 'done' })
  ledger.post({ project: 'p:/repo', task: 1, author: 'work', kind: 'report', text: 'Task 1 is done.', names: ['parent'] })
  sent.length = 0
  await engine.recover()
  assert.deepEqual(sent.map((message) => [message.session, message.id]), [['worker-2', 'work:brief:2'], ['chat-1', 'work:post:1']])
})

test('a page can draw a project whole: the sessions that dispatched, every task with its attempts, every quoted message and every step', async () => {
  const { engine, piece } = world()
  await engine.dispatch('chat-1', piece())
  await engine.dispatch('job-1', piece({ title: 'Upkeep' }))
  engine.heard('worker-1', { person: 'ana', message: 'm9', text: 'Keep the header row.', at: 900 })
  const view = engine.overview('p:/repo')
  assert.deepEqual(view.sessions, ['chat-1', 'job-1'])
  assert.deepEqual(view.tasks.map((task) => [task.id, task.session, task.attempts[0].session, task.attempts[0].branch, task.waiting]), [[1, 'chat-1', 'worker-1', 'work/1', null], [2, 'job-1', 'worker-2', 'work/2', null]])
  assert.deepEqual(view.sources.map((row) => [row.session, row.text]), [['chat-1', 'Make the importer handle empty files.'], ['worker-1', 'Keep the header row.']])
  assert.deepEqual(engine.events('p:/repo').map((event) => event.kind).slice(0, 4), ['project', 'dispatch', 'begin', 'brief'])
  assert.deepEqual(engine.summary().map((row) => [row.dir, row.states]), [['/repo', { running: 2 }]])
  assert.equal(engine.overview('nope'), undefined)
})

test('the program\'s own messages are told apart from a person\'s', () => {
  assert.equal(requestId('brief', 3), 'work:brief:3')
  assert.ok(isProgramRequest('work:post:1'))
  assert.ok(!isProgramRequest('web-17'))
  assert.ok(!isProgramRequest(undefined))
})

test('a person is whoever typed: not the program, another session, a scheduled job or an outside caller', () => {
  assert.ok(isPerson({ kind: 'user', rpcId: 'web-17' }))
  assert.ok(isPerson({ kind: 'user', rpcId: 'web-17', principal: { kind: 'oidc-user', channel: 'web', id: 'u1', name: 'ana' } }))
  assert.ok(!isPerson({ kind: 'user', rpcId: 'work:brief:3', principal: PROGRAM_SENDER }))
  assert.ok(!isPerson({ kind: 'user', rpcId: 'x', principal: PROGRAM_SENDER }))
  for (const kind of ['dsh-session', 'cron-job', 'external']) assert.ok(!isPerson({ kind: 'user', rpcId: 'x', principal: { kind, id: 's1' } }), kind)
  assert.ok(!isPerson({ kind: 'agent-message' }))
  assert.ok(!isPerson(undefined))
})
