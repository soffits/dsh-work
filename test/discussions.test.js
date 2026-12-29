import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createBoard } from '../src/board.js'
import { createMainSession } from '../src/main-session.js'
import { createMarks } from '../src/marks.js'
import { PREFIX, createRoutes } from '../src/routes.js'

const MAIN = 'session-aaaaaaaa-0000-4000-8000-000000000001'
const OLD = 'session-bbbbbbbb-0000-4000-8000-000000000002'
const KID = 'cccccccc-0000-4000-8000-000000000003'
const ORPHAN = 'dddddddd-0000-4000-8000-000000000004'

const said = (author, text) => ({ time: '2026-12-08T10:00:00-05:00', author, text })
const topic = (over = {}) => ({ id: 'the-plan', number: 41, kind: 'topic', title: 'The plan', notes: '## Question\n\nShip now?', created: '2026-12-08', participants: [KID], comments: [said(KID, 'I say yes')], ...over })

async function setup({ topics = [topic()], open = [], archived = [], states = {}, main = MAIN, deliveries = [], access = {}, person } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'work-topics-'))
  const posted = []
  const agents = [
    { session: MAIN, names: [], updated: '2026-12-08T08:00:00-05:00' },
    { session: KID, names: ['skeptic'], parent: MAIN, updated: '2026-12-08T08:00:00-05:00' },
    { session: ORPHAN, names: ['old-hand'], parent: OLD, updated: '2026-12-08T08:00:00-05:00' },
  ]
  const snap = { today: '2026-12-09', open, topics, closed: [], agents, rooms: [], zone: '-05:00' }
  const gone = new Set(archived)
  const routes = createRoutes({
    board: { snapshot: async () => snap, topic: async () => {}, comment: async (...args) => { posted.push(args); gone.clear(); return deliveries } },
    sessions: {
      archived: () => new Set(gone),
      describe: async refs => refs.map(ref => ({ ref, id: ref, title: null, state: states[ref] ?? 'stored', createdAt: '2026-12-01T00:00:00Z', parent: agents.find(row => row.session === ref)?.parent ?? null, final: null })),
      stateOf: ref => states[ref] ?? 'stored',
      resolve: (ref, known) => known.find(id => id === ref) ?? null,
      running: () => [],
    },
    mainSession: { of: async () => main },
    marks: createMarks(dir),
    people: person ? { enabled: true, personFor: async () => person } : { enabled: false },
    identity: () => ({ current: () => ({ id: 'someone' }) }),
    changes: {}, streams: {}, strings: async () => ({}),
    settings: { access, owner: 'owner', names: {}, assistant: 'Kit', general: 'general', doneDays: 7 },
  })
  const call = async (path, value) => {
    const route = routes.find(item => item.path === `${PREFIX}${path.split('?')[0]}`)
    const response = await route.fetch(new Request(`http://host${PREFIX}${path}`, value && { method: 'POST', body: JSON.stringify(value) }))
    return { status: response.status, body: await response.json() }
  }
  return { call, posted, done: () => rm(dir, { recursive: true, force: true }) }
}

const using = (options, run) => async () => {
  const page = await setup(options)
  try {
    await run(page)
  } finally {
    await page.done()
  }
}

test('every open topic is in the chat list, the standing chat apart and off the board columns', using({ topics: [topic(), topic({ id: 'general', number: 3, title: 'General', notes: '' })] }, async ({ call }) => {
  const { body } = await call('/overview')
  assert.deepEqual(body.chats.map(row => [row.id, row.number, row.title]), [['the-plan', 41, 'The plan']])
  assert.equal(body.general.id, 'general')
  assert.deepEqual(body.rooms, [])
}))

test('a topic opens by id or number with its notes, its comments and no session milestones', using({ states: { [KID]: 'idle' } }, async ({ call }) => {
  for (const id of ['the-plan', '41']) {
    const { body } = await call(`/room?id=${id}`)
    assert.equal(body.room.canvas, '## Question\n\nShip now?')
    assert.equal(body.room.general, false)
    assert.deepEqual(body.comments.map(comment => comment.text), ['I say yes'])
    assert.deepEqual(body.milestones, [])
    assert.deepEqual(body.sessions.map(row => row.label), ['skeptic'])
    assert.deepEqual(body.defaultTo.map(row => [row.label, row.standing]), [['skeptic', 'finished']])
  }
}))

test('an explicit member who has not spoken is in the topic and can be mentioned', using({ topics: [topic({ participants: [KID, MAIN], comments: [] })] }, async ({ call }) => {
  const { body } = await call('/room?id=the-plan')
  assert.deepEqual(body.sessions.map(row => row.id), [KID, MAIN])
  assert.ok(body.candidates.some(candidate => candidate.token === 'all'))
}))

test('a topic nobody is around in falls back to the main session, by name and only then', using({}, async ({ call, posted }) => {
  const { body } = await call('/room?id=the-plan')
  assert.equal(body.fallback, true)
  assert.deepEqual(body.defaultTo.map(row => [row.label, row.id]), [['Kit', MAIN]])
  await call('/post', { id: 'the-plan', text: 'and now?' })
  await call('/post', { id: 'the-plan', text: '@skeptic and now?' })
  assert.deepEqual(posted.map(args => args[3]), [[MAIN], []])
}))

test('a session under an archived one counts as archived, before and after the message woke it', using({
  topics: [], archived: [OLD], open: [{ number: 7, title: 'Tap', status: 'doing', assignee: ORPHAN, participants: [ORPHAN], comments: [] }],
  deliveries: [{ token: 'old-hand', session: ORPHAN, name: 'old-hand', status: 'delivered', woke: true, detail: null }],
}, async ({ call }) => {
  const { body } = await call('/room?id=7')
  assert.deepEqual(body.skipped.map(row => [row.label, row.standing]), [['old-hand', 'archived']])
  assert.equal(body.candidates.find(candidate => candidate.token === 'old-hand').standing, 'archived')
  const sent = await call('/post', { id: '7', text: '@old-hand hello' })
  assert.deepEqual(sent.body.deliveries.map(row => [row.who.label, row.wasArchived]), [['old-hand', true]])
}))

test('the answer to a post is what the board delivered, not what was planned', using({
  states: { [KID]: 'running' },
  deliveries: [
    { token: 'skeptic', session: KID, name: 'skeptic', status: 'failed', woke: false, detail: 'not delivered (busy)' },
    { token: 'reviewer', session: null, name: 'reviewer', status: 'waiting', woke: false, detail: 'nobody holds this name yet' },
    { token: 'kit', session: null, name: 'kit', status: 'waiting', woke: false, detail: null },
  ],
}, async ({ call }) => {
  const { body } = await call('/post', { id: 'the-plan', text: 'go' })
  assert.deepEqual(body.deliveries.map(row => [row.who.label, row.status, row.detail]), [['skeptic', 'failed', 'not delivered (busy)'], ['reviewer', 'waiting', 'nobody holds this name yet']])
}))

test('a person at level mentioned sees a topic only when it mentions them', async () => {
  for (const [text, count] of [['I say yes', 0], ['@ben yes?', 1]]) {
    await using({ topics: [topic({ comments: [said(KID, text)] })], access: { ben: 'mentioned' }, person: 'ben' }, async ({ call }) => {
      assert.equal((await call('/overview')).body.chats.length, count)
      assert.equal((await call('/room?id=41')).status, count ? 200 : 404)
    })()
  }
})

test('the board is asked for deliveries, and an answer without them is unknown, not empty', async () => {
  const calls = []
  const answers = ['{"ref":"#7","deliveries":[{"token":"a","status":"queued"}]}', '{}', 'commented on #7']
  const board = createBoard({ command: ['board'], run: async argv => { calls.push(argv); return answers.shift() } })
  assert.deepEqual(await board.comment('#7', '--hi', 'owner', [MAIN]), [{ token: 'a', status: 'queued' }])
  assert.equal(await board.comment('#7', 'x', 'owner'), null)
  assert.equal(await board.comment('#7', 'x', 'owner'), null)
  assert.deepEqual(calls[0], ['board', 'comment', '--json', '--by', 'owner', '--to', MAIN, '--', '#7', '--hi'])
})

test('the main session is the newest one the person wrote in that is not archived, asked once in a while', async () => {
  const calls = []
  const warned = []
  let clock = 0
  let out = JSON.stringify([{ session: OLD }, { session: MAIN }])
  const of = createMainSession({ command: ['who-with'], archived: () => new Set([OLD]), run: async argv => { calls.push(argv); return out }, warn: message => warned.push(message), now: () => clock }).of
  assert.equal(await of('ana'), MAIN)
  assert.equal(await of('ana'), MAIN)
  assert.deepEqual(calls, [['who-with', 'ana']])
  clock = 60000
  out = 'not json'
  assert.equal(await of('ana'), null)
  assert.equal(warned.length, 1)
  assert.equal(await createMainSession({ archived: () => new Set() }).of('ana'), null)
})

test('a main session that stays unknown is warned about once, and again after it had worked', async () => {
  const warnings = []
  let time = 0
  let fails = true
  const sessions = createMainSession({
    command: ['chats'], archived: () => new Set(), warn: text => warnings.push(text), now: () => time,
    run: async () => { if (fails) throw new Error('no profile'); return '[]' },
  })
  const ask = async () => { time += 20000; return sessions.of('ana') }
  await ask(); await ask()
  assert.equal(warnings.length, 1)
  fails = false
  await ask()
  fails = true
  await ask()
  assert.equal(warnings.length, 2)
})
