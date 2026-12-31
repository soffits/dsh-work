import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createEngine, isProgramRequest, requestId } from '../../src/core/engine.js'
import { openLedger } from '../../src/core/ledger.js'

function world({ checks = [], changed = ['src/import/read.js'], lands = [], opens = [], places = [], marked = [] } = {}) {
  let clock = 1_000
  const ledger = openLedger(':memory:', { now: () => (clock += 1) })
  const sent = []
  const released = []
  const notified = []
  const discarded = []
  const landed = []
  let sessions = 0
  const host = {
    prepare: async ({ task }) => {
      const fault = places.shift()
      if (fault !== undefined) throw new Error(fault)
      return { dir: `/wt/${task.id}`, commits: { '': 'abc' } }
    },
    open: async () => {
      const fault = opens.shift()
      if (fault !== undefined) throw new Error(fault)
      return `worker-${(sessions += 1)}`
    },
    seal: async ({ attempt }) => ({ head: `head-${attempt.id}`, changed }),
    land: async ({ attempt }) => {
      const held = lands.shift()
      if (held !== undefined) return { held: { code: 'conflict', paths: [], text: held } }
      landed.push(attempt.head)
      return { landed: `merge-${attempt.id}` }
    },
    discard: async ({ attempt }) => { discarded.push(attempt.id) },
    scan: async () => marked,
    send: async (session, message) => { sent.push({ session, ...message }) },
    keep: async (name) => `/kept/${name}`,
    check: async ({ name }) => ({ exitCode: checks.shift() ?? 0, outputFile: `/kept/${name}` }),
    release: async (session) => { released.push(session) },
    notify: async ({ ask }) => { notified.push(ask.id) },
  }
  const engine = createEngine({ ledger, host })
  engine.adopt({ id: 'p1', dir: '/repo', lead: 'lead-1' })
  const source = engine.heard('lead-1', { person: 'ana', message: 'm1', text: 'Make the importer handle empty files.', at: 500 })
  const piece = (extra = {}) => ({ title: 'Importer: empty files', task: 'Handle an empty input file.', areas: ['src/import'], doneWhen: 'An empty file imports as zero rows.', check: 'npm test', report: 'What changed.', sources: [source.id], ...extra })
  return { ledger, engine, host, sent, released, notified, discarded, landed, source, piece }
}

test('a dispatched task starts a worker that gets the brief and nothing else', async () => {
  const { engine, ledger, sent, piece } = world()
  const result = await engine.dispatch('lead-1', piece())
  assert.deepEqual(result, { task: 1, state: 'running', session: 'worker-1' })
  assert.equal(sent.length, 1)
  assert.deepEqual([sent[0].session, sent[0].id], ['worker-1', 'work:brief:1'])
  assert.equal(sent[0].text, ledger.attempt(1).brief)
  assert.match(sent[0].text, /> Make the importer handle empty files\./)
  await assert.rejects(engine.dispatch('worker-1', piece({ areas: ['x'] })), /leads no project/)
})

test('a task whose write area is taken waits, and starts when the other settles', async () => {
  const { engine, ledger, piece } = world()
  await engine.dispatch('lead-1', piece())
  const second = await engine.dispatch('lead-1', piece({ areas: ['src/import/csv.js'] }))
  assert.deepEqual(second, { task: 2, state: 'queued', waiting: { task: 1, areas: ['src/import/csv.js', 'src/import'] } })
  engine.report('worker-1', { state: 'pass', changed: 'csv.js' })
  await engine.turnEnded('worker-1', { answer: 'done', program: true })
  assert.deepEqual(ledger.tasks('p1').map((task) => task.state), ['done', 'running'])
})

test('a settled task is checked by the program, posted on the board and told to the lead once', async () => {
  const { engine, ledger, sent, released, piece } = world()
  await engine.dispatch('lead-1', piece())
  engine.report('worker-1', { state: 'pass', changed: 'csv.js', checked: 'npm test', notChecked: 'Windows paths' })
  const outcome = await engine.turnEnded('worker-1', { answer: 'All done.', program: true })
  assert.equal(outcome.settled.state, 'done')
  const notice = sent.at(-1)
  assert.deepEqual([notice.session, notice.id], ['lead-1', 'work:post:1'])
  assert.equal(notice.text, [
    'Task 1 "Importer: empty files" is done.',
    'In the project as merge-1.',
    'Report: pass',
    'Changed: csv.js',
    'Checked: npm test',
    'Not checked: Windows paths',
    'Check: `npm test` exited 0 (output: /kept/attempt-1-check-1.txt)',
    'Worker session: worker-1',
    'Last answer: All done.',
    'Whole answer: /kept/attempt-1-answer.md',
  ].join('\n'))
  assert.deepEqual(released, ['worker-1'])
  assert.deepEqual(ledger.board('p1').map((post) => [post.kind, post.author, post.names]), [['report', 'work', ['lead']]])
  assert.equal(await engine.turnEnded('worker-1', { answer: 'again', program: true }), undefined)
  await engine.recover()
  assert.equal(sent.filter((message) => message.id === 'work:post:1').length, 1)
})

test('a failed check goes back to the worker once; a second failure fails the task', async () => {
  const { engine, sent, piece } = world({ checks: [1, 2] })
  await engine.dispatch('lead-1', piece())
  engine.report('worker-1', { state: 'pass' })
  assert.deepEqual(await engine.turnEnded('worker-1', { program: true }), { retry: true })
  assert.deepEqual([sent.at(-1).session, sent.at(-1).id], ['worker-1', 'work:check:1:1'])
  assert.match(sent.at(-1).text, /exited 1\. Its output is in \/kept\/attempt-1-check-1\.txt/)
  const outcome = await engine.turnEnded('worker-1', { program: true })
  assert.equal(outcome.settled.state, 'failed')
  assert.match(sent.at(-1).text, /is failed\.\nReport: pass\nCheck: `npm test` exited 2/)
})

test('a turn the person started in the worker session settles nothing', async () => {
  const { engine, ledger, piece } = world()
  await engine.dispatch('lead-1', piece())
  const source = engine.heard('worker-1', { person: 'ana', message: 'm9', text: 'Also keep the header row.', at: 900 })
  assert.equal(await engine.turnEnded('worker-1', { answer: 'ok', program: false }), undefined)
  assert.equal(ledger.task(1).state, 'running')
  assert.deepEqual(ledger.board('p1').map((post) => [post.kind, post.names, post.text]), [['notice', ['lead'], `ana wrote to the worker of task 1 directly (source ${source.id}).`]])
})

test('a question goes to people, holds the task open, and the answer reaches the worker as written', async () => {
  const { engine, ledger, sent, notified, piece } = world()
  await engine.dispatch('lead-1', piece())
  const asked = await engine.ask('worker-1', { question: 'Skip or fail on an empty file?', options: ['skip', 'fail'] })
  assert.deepEqual([asked, notified], [{ question: 1, state: 'open' }, [1]])
  assert.deepEqual(await engine.turnEnded('worker-1', { answer: 'waiting', program: true }), { waiting: true })
  assert.equal(ledger.task(1).state, 'running')
  await engine.answer(1, { by: 'ana', text: 'skip it' })
  assert.deepEqual([sent.at(-1).session, sent.at(-1).id, sent.at(-1).steer], ['worker-1', 'work:answer:1', true])
  assert.equal(sent.at(-1).text, 'ana answered question 1 ("Skip or fail on an empty file?"):\nskip it')
  assert.ok(!sent.some((message) => message.session === 'lead-1'))
})

test('the lead forwards a person\'s message whole, and can add nothing to it', async () => {
  const { engine, sent, piece } = world()
  await engine.dispatch('lead-1', piece())
  const later = engine.heard('lead-1', { person: 'ana', message: 'm2', text: 'Rows with only commas count as empty.', at: 700 })
  assert.deepEqual(await engine.forward('lead-1', { source: later.id, task: 1 }), { delivered: true, task: 1 })
  assert.equal(sent.at(-1).text, `ana wrote (source ${later.id}):\nRows with only commas count as empty.`)
  await assert.rejects(engine.forward('lead-1', { source: 99, task: 1 }), /not a message of a person/)
  await assert.rejects(engine.forward('lead-1', { source: later.id, task: 7 }), /no running worker/)
})

test('a post is on the board for all and wakes only whom it names', async () => {
  const { engine, sent, piece } = world()
  await engine.dispatch('lead-1', piece())
  await engine.dispatch('lead-1', piece({ areas: ['docs'] }))
  const before = sent.length
  await engine.post('worker-1', { text: 'csv.js already skips blank lines', kind: 'finding' })
  assert.equal(sent.length, before)
  await engine.post('worker-1', { text: 'the docs example uses the old flag', kind: 'finding', names: [2, 'lead'] })
  assert.deepEqual(sent.slice(before).map((message) => message.session).sort(), ['lead-1', 'worker-2'])
  assert.equal(engine.board('worker-2').posts.length, 2)
  await assert.rejects(engine.post('lead-1', { text: Array(101).fill('word').join(' ') }), /post is 101 words; the limit is 100/)
  assert.deepEqual(engine.board('worker-2', { source: 1 }).source.text, 'Make the importer handle empty files.')
})

test('requests of the program are told apart from a person\'s by their id', () => {
  assert.equal(requestId('brief', 3), 'work:brief:3')
  assert.equal(isProgramRequest('work:brief:3'), true)
  assert.equal(isProgramRequest('telegram:1'), false)
  assert.equal(isProgramRequest(undefined), false)
})

test('a person posts on the board by name, and a page gets the whole project in one read', async () => {
  const { engine, ledger, sent, piece } = world()
  await engine.dispatch('lead-1', piece())
  await engine.ask('worker-1', { question: 'Skip or fail?' })
  const before = sent.length
  await engine.say('p1', { by: 'ana', text: 'Keep the old column order.', names: [1] })
  assert.deepEqual(sent.slice(before).map((message) => [message.session, message.text]), [['worker-1', 'On the board, from ana: Keep the old column order.']])
  await assert.rejects(engine.say('nope', { by: 'ana', text: 'x' }), /no project nope/)
  const view = engine.overview('p1')
  assert.deepEqual([view.project.lead, view.tasks.length, view.tasks[0].attempts[0].session, 'brief' in view.tasks[0].attempts[0]], ['lead-1', 1, 'worker-1', false])
  assert.deepEqual(view.questions.map((ask) => ask.question), ['Skip or fail?'])
  assert.equal(view.posts.at(-1).author, 'ana')
  assert.deepEqual(engine.summary().map((row) => [row.id, row.states, row.questions]), [['p1', { running: 1 }, 1]])
  assert.equal(engine.overview('nope'), undefined)
  assert.ok(ledger.events('p1').length > 0)
})

test('every recorded step is announced once it is written', () => {
  const seen = []
  const ledger = openLedger(':memory:', { onEvent: (project, kind) => seen.push(`${project} ${kind}`) })
  ledger.addProject({ id: 'p1', dir: '/repo', lead: 'lead-1' })
  assert.throws(() => ledger.post({ project: 'p1', author: 'x', kind: 'gossip', text: 'x' }))
  ledger.post({ project: 'p1', author: 'ana', kind: 'note', text: 'hello' })
  assert.deepEqual(seen, ['p1 project', 'p1 post'])
})

const finish = async (engine, session, state = 'pass') => {
  engine.report(session, { state, changed: 'x' })
  return engine.turnEnded(session, { program: true, answer: 'Done.' })
}

test('a task that passes is merged into the project by the program and its folder removed', async () => {
  const { engine, ledger, sent, discarded, landed, piece } = world()
  await engine.dispatch('lead-1', piece())
  await finish(engine, 'worker-1')
  const task = ledger.task(1)
  assert.deepEqual([task.state, task.landed, ledger.attempt(1).head], ['done', 'merge-1', 'head-1'])
  assert.deepEqual([landed, discarded], [['head-1'], [1]])
  assert.match(sent.at(-1).text, /is done\.\nIn the project as merge-1\./)
})

test('a task that wrote outside its area is not merged and waits for a person', async () => {
  const { engine, ledger, sent, discarded, landed, piece } = world({ changed: ['src/import/read.js', 'package.json'] })
  await engine.dispatch('lead-1', piece())
  await finish(engine, 'worker-1')
  assert.deepEqual([ledger.task(1).state, ledger.task(1).landed, landed, discarded], ['review', null, [], []])
  assert.match(sent.at(-1).text, /is review\.\nNot in the project yet: it wrote outside its area \(package\.json\)\.\nA person accepts and merges it on the project page; nobody merges it by hand\./)
  await assert.rejects(engine.land(2, { by: 'ana' }), /task 2 is not waiting for review/)
  const done = await engine.land(1, { by: 'ana' })
  assert.deepEqual([done.state, done.landed, landed, discarded], ['done', 'merge-1', ['head-1'], [1]])
  assert.equal(ledger.board('p1').at(-1).text, 'ana accepted task 1; it is in the project as merge-1.')
})

test('a task that does not merge cleanly waits for a person, and stays there until it does', async () => {
  const { engine, ledger, sent, piece } = world({ lands: ['it does not merge cleanly into the project', 'it does not merge cleanly into the project'] })
  await engine.dispatch('lead-1', piece())
  await finish(engine, 'worker-1')
  assert.equal(ledger.task(1).state, 'review')
  assert.match(sent.at(-1).text, /Not in the project yet: it does not merge cleanly into the project\./)
  await assert.rejects(engine.land(1, { by: 'ana' }), /task 1 is not in the project: it does not merge cleanly/)
  assert.equal(ledger.task(1).state, 'review')
})

test('a report with issues is never merged by the program', async () => {
  const { engine, ledger, landed, piece } = world()
  await engine.dispatch('lead-1', piece())
  await finish(engine, 'worker-1', 'issues')
  assert.deepEqual([ledger.task(1).state, landed, ledger.attempt(1).head], ['review', [], 'head-1'])
})

test('a worker that cannot start fails its task at once, and the lead reads why in the answer to its call', async () => {
  const { engine, ledger, sent, discarded, piece } = world({ opens: ['no such route nope/x'] })
  await assert.rejects(engine.dispatch('lead-1', piece({ route: 'nope/x' })), /task 1 is recorded and failed: The worker could not start: no such route nope\/x/)
  assert.deepEqual([ledger.task(1).state, ledger.attempt(1).session, discarded, sent.length], ['failed', null, [1], 0])
  assert.equal(ledger.board('p1').at(-1).kind, 'report')
  const started = await engine.dispatch('lead-1', piece())
  assert.equal(started.session, 'worker-1')
  await engine.recover()
  assert.deepEqual(sent.map((message) => message.id), ['work:brief:2'])
})

test('after a stop between recording an attempt and opening its session, the attempt is opened and briefed', async () => {
  const { engine, ledger, sent, source } = world()
  const task = ledger.dispatch({ project: 'p1', title: 'T', task: 'Do it.', areas: ['a'], doneWhen: 'Done.', report: 'What.', sources: [source.id] })
  ledger.begin(task.id, { dir: '/wt/1', brief: 'THE BRIEF', commits: {} })
  await engine.recover()
  assert.deepEqual([ledger.attempt(1).session, sent.map((message) => [message.session, message.id, message.text])], ['worker-1', [['worker-1', 'work:brief:1', 'THE BRIEF']]])
  await engine.recover()
  assert.equal(sent.length, 1)
})

test('a project keeps one lead, and every session of the work can be told by its role', async () => {
  const { engine, piece } = world()
  assert.throws(() => engine.adopt({ id: 'p1', dir: '/repo', lead: 'lead-2' }), /project p1 already has a lead conversation/)
  assert.equal(engine.adopt({ id: 'p1', dir: '/repo', lead: 'lead-1' }).lead, 'lead-1')
  await engine.dispatch('lead-1', piece())
  assert.deepEqual(engine.roles(), [{ session: 'lead-1', project: 'p1', role: 'lead' }, { session: 'worker-1', project: 'p1', task: 1, state: 'running', attempt: 'running', role: 'worker' }])
})

test('a post can name only the lead and tasks of its own project', async () => {
  const { engine, ledger, sent, source, piece } = world()
  await engine.dispatch('lead-1', piece())
  engine.adopt({ id: 'p2', dir: '/other', lead: 'lead-2' })
  const before = [sent.length, ledger.board('p2').length]
  await assert.rejects(engine.say('p2', { by: 'ana', text: 'Stop.', names: [1] }), /1 is neither "lead" nor a task of this project/)
  await assert.rejects(engine.post('worker-1', { text: 'x', names: ['t99'] }), /t99 is neither "lead" nor a task of this project/)
  assert.deepEqual([sent.length, ledger.board('p2').length], before)
  assert.equal(source.project, 'p1')
})

test('a page reads why a task waits, why it is held and how its last check went without reading posts', async () => {
  const { engine, piece } = world({ changed: ['package.json'] })
  await engine.dispatch('lead-1', piece())
  await engine.dispatch('lead-1', piece({ title: 'Second' }))
  await engine.ask('worker-1', { question: 'Which?' })
  assert.deepEqual(engine.overview('p1').tasks.map((task) => task.waiting), [null, { task: 1, areas: ['src/import', 'src/import'] }])
  assert.deepEqual(engine.questions().map((ask) => [ask.project, ask.task, ask.title, ask.question]), [['p1', 1, 'Importer: empty files', 'Which?']])
  await engine.answer(1, { by: 'ana', text: 'The first.' })
  await finish(engine, 'worker-1')
  const [first] = engine.overview('p1').tasks
  assert.deepEqual([first.state, first.held, first.attempts[0].check], ['review', 'it wrote outside its area (package.json)', { command: 'npm test', exit_code: 0, output_file: '/kept/attempt-1-check-1.txt' }])
  assert.deepEqual(first.hold, { code: 'outside', paths: ['package.json'], text: 'it wrote outside its area (package.json)' })
  assert.equal((await engine.land(1, { by: 'ana' })).held, null)
})

test('a piece whose write area cannot be kept apart fails before any worker starts', async () => {
  const { engine, ledger, sent, discarded, piece } = world({ places: ['notes.txt is in no git repository of this project, so its changes cannot be kept apart'] })
  await assert.rejects(engine.dispatch('lead-1', piece()), /task 1 is recorded and failed: The worker could not start: notes\.txt is in no git repository/)
  assert.deepEqual([ledger.task(1).state, ledger.attempt(1).session, ledger.attempt(1).brief, sent.length, discarded], ['failed', null, '', 0, []])
})

test('a piece that passes without changing anything is done, and its folder is removed', async () => {
  const { engine, ledger, host, discarded, piece } = world({ changed: [] })
  host.land = async () => ({})
  await engine.dispatch('lead-1', piece())
  await finish(engine, 'worker-1')
  assert.deepEqual([ledger.task(1).state, ledger.task(1).landed, ledger.task(1).held, discarded], ['done', null, null, [1]])
})

test('a piece that adds text matching a private pattern is not merged, and the board names the files, not the text', async () => {
  const { engine, ledger, sent, landed, piece } = world({ marked: ['src/import/read.js'] })
  await engine.dispatch('lead-1', piece())
  await finish(engine, 'worker-1')
  assert.deepEqual([ledger.task(1).state, ledger.task(1).held, landed], ['review', 'it adds text that matches a private pattern (src/import/read.js)', []])
  assert.match(sent.at(-1).text, /Not in the project yet: it adds text that matches a private pattern/)
})

test('a question still open when its worker settles is closed, since nobody is left to hear the answer', async () => {
  const { engine, ledger, piece } = world()
  await engine.dispatch('lead-1', piece())
  await engine.ask('worker-1', { question: 'Skip or fail?' })
  await finish(engine, 'worker-1')
  assert.deepEqual([ledger.task(1).state, engine.questions().length, ledger.askRow(1).state], ['done', 0, 'moot'])
  await assert.rejects(engine.answer(1, { by: 'ana', text: 'Skip.' }), /question 1 is moot/)
})

test('a page can draw a project whole: every message of a person, every step, and which tasks share a write area', async () => {
  const { engine, piece } = world()
  await engine.dispatch('lead-1', piece())
  await engine.dispatch('lead-1', piece({ title: 'Second', areas: ['src/import/csv.js'] }))
  await engine.dispatch('lead-1', piece({ title: 'Third', areas: ['docs'] }))
  engine.heard('worker-1', { person: 'ana', message: 'm9', text: 'Keep the header row.', at: 900 })
  const view = engine.overview('p1')
  assert.deepEqual(view.sources.map((row) => [row.session, row.text]), [['lead-1', 'Make the importer handle empty files.'], ['worker-1', 'Keep the header row.']])
  assert.deepEqual(view.overlaps, [[1, 2, ['src/import', 'src/import/csv.js']]])
  const kinds = engine.events('p1').map((event) => event.kind)
  assert.deepEqual(kinds.slice(0, 4), ['project', 'dispatch', 'begin', 'brief'])
  assert.deepEqual(engine.events('p1', engine.events('p1').at(-2).seq).length, 1)
})
