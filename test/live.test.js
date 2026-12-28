import { test } from 'node:test'
import assert from 'node:assert/strict'
import { liveRows } from '../src/live.js'
import { createChanges } from '../src/changes.js'
import { createSessions, displayTitle } from '../src/sessions.js'

const MAIN = 'session-aaaaaaaa-0000-4000-8000-000000000001'
const HELPER = 'session-bbbbbbbb-0000-4000-8000-000000000002'
const LOOSE = 'session-cccccccc-0000-4000-8000-000000000003'
const names = { [MAIN]: 'Kit', [HELPER]: 'helper', [LOOSE]: 'cccccccc' }
const who = ref => ({ ref, kind: 'session', label: names[ref] ?? ref })

test('live rows: a session holding issues shows them, a child holding none is flagged, a main session is not', () => {
  const rows = liveRows({
    sessions: [
      { id: LOOSE, title: 'Check the logs', parent: MAIN },
      { id: HELPER, title: 'Fix the player', parent: MAIN },
      { id: MAIN, title: null, parent: null },
    ],
    open: [
      { number: '14', title: 'Second', assignee: 'bbbbbbbb' },
      { number: '9', title: 'First', assignee: HELPER },
      { number: '3', title: 'Not held', assignee: null },
    ],
    who,
  })
  assert.deepEqual(rows.map(row => [row.id, row.title, row.orphan]), [
    [HELPER, 'Fix the player', false],
    [MAIN, 'Kit', false],
    [LOOSE, 'Check the logs', true],
  ])
  assert.deepEqual(rows[0].issues, [{ number: 9, title: 'First' }, { number: 14, title: 'Second' }])
  assert.equal(rows[1].child, false)
  assert.equal(rows[2].child, true)
})

test('a child without a claimed name shows its agent name, and same-titled children are told apart by their parent', () => {
  const kids = ['dddddddd-0000-4000-8000-000000000004', 'eeeeeeee-0000-4000-8000-000000000005']
  const rows = liveRows({
    sessions: [
      { id: kids[0], name: 'checker', title: 'Check the logs', parent: MAIN },
      { id: kids[1], name: null, title: 'Check the logs', parent: HELPER },
      { id: LOOSE, name: 'runner', title: null, parent: MAIN },
    ],
    parents: [{ id: MAIN, title: 'Weekly review' }, { id: HELPER, title: null }],
    open: [],
    who: ref => ({ ref, kind: 'session', label: names[ref] ?? ref.slice(0, 8) }),
  })
  assert.deepEqual(rows.map(row => [row.label, row.title, row.parent, row.ambiguous]), [
    ['checker', 'Check the logs', 'Weekly review', true],
    ['Check the logs', 'Check the logs', 'helper', true],
    ['runner', 'runner', 'Weekly review', false],
  ])
})

test('a child is titled by the description it was started with, unless a person renamed it', () => {
  const child = { origin: 'subagent' }
  const started = { type: 'subagent/descriptor', data: { version: 3, label: 'Fix the player' } }
  const titled = (title, kind) => ({ type: 'session/title', data: { title, source: { kind } } })
  assert.equal(displayTitle(child, [started]), 'Fix the player')
  assert.equal(displayTitle(child, [started, titled('go on', 'fallback')]), 'Fix the player')
  assert.equal(displayTitle(child, [started, titled('Player, again', 'user')]), 'Player, again')
  assert.equal(displayTitle(child, [titled('First line of the brief', 'fallback')]), 'First line of the brief')
  assert.equal(displayTitle({}, [started, titled('A side chat', 'fallback')]), 'A side chat')
  assert.equal(displayTitle(child, []), null)
})

test('a live child carries its agent name; a root, an unnamed child and an older DSH do not', async () => {
  const live = { kid: { self: 'checker', parent: 'lead' }, root: { self: 'lead' }, old: { self: 'old', parent: 'lead' } }
  const agents = new Map(Object.keys(live).map(id => [id, { id, status: 'running' }]))
  const subagents = { namesOf: agent => live[agent.id] }
  const read = async services => (await createSessions(() => services).describe(['kid', 'root', 'old', 'gone'])).map(row => row.name)
  assert.deepEqual(await read({ agents, subagents }), ['checker', null, null, null])
  assert.deepEqual(await read({ agents }), [null, null, null, null])
  assert.deepEqual(await read({ agents, subagents: { namesOf: () => { throw new Error('gone') } } }), [null, null, null, null])
})

test('a stored session is read once per revision, a live one every time, and a failed read is tried again', async () => {
  let reads = 0
  let revision = 'r1'
  let broken = false
  const agents = new Map()
  const sessions = createSessions(() => ({
    agents,
    sessionPersistence: { stat: async () => ({ revision }) },
    sessionQuery: { observeSession: async () => {
      reads += 1
      if (broken) throw new Error('unreadable')
      return { header: {}, events: [{ type: 'session/title', data: { title: `Read ${reads}` } }] }
    } },
  }))
  const title = async () => (await sessions.describe(['kid']))[0].title
  assert.deepEqual(await Promise.all([title(), title()]), ['Read 1', 'Read 1'])
  assert.equal(await title(), 'Read 1')
  revision = 'r2'
  assert.equal(await title(), 'Read 2')
  agents.set('kid', { id: 'kid', status: 'idle' })
  assert.deepEqual([await title(), await title()], ['Read 3', 'Read 4'])
  agents.clear()
  revision = 'r3'
  broken = true
  assert.equal(await title(), null)
  broken = false
  assert.equal(await title(), 'Read 6')
})

test('running sessions are the live agents with a turn open, children included', () => {
  const agents = { list: () => [{ id: 'a', status: 'running' }, { id: 'b', status: 'idle' }, { id: 'c', status: 'running' }] }
  assert.deepEqual(createSessions(() => ({ agents })).running(), ['a', 'c'])
  assert.deepEqual(createSessions(() => ({})).running(), [])
})

test('an announced change reaches every listener once, bursts merged, and nothing runs without listeners', async () => {
  const changes = createChanges({ boardSignature: async () => 'same', marksPath: () => '/nonexistent', intervalMs: 3600000, mergeMs: 5 })
  changes.announce('live')
  await new Promise(resolve => setTimeout(resolve, 20))
  const heard = []
  const stopA = changes.listen('ana', what => heard.push(['a', what]))
  const stopB = changes.listen('ben', what => heard.push(['b', what]))
  await new Promise(resolve => setTimeout(resolve, 20))
  heard.length = 0
  changes.announce('live')
  changes.announce('live')
  changes.announce('live')
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.deepEqual(heard, [['a', 'live'], ['b', 'live']])
  stopA()
  stopB()
  changes.stop()
})
