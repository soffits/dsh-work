import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boardZone, mentionsIn, recipients, roomOf, unreadOf, visible } from '../src/rooms.js'
import { createSessions, finalOf, firstLine } from '../src/sessions.js'

const A = 'session-9a11fc8c-1111-2222-3333-444455556666'
const B = 'bfa822d2-0000-1111-2222-333344445555'
const MAIN = 'session-7e57a55e-0000-4000-8000-000000000001'
const people = new Set(['ana', 'ben'])
const issue = {
  number: '12', kind: 'issue', title: 'Player stuck', status: 'paused', assignee: A, participants: [A, B], next: '2026-11-18', labels: ['media'],
  created: '2026-11-17', updated: '2026-11-17 11:50 by x',
  comments: [
    { time: '2026-11-17T15:00:00-05:00', author: A, text: 'Reproduced.' },
    { time: '2026-11-17T15:05:00-05:00', author: 'ana', text: '好的，周二之前能发吗？' },
    { time: '2026-11-17T15:10:00-05:00', author: B, text: '@ana 问一下@ben, see `@x` and @scope/pkg' },
  ],
}

test('a room: column from status, latest activity, last comment', () => {
  const room = roomOf(issue)
  assert.equal(room.id, '12')
  assert.equal(room.column, 'waiting')
  assert.equal(room.count, 3)
  assert.equal(room.latest, new Date('2026-11-17T15:10:00-05:00').toISOString())
  assert.equal(roomOf({ ...issue, closed: '2026-11-16' }, { closed: true }).column, 'done')
  assert.equal(roomOf({ id: 'general', kind: 'topic', number: '3', title: 'general', comments: [] }).id, 'general')
})

test('a needs-owner room shows the points the board says it earns, only to a viewer allowed to see them', () => {
  const asked = { ...issue, status: 'needs-owner', points: 3 }
  assert.equal(roomOf(asked, { points: true }).points, 3)
  assert.equal(roomOf(asked).points, null)
  assert.equal(roomOf({ ...issue, points: 3 }, { points: true }).points, null)
  assert.equal(roomOf({ ...asked, closed: '2026-11-16' }, { closed: true, points: true }).points, null)
  assert.equal(roomOf({ ...asked, points: 0 }, { points: true }).points, null)
})

test('mentions follow the board rule', () => {
  assert.deepEqual(mentionsIn(issue.comments[2].text), ['ana', 'ben'])
})

test('unread counts skip the reader\'s own comments and count mentions of them', () => {
  assert.deepEqual(unreadOf(issue, 0, 'ana'), { unread: 2, mentioned: 1 })
  assert.deepEqual(unreadOf(issue, 2, 'ana'), { unread: 1, mentioned: 1 })
  assert.deepEqual(unreadOf(issue, 3, 'ana'), { unread: 0, mentioned: 0 })
})

const reach = (text, entry, given = {}) => recipients({ text, entry, people, assistant: 'Kit', main: MAIN, ...given })
const topic = { id: 'plan', kind: 'topic', title: 'Plan', participants: [A, B] }

test('a mention goes only where it says, through the text itself, with nobody added silently', () => {
  assert.deepEqual(reach('@bfa822d2 and @ben', issue), { to: [], people: ['ben'], skipped: [], fallback: false })
  assert.deepEqual(reach('@all done?', topic).to, [])
  assert.deepEqual(reach('@kit look', issue).to, [MAIN])
  assert.deepEqual(reach('@kit look', issue, { main: null }).to, [])
})

test('without a mention it goes to the assignee, else to the live participants, else to the main session', () => {
  assert.deepEqual(reach('ship it', issue, { live: () => true }).to, [A])
  assert.deepEqual(reach('ship it', topic, { live: ref => ref === B }), { to: [B], people: [], skipped: [], fallback: false })
  assert.deepEqual(reach('ship it', topic), { to: [MAIN], people: [], skipped: [], fallback: true })
  assert.deepEqual(reach('ship it', topic, { main: null }), { to: [], people: [], skipped: [], fallback: false })
  assert.deepEqual(reach('hello', null).to, [MAIN])
})

test('an archived assignee is passed over and named, and archived participants are not woken by default', () => {
  const archived = ref => ref === A
  assert.deepEqual(reach('ship it', issue, { archived, live: () => true }), { to: [B], people: [], skipped: [A], fallback: false })
  assert.deepEqual(reach('ship it', topic, { archived: () => true, live: () => true }).to, [MAIN])
})

test('a person at level mentioned sees only rooms that mention them', () => {
  assert.equal(visible(issue, { level: 'all', person: 'ben' }), true)
  assert.equal(visible(issue, { level: 'mentioned', person: 'ben' }), true)
  assert.equal(visible(issue, { level: 'mentioned', person: 'cy' }), false)
  assert.equal(visible(issue, { level: null, person: 'ana' }), false)
})

test('a finished session\'s last answer and when its turn ended', () => {
  const events = [
    { type: 'assistant/message', time: 1000, data: { message: { role: 'assistant', content: [{ type: 'text', text: 'working' }] } } },
    { type: 'assistant/message', time: 2000, data: { message: { role: 'assistant', content: [{ type: 'text', text: '\n## Done: 0.5.1 is out\nmore' }] } } },
    { type: 'assistant/message', time: 2100, data: { message: { role: 'assistant', content: [{ type: 'tool_use' }] } } },
    { type: 'turn/end', time: 2200, data: {} },
  ]
  assert.deepEqual(finalOf(events), { time: new Date(2200).toISOString(), text: 'Done: 0.5.1 is out' })
  assert.equal(finalOf([]), null)
  assert.equal(firstLine({ content: [] }), '')
})

test('a session is read through one observation, released after, without a full read', async () => {
  const events = [
    { type: 'session/title', seq: 0, time: 0, data: { title: 'Old' } },
    { type: 'assistant/message', time: 1, data: { message: { content: [{ type: 'text', text: 'Done.' }] } } },
    { type: 'turn/end', time: 2 },
    { type: 'session/title', seq: 3, time: 3, data: { title: 'Player fix' } },
  ]
  let released = 0
  let options = null
  const sessionQuery = {
    readSession: () => { throw new Error('reads the whole log') },
    readTitleSnapshot: () => { throw new Error('lists every stored session') },
    observeSession: async (id, given) => { options = given; return { header: { createdAt: 5, parentSession: 'p' }, events, [Symbol.dispose]: () => { released += 1 } } },
  }
  const sessions = createSessions(() => ({ sessionQuery, agents: new Map() }))
  const [row] = await sessions.describe(['abc'], [], { finals: true })
  assert.equal(row.title, 'Player fix')
  assert.equal(row.createdAt, new Date(5).toISOString())
  assert.equal(row.parent, 'p')
  assert.equal(row.final.text, 'Done.')
  assert.equal(row.final.time, new Date(2).toISOString())
  assert.deepEqual(options, { projectionMode: 'none' })
  assert.equal(released, 1)
  const [plain] = await sessions.describe(['abc'])
  assert.equal(plain.final, null)
  const broken = createSessions(() => ({ sessionQuery: { observeSession: async () => { throw new Error('unknown') } }, agents: new Map() }))
  assert.equal((await broken.describe(['x'], [], { finals: true }))[0].title, null)
})

test('a board stamp without a zone takes the zone of the entry\'s comments, so it never lands in the future', () => {
  const stamped = { ...issue, updated: '2026-11-17 15:12 by x', comments: [{ time: '2026-11-17T15:10:00+08:00', author: A, text: 'ok' }] }
  assert.equal(roomOf(stamped).latest, new Date('2026-11-17T15:12:00+08:00').toISOString())
  assert.equal(roomOf({ ...stamped, comments: [] }).latest, new Date(Date.parse('2026-11-17T15:12')).toISOString())
})

test('an entry with no comments takes the zone of the newest comment on the board', () => {
  const quiet = { ...issue, created: '2026-11-17', updated: '2026-11-17 15:12 by x', comments: [] }
  const entries = [
    { comments: [{ time: '2026-11-16T09:00:00-05:00', author: A, text: 'old' }] },
    { comments: [{ time: '2026-11-17T15:10:00+08:00', author: A, text: 'new' }, { time: '2026-11-17 15:11', author: A, text: 'no zone' }] },
  ]
  assert.equal(boardZone(entries), '+08:00')
  assert.equal(boardZone([quiet]), '')
  assert.equal(roomOf(quiet, { zone: boardZone(entries) }).latest, new Date('2026-11-17T15:12:00+08:00').toISOString())
})
