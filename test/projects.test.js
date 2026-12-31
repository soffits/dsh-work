import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createEngine } from '../src/core/engine.js'
import { openLedger } from '../src/core/ledger.js'
import { createMarks } from '../src/marks.js'
import { authorOf, namesIn } from '../src/projects.js'
import { PREFIX, createRoutes } from '../src/routes.js'

function service({ lands = [] } = {}) {
  let clock = Date.UTC(2026, 11, 9, 9, 0, 0)
  const ledger = openLedger(':memory:', { now: () => (clock += 60_000) })
  const sent = []
  const made = []
  let workers = 0
  const host = {
    prepare: async ({ task }) => ({ dir: `/wt/${task.id}`, commits: { '/repo': 'abc' } }),
    open: async () => `worker-${(workers += 1)}`,
    seal: async ({ attempt }) => ({ head: `head-${attempt.id}`, changed: ['src/import/read.js'] }),
    land: async ({ attempt }) => {
      const held = lands.shift()
      return held === undefined ? { landed: `merge-${attempt.id}` } : { held: { code: 'conflict', paths: [], text: held } }
    },
    discard: async () => {},
    scan: async () => [],
    send: async (session, message) => { sent.push({ session, ...message }) },
    keep: async name => `/kept/${name}`,
    check: async ({ name }) => ({ exitCode: 0, outputFile: `/kept/${name}` }),
    release: async () => {},
    notify: async () => {},
  }
  const engine = createEngine({ ledger, host })
  const core = {
    summary: () => engine.summary(),
    overview: id => engine.overview(id),
    events: (id, after) => engine.events(id, after),
    questions: () => engine.questions(),
    roles: () => engine.roles(),
    answer: (ask, fields) => engine.answer(ask, fields),
    say: (id, fields) => engine.say(id, fields),
    land: (task, fields) => engine.land(task, fields),
    create: async ({ dir }) => { made.push(dir); return engine.adopt({ id: `ws-${made.length}`, dir, lead: `lead-${made.length + 1}` }) },
    adopt: async ({ session, dir }) => engine.adopt({ id: 'ws-adopted', dir, lead: session }),
  }
  engine.adopt({ id: 'ws-atlas', dir: '/code/atlas', lead: 'lead-1' })
  engine.heard('lead-1', { person: 'Ana', message: 'm1', text: 'Empty files must import.', at: Date.UTC(2026, 11, 9, 8, 0, 0) })
  const piece = (extra = {}) => ({ title: 'Importer: empty files', task: 'Handle an empty input file.', areas: ['src/import'], doneWhen: 'An empty file imports as zero rows.', check: 'npm test', report: 'What changed.', ...extra })
  return { core, engine, ledger, sent, made, piece }
}

async function setup({ core, level, names = {}, states = {}, titles = {}, archived = [], workspaces = [{ id: 'ws-atlas', title: 'Atlas', path: '/code/atlas', sessionIds: ['lead-1'] }, { id: 'ws-notes', title: '', path: '/code/field-notes', sessionIds: ['loose-1'] }] } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'work-projects-'))
  const routes = createRoutes({
    board: { snapshot: async () => ({ today: '2026-12-09', open: [], topics: [], closed: [], agents: [], rooms: [] }) },
    sessions: {
      archived: () => new Set(archived),
      describe: async refs => refs.map(ref => ({ ref, id: ref, title: titles[ref] ?? null, state: states[ref] ?? 'stored' })),
      stateOf: () => 'stored', resolve: () => null, running: () => [],
    },
    mainSession: { of: async () => null },
    marks: createMarks(dir),
    people: level ? { enabled: true, personFor: async () => 'ana' } : { enabled: false },
    identity: () => ({ current: () => ({ id: 'someone' }) }),
    changes: {}, streams: {}, strings: async () => ({}),
    settings: { access: level ? { ana: level } : {}, owner: 'owner', names, assistant: '', general: 'general', doneDays: 7 },
    core: () => core,
    workspaces: () => workspaces,
  })
  const call = async (path, value) => {
    const route = routes.find(item => item.path === `${PREFIX}${path.split('?')[0]}`)
    const response = await route.fetch(new Request(`http://host${PREFIX}${path}`, value && { method: 'POST', body: JSON.stringify(value) }))
    return { status: response.status, body: await response.json() }
  }
  return { call, dir, done: () => rm(dir, { recursive: true, force: true }) }
}

test('without the core the page has no projects, and the badge counts none', async () => {
  const { call, done } = await setup()
  try {
    assert.deepEqual((await call('/core/projects')).body, { on: false })
    assert.equal((await call('/core/project?id=ws-atlas')).status, 404)
    const { body } = await call('/summary')
    assert.deepEqual([body.questions, body.roles], [0, []])
  } finally {
    await done()
  }
})

test('the list names each project, its lead, its task counts and every open question', async () => {
  const { core, engine, piece } = service()
  const { call, done } = await setup({ core, states: { 'lead-1': 'running' }, titles: { 'lead-1': 'Atlas lead' } })
  try {
    await engine.dispatch('lead-1', piece())
    await engine.dispatch('lead-1', piece({ title: 'Importer: csv', areas: ['src/import/csv.js'] }))
    await engine.ask('worker-1', { question: 'Zero rows or an error?', options: ['Zero rows', 'An error'] })
    const { body } = await call('/core/projects')
    assert.equal(body.on, true)
    assert.deepEqual(body.projects.map(row => [row.id, row.name, row.dir, row.lead, row.states, row.questions]), [
      ['ws-atlas', 'Atlas', '/code/atlas', { id: 'lead-1', title: 'Atlas lead', state: 'running', archived: false }, { running: 1, queued: 1 }, 1],
    ])
    assert.deepEqual(body.questions.map(({ at, ...row }) => row), [
      { id: 1, project: 'ws-atlas', projectName: 'Atlas', task: 1, title: 'Importer: empty files', kind: 'question', question: 'Zero rows or an error?', options: ['Zero rows', 'An error'] },
    ])
    assert.deepEqual(body.workspaces, [{ id: 'ws-notes', name: 'field-notes', dir: '/code/field-notes' }])
  } finally {
    await done()
  }
})

test('a project page shows tasks with their workers, what holds them, and the board with what people told the lead', async () => {
  const { core, engine, piece } = service({ lands: ['the project folder has uncommitted changes'] })
  const { call, done } = await setup({ core, states: { 'worker-2': 'running' }, titles: { 'worker-1': 'Empty files' } })
  try {
    await engine.dispatch('lead-1', piece())
    await engine.dispatch('lead-1', piece({ title: 'Importer: docs', areas: ['docs'], route: 'codex/gpt-5.2' }))
    await engine.dispatch('lead-1', piece({ title: 'Importer: csv', areas: ['src/import/csv.js'] }))
    await engine.post('worker-1', { text: 'The reader already skips blank lines.', kind: 'finding' })
    engine.report('worker-1', { state: 'pass', changed: 'read.js' })
    await engine.turnEnded('worker-1', { answer: 'Done.', program: true })
    const { status, body } = await call('/core/project?id=ws-atlas')
    assert.equal(status, 200)
    assert.deepEqual(body.project.lead, { id: 'lead-1', title: null, state: 'stored', archived: false })
    assert.deepEqual(body.tasks.map(task => [task.id, task.state, task.held, task.waiting, task.landed]), [
      [1, 'review', 'the project folder has uncommitted changes', null, null],
      [2, 'running', null, null, null],
      [3, 'running', null, null, null],
    ])
    const [first, second] = body.tasks
    assert.deepEqual(first.hold, { code: 'conflict', paths: [], text: 'the project folder has uncommitted changes' })
    assert.deepEqual(first.attempts.map(attempt => [attempt.session, attempt.check, attempt.report, attempt.route]), [
      [{ id: 'worker-1', title: 'Empty files', state: 'stored' }, { command: 'npm test', exit: 0 }, 'pass', null],
    ])
    assert.deepEqual([second.route, second.attempts[0].route, second.attempts[0].session.state], ['codex/gpt-5.2', 'codex/gpt-5.2', 'running'])
    assert.deepEqual(body.feed.map(row => [row.kind, row.who.kind, row.who.label ?? row.who.task ?? null, row.to ?? null]), [
      ['said', 'person', 'Ana', 'lead'],
      ['finding', 'task', 1, null],
      ['report', 'program', null, null],
    ])
    assert.match(body.feed[2].text, /Not in the project yet: the project folder has uncommitted changes/)
  } finally {
    await done()
  }
})

test('a queued task says what it waits for', async () => {
  const { core, engine, piece } = service()
  const { call, done } = await setup({ core })
  try {
    await engine.dispatch('lead-1', piece())
    await engine.dispatch('lead-1', piece({ title: 'Importer: csv', areas: ['src/import/csv.js'] }))
    const { body } = await call('/core/project?id=ws-atlas')
    assert.deepEqual(body.tasks[1].waiting, { task: 1, areas: ['src/import/csv.js', 'src/import'] })
  } finally {
    await done()
  }
})

test('an answer is recorded under the name the board shows and reaches the worker; a second one is refused in the core\'s words', async () => {
  const { core, engine, ledger, sent, piece } = service()
  const { call, done } = await setup({ core, names: { owner: 'Mara' } })
  try {
    await engine.dispatch('lead-1', piece())
    await engine.ask('worker-1', { question: 'Zero rows or an error?' })
    assert.deepEqual((await call('/core/answer', { ask: 1, text: ' Zero rows. ' })).body, { ok: true, ask: 1 })
    assert.deepEqual([ledger.asks('ws-atlas', 'answered')[0].answered_by, ledger.asks('ws-atlas', 'answered')[0].answer], ['Mara', 'Zero rows.'])
    assert.match(sent.at(-1).text, /^Mara answered question 1/)
    assert.equal((await call('/core/projects')).body.questions.length, 0)
    const again = await call('/core/answer', { ask: 1, text: 'An error.' })
    assert.deepEqual([again.status, again.body.error], [409, 'question 1 is answered'])
    assert.equal((await call('/core/answer', { ask: 1, text: '  ' })).status, 400)
  } finally {
    await done()
  }
})

test('a board message names the lead or a task of this project, and anything else is refused before it is posted', async () => {
  const { core, engine, ledger, sent, piece } = service()
  const { call, done } = await setup({ core })
  try {
    await engine.dispatch('lead-1', piece())
    const before = sent.length
    assert.deepEqual((await call('/core/say', { project: 'ws-atlas', text: '@lead and @t1: keep the old column names.' })).status, 200)
    assert.deepEqual(sent.slice(before).map(row => row.session), ['lead-1', 'worker-1'])
    assert.deepEqual([ledger.board('ws-atlas').at(-1).author, ledger.board('ws-atlas').at(-1).names], ['owner', ['lead', '1']])
    const posts = ledger.board('ws-atlas').length
    const unknown = await call('/core/say', { project: 'ws-atlas', text: 'ask @t9 and @sam' })
    assert.equal(unknown.status, 400)
    assert.match(unknown.body.error, /@t9/)
    assert.equal(ledger.board('ws-atlas').length, posts)
    assert.equal((await call('/core/say', { project: 'nope', text: 'hello' })).status, 404)
  } finally {
    await done()
  }
})

test('a person lands a task held in review, and a task that is not in review is refused', async () => {
  const { core, engine, ledger, piece } = service({ lands: ['the merge was not clean'] })
  const { call, done } = await setup({ core, names: { owner: 'Mara' } })
  try {
    await engine.dispatch('lead-1', piece())
    engine.report('worker-1', { state: 'pass', changed: 'read.js' })
    await engine.turnEnded('worker-1', { answer: 'Done.', program: true })
    assert.equal(ledger.task(1).state, 'review')
    assert.deepEqual((await call('/core/land', { task: 1 })).body, { ok: true, task: 1, landed: 'merge-1' })
    assert.equal(ledger.task(1).state, 'done')
    const again = await call('/core/land', { task: 1 })
    assert.deepEqual([again.status, again.body.error], [409, 'task 1 is not waiting for review'])
  } finally {
    await done()
  }
})

test('a project starts from a folder that exists, or from a conversation in a workspace', async () => {
  const { core, made } = service()
  const { call, dir, done } = await setup({ core })
  try {
    await writeFile(join(dir, 'file.txt'), 'x')
    assert.equal((await call('/core/start', { dir: 'relative/path' })).status, 400)
    assert.equal((await call('/core/start', { dir: join(dir, 'missing') })).status, 400)
    assert.match((await call('/core/start', { dir: join(dir, 'file.txt') })).body.error, /is not a folder/)
    const started = await call('/core/start', { dir: `${dir}/` })
    assert.deepEqual([started.status, started.body.project, made], [200, 'ws-1', [dir]])
    assert.equal((await call('/core/adopt', { session: 'nowhere' })).status, 409)
    assert.deepEqual((await call('/core/adopt', { session: 'loose-1' })).body, { ok: true, project: 'ws-adopted', lead: 'loose-1' })
  } finally {
    await done()
  }
})

test('the summary carries what the sidebar marks: open questions, and which conversation is a lead or a worker of which task', async () => {
  const { core, engine, piece } = service()
  const { call, done } = await setup({ core })
  try {
    await engine.dispatch('lead-1', piece())
    await engine.ask('worker-1', { question: 'Zero rows or an error?' })
    const { body } = await call('/summary')
    assert.equal(body.questions, 1)
    assert.deepEqual(body.roles, [
      { session: 'lead-1', role: 'lead', project: 'ws-atlas', questions: 1 },
      { session: 'worker-1', role: 'worker', project: 'ws-atlas', task: 1, state: 'running', attempt: 'running' },
    ])
  } finally {
    await done()
  }
})

test('a person who only sees rooms that mention them gets no projects', async () => {
  const { core } = service()
  const { call, done } = await setup({ core, level: 'mentioned' })
  try {
    assert.deepEqual((await call('/core/projects')).body, { on: false })
    assert.equal((await call('/core/project?id=ws-atlas')).status, 403)
    assert.equal((await call('/core/say', { project: 'ws-atlas', text: 'hello' })).status, 403)
    assert.deepEqual((await call('/summary')).body.roles, [])
  } finally {
    await done()
  }
})

test('board names are whole words after an @, and an author is the lead, a task, the program or a person', () => {
  assert.deepEqual(namesIn('@Lead see t3, @t3 and (@t12); mail a@b.c'), ['lead', 't3', 't12'])
  assert.deepEqual(['lead', 'task 4', 'work', 'Mara'].map(authorOf), [{ kind: 'lead' }, { kind: 'task', task: 4 }, { kind: 'program' }, { kind: 'person', label: 'Mara' }])
})

test('the graph of a project groups tasks under the message they came from and keeps every step with its time', async () => {
  const { core, engine, piece } = service()
  const { call, done } = await setup({ core })
  try {
    await engine.dispatch('lead-1', piece())
    await engine.dispatch('lead-1', piece({ title: 'Importer: csv', areas: ['src/import/csv.js'] }))
    await engine.dispatch('lead-1', piece({ title: 'Importer: docs', areas: ['docs'] }))
    engine.heard('worker-1', { person: 'Ana', message: 'm2', text: 'Keep the header row.', at: Date.UTC(2026, 11, 9, 9, 3, 30) })
    await engine.ask('worker-1', { question: 'Zero rows or an error?' })
    await engine.answer(1, { by: 'Ana', text: 'Zero rows.' })
    engine.report('worker-1', { state: 'pass', changed: 'read.js' })
    await engine.turnEnded('worker-1', { answer: 'Done.', program: true })
    engine.heard('lead-1', { person: 'Ana', message: 'm3', text: 'Thanks.', at: Date.UTC(2026, 11, 9, 9, 30, 0) })
    engine.heard('lead-1', { person: 'Ana', message: 'm4', text: 'Now the docs.', at: Date.UTC(2026, 11, 9, 9, 40, 0) })
    assert.equal((await call('/core/project?id=ws-atlas')).body.graph, undefined)
    const { graph } = (await call('/core/project?id=ws-atlas&graph=1')).body
    assert.deepEqual(graph.said.map(row => [row.id, row.text, row.to]), [[1, 'Empty files must import.', 'lead'], [2, 'Keep the header row.', { task: 1, attempt: 1 }], [4, 'Now the docs.', 'lead']])
    assert.deepEqual(graph.groups, [{ source: 1, tasks: [1, 2, 3], folded: false }, { source: 4, tasks: [], folded: false }])
    assert.deepEqual(graph.overlaps, [[1, 2, ['src/import', 'src/import/csv.js']]])
    assert.deepEqual(Object.values(graph.lives.tasks).map(life => life.map(([, state]) => state)), [['queued', 'running', 'done'], ['queued', 'running'], ['queued', 'running']])
    assert.deepEqual(graph.lives.asks.map(ask => [ask.id, ask.task, ask.to > ask.from]), [[1, 1, true]])
    assert.deepEqual(Object.values(graph.lives.attempts).map(([from, to]) => [from > 0, to === null]), [[true, false], [true, true], [true, true]])
    assert.deepEqual(graph.steps.map(step => step.kind), ['said', 'said', 'dispatch', 'begin', 'dispatch', 'dispatch', 'begin', 'post', 'ask', 'post', 'answer', 'report', 'check', 'settle', 'post', 'begin', 'said'])
    assert.deepEqual(graph.steps.at(-4), { at: graph.steps.at(-4).at, kind: 'settle', task: 1, attempt: 1, state: 'done', landed: 'merge-1' })
    assert.ok(graph.steps.every((step, index) => index === 0 || step.at >= graph.steps[index - 1].at))
  } finally {
    await done()
  }
})
