import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createMarks } from '../src/marks.js'
import { PREFIX, createRoutes } from '../src/routes.js'
import { recipients, roomOf, visible } from '../src/rooms.js'

const INBOX = 'session-aaaaaaaa-0000-4000-8000-000000000001'
const JOB = 'session-bbbbbbbb-0000-4000-8000-000000000002'
const KID = 'session-cccccccc-0000-4000-8000-000000000003'
const OTHER = 'session-dddddddd-0000-4000-8000-000000000004'

const room = (session, comments) => ({ id: session, kind: 'room', session, title: session.slice(8, 16), created: '2026-12-01T09:00:00-05:00', comments })
const said = (time, author, text) => ({ time, author, text })

async function setup({ archived = [], rooms, open = [] } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'work-rooms-'))
  const posted = []
  const titles = { [INBOX]: 'Fix the inbox', [JOB]: 'Nightly check' }
  const snap = {
    today: '2026-12-09',
    open,
    topics: [],
    closed: [],
    agents: [
      { session: INBOX, names: ['inbox-ui'], updated: '2026-12-09T08:00:00-05:00' },
      { session: KID, names: ['inbox-helper'], parent: INBOX, updated: '2026-12-01T08:00:00-05:00' },
      { session: JOB, names: [], updated: '2026-12-08T08:00:00-05:00' },
    ],
    rooms: rooms ?? [
      room(INBOX, [said('2026-12-08T10:00:00-05:00', OTHER, 'which port?'), said('2026-12-08T10:05:00-05:00', INBOX, '@owner 8080')]),
      room(JOB, [said('2026-12-08T09:00:00-05:00', OTHER, 'did it run?')]),
    ],
  }
  const routes = createRoutes({
    board: { snapshot: async () => snap, comment: async (...args) => { posted.push(args) }, topic: async () => {} },
    sessions: {
      archived: () => new Set(archived),
      describe: async refs => refs.map(ref => ({ ref, id: ref, title: titles[ref] ?? null, state: 'stored', createdAt: null, parent: null, final: null })),
      live: () => false,
      resolve: (ref, known) => known.find(id => id === ref) ?? null,
      running: () => [],
    },
    marks: createMarks(dir),
    people: { enabled: false },
    identity: () => undefined,
    changes: {},
    streams: {},
    strings: async () => ({}),
    settings: { access: {}, owner: 'owner', names: {}, assistant: { ref: '', name: '' }, general: 'general', doneDays: 7 },
  })
  const call = async (path, init) => {
    const route = routes.find(item => item.path === `${PREFIX}${path.split('?')[0]}`)
    const response = await route.fetch(new Request(`http://host${PREFIX}${path}`, init))
    return { status: response.status, body: await response.json() }
  }
  return { call, posted, snap, cleanup: () => rm(dir, { recursive: true, force: true }) }
}

test('a session room is titled by the claimed name and the session title, newest first', async () => {
  const { call, cleanup } = await setup()
  try {
    const { body } = await call('/overview')
    assert.deepEqual(body.chats.map(row => [row.id, row.title, row.kind]), [
      [INBOX, 'inbox-ui · Fix the inbox', 'room'],
      [JOB, 'Nightly check', 'room'],
    ])
    assert.deepEqual(body.rooms, [])
  } finally {
    await cleanup()
  }
})

const issue = (number, status, time) => ({ number, title: `Issue ${number}`, status, created: time, updated: time, comments: [said(time, OTHER, `about ${number}`)] })

test('the last message names an author without a board name by its session title, in the list and in the archive', async () => {
  const last = said('2026-12-08T11:00:00-05:00', JOB, 'it ran')
  for (const archived of [[], [INBOX]]) {
    const { call, cleanup } = await setup({ archived, rooms: [room(INBOX, [last])] })
    try {
      const { body } = await call(archived.length ? '/archived' : '/overview')
      const row = (body.chats ?? body.rooms).find(item => item.id === INBOX)
      assert.equal(row.last.who.label, 'Nightly check')
    } finally {
      await cleanup()
    }
  }
})

test('issue chats and session rooms share one list, newest message first', async () => {
  const open = [issue(7, 'doing', '2026-12-08T09:30:00-05:00'), issue(8, 'waiting', '2026-12-07T09:00:00-05:00'), issue(9, 'needs-owner', '2026-12-08T11:00:00-05:00')]
  const { call, cleanup } = await setup({ open })
  try {
    const { body } = await call('/overview')
    assert.deepEqual(body.chats.map(row => [row.id, row.kind]), [
      ['9', 'issue'],
      [INBOX, 'room'],
      ['7', 'issue'],
      [JOB, 'room'],
      ['8', 'issue'],
    ])
    assert.deepEqual(body.rooms.map(row => row.id), ['9', '7', '8'])
  } finally {
    await cleanup()
  }
})

test('the room of an archived session leaves the list, stays in the archive, and returns when unread', async () => {
  const { call, snap, cleanup } = await setup({ archived: [JOB] })
  try {
    let { body } = await call('/overview')
    assert.deepEqual(body.chats.map(row => row.id), [INBOX])
    assert.equal(body.archived, 1)
    const archive = (await call('/archived')).body.rooms
    assert.deepEqual(archive.map(row => [row.id, row.archived]), [[JOB, true]])
    snap.rooms[1].comments.push(said('2099-01-01T00:00:00Z', OTHER, 'one more thing'))
    body = (await call('/overview')).body
    assert.deepEqual(body.chats.map(row => row.id).sort(), [INBOX, JOB].sort())
    assert.equal(body.chats.find(row => row.id === JOB).archived, true)
  } finally {
    await cleanup()
  }
})

test('opening a room shows its thread, defaults to its session and offers its subagents', async () => {
  const { call, cleanup } = await setup({ archived: [INBOX] })
  try {
    const { body } = await call(`/room?id=${INBOX}`)
    assert.equal(body.room.kind, 'room')
    assert.equal(body.room.title, 'inbox-ui · Fix the inbox')
    assert.equal(body.room.archived, true)
    assert.deepEqual(body.comments.map(comment => comment.text), ['which port?', '@owner 8080'])
    assert.deepEqual(body.defaultTo.map(target => target.label), ['inbox-ui'])
    assert.equal(body.canPost, true)
    const tokens = body.candidates.map(candidate => candidate.token)
    assert.ok(tokens.includes('inbox-ui') && tokens.includes('inbox-helper'))
  } finally {
    await cleanup()
  }
})

test('writing in a room is a message to that session\'s room on the board', async () => {
  const { call, posted, cleanup } = await setup()
  try {
    const answer = await call('/post', { method: 'POST', body: JSON.stringify({ id: INBOX, text: 'use 9090 instead' }) })
    assert.equal(answer.status, 200)
    assert.deepEqual(posted, [[`@${INBOX}`, 'use 9090 instead', 'owner', []]])
    assert.deepEqual(answer.body.to.map(target => target.label), ['inbox-ui'])
    posted.length = 0
    await call('/post', { method: 'POST', body: JSON.stringify({ id: INBOX, text: '@inbox-helper take this one' }) })
    assert.deepEqual(posted, [[`@${INBOX}`, '@inbox-helper take this one', 'owner', []]])
  } finally {
    await cleanup()
  }
})

test('a name nobody holds yet is a room titled by that name', async () => {
  const pending = { id: 'pending-0123456789', kind: 'room', name: 'reviewer', title: 'reviewer', created: '2026-12-09T09:00:00-05:00', comments: [said('2026-12-09T09:00:00-05:00', OTHER, 'please look')] }
  const { call, posted, cleanup } = await setup({ rooms: [pending] })
  try {
    const { body } = await call('/overview')
    assert.deepEqual(body.chats.map(row => [row.id, row.title]), [['pending-0123456789', 'reviewer']])
    await call('/post', { method: 'POST', body: JSON.stringify({ id: 'pending-0123456789', text: 'any news?' }) })
    assert.deepEqual(posted, [['@reviewer', 'any news?', 'owner', []]])
  } finally {
    await cleanup()
  }
})

test('room recipients: the session, whoever is mentioned besides, everyone on @all', () => {
  const entry = room(INBOX, [said('2026-12-08T10:00:00-05:00', OTHER, 'hi')])
  const people = new Set(['ana'])
  assert.deepEqual(recipients({ text: 'hello', entry, people }).reach, [INBOX])
  assert.deepEqual(recipients({ text: '@helper and @ana', entry, people }), { reach: [INBOX, 'helper'], extra: [], people: ['ana'] })
  assert.deepEqual(recipients({ text: '@all', entry, people }).reach, [INBOX, OTHER])
  assert.equal(roomOf(entry).kind, 'room')
  assert.equal(roomOf(entry).column, null)
  assert.equal(roomOf(entry).id, INBOX)
  assert.equal(visible(entry, { level: 'mentioned', person: 'ana' }), false)
})
