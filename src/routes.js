import { viewerOf } from './access.js'
import { liveRows } from './live.js'
import { COLUMNS, boardTime, members, mentions, mentionsIn, recipients, roomOf, sameSession, sessionName, shortId, unreadOf, visible } from './rooms.js'

export const PREFIX = '/api/work'
const MAX_BODY = 32 * 1024
const MAX_TEXT = 8000
const ROOM_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/
const DAY_MS = 86400000
const RECENT_AGENT_DAYS = 3

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }
const json = (status, body, extra = {}) => new Response(JSON.stringify(body), { status, headers: { ...HEADERS, ...extra } })
const fail = (status, message) => Object.assign(new Error(message), { status })

async function body(request) {
  const text = await request.text()
  if (text.length > MAX_BODY) throw fail(413, 'Request too large.')
  try {
    const value = JSON.parse(text || '{}')
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('not an object')
    return value
  } catch {
    throw fail(400, 'Send a JSON object.')
  }
}

export function createRoutes({ board, sessions, marks, people, identity, settings, changes, streams, strings }) {
  const { access, owner, names, assistant, general, doneDays } = settings
  const everyone = new Set([owner, ...Object.keys(access), ...Object.keys(names)].filter(Boolean).map(id => id.toLowerCase()))
  const assistantIn = snap => {
    const ref = assistant.ref
    if (!ref) return { token: '', id: null }
    const holder = snap.agents.find(row => (row.names ?? []).some(name => name.toLowerCase() === ref.toLowerCase()))
    return { token: ref, id: holder?.session ?? (/^(session-)?[0-9a-f]{8}-/i.test(ref) ? ref : null) }
  }
  const isAssistant = (ref, snap) => {
    const a = assistantIn(snap)
    return a.token !== '' && (String(ref).toLowerCase() === a.token.toLowerCase() || (a.id !== null && sameSession(ref, a.id)))
  }

  const handle = fn => async request => {
    try {
      const viewer = await viewerOf(people, identity(), access, owner)
      if (viewer.unavailable) return json(503, { error: 'This page needs a sign-in plugin that provides requestIdentity, and none is running.' })
      if (viewer.level === null) return json(403, { error: 'You have no access to the work board here.' })
      return await fn(request, viewer)
    } catch (error) {
      return json(error.status ?? 500, { error: error.status ? error.message : 'Something went wrong.' })
    }
  }

  async function seen(viewer) {
    const snap = await board.snapshot()
    const topic = snap.topics.find(entry => String(entry.title).trim().toLowerCase() === general.toLowerCase()) ?? null
    const show = entry => visible(entry, viewer)
    return { snap, open: snap.open.filter(show), topic: topic && show(topic) ? topic : null, closed: snap.closed.filter(show), chats: snap.rooms.filter(show), generalVisible: viewer.level === 'all' || topic !== null && show(topic) }
  }

  function who(ref, snap) {
    const agents = snap.agents
    const value = String(ref ?? '')
    const lower = value.toLowerCase()
    if (everyone.has(lower)) return { ref: value, kind: 'person', label: names[lower] ?? value, token: lower }
    if (isAssistant(value, snap)) return { ref: value, kind: 'assistant', label: assistant.name || assistant.ref, token: assistant.ref, id: assistantIn(snap).id }
    const agent = agents.find(row => sameSession(row.session, value))
    return { ref: value, kind: 'session', label: agent?.names?.[0] ?? shortId(value), token: agent?.names?.[0] ?? shortId(value), id: agent?.session ?? null }
  }

  function named(ref, snap, described) {
    const person = who(ref, snap)
    return { ...person, label: sessionName(person, described.find(row => sameSession(row.ref, ref))) }
  }

  const unnamedAuthors = (rows, snap) => rows
    .map(row => row.room.last?.author)
    .filter(ref => ref && who(ref, snap).kind === 'session' && who(ref, snap).label === shortId(ref))

  async function withCounts(viewer, entries, zone) {
    const current = Object.fromEntries(entries.map(entry => {
      const room = roomOf(entry)
      return [room.id, { count: room.count, first: entry.comments?.[0]?.time ?? entry.created ?? null }]
    }))
    const read = await marks.counts(viewer.person, current)
    return entries.map(entry => {
      const room = roomOf(entry, { points: viewer.level === 'all', zone })
      return { entry, room, read: read[room.id] ?? 0, ...unreadOf(entry, read[room.id] ?? 0, viewer.person) }
    })
  }

  function chatCard(row, snap, described, archivedIds) {
    const { entry, room, unread, mentioned } = row
    const owner = entry.session ? who(entry.session, snap) : null
    const info = entry.session ? described.find(item => sameSession(item.ref, entry.session)) : null
    const claimed = owner && owner.label !== shortId(entry.session) ? owner.label : null
    const title = entry.session ? [claimed, info?.title].filter(Boolean).join(' · ') || shortId(entry.session) : String(entry.name ?? room.title)
    return {
      ...room,
      title,
      unread,
      mentioned,
      archived: entry.session ? archivedIds.has(entry.session) : false,
      state: info?.state ?? null,
      last: room.last ? { ...room.last, who: named(room.last.author, snap, described) } : null,
    }
  }

  const overview = handle(async (_request, viewer) => {
    const { snap, open, topic, closed, chats, generalVisible } = await seen(viewer)
    const since = Date.now() - doneDays * DAY_MS
    const done = closed.filter(entry => boardTime(entry.closed) >= since)
    const counted = await withCounts(viewer, [...open, ...(topic ? [topic] : []), ...chats], snap.zone)
    const archivedIds = sessions.archived()
    const chatRows = counted.filter(row => row.entry.kind === 'room')
    const shownChats = chatRows.filter(row => !archivedIds.has(row.entry.session) || row.unread > 0)
    const known = snap.agents.map(row => row.session)
    const assignees = [...new Set(open.map(entry => entry.assignee).filter(Boolean))]
    const described = await sessions.describe([...new Set([...assignees, ...shownChats.map(row => row.entry.session).filter(Boolean), ...unnamedAuthors([...counted.filter(row => row.entry.kind !== 'room'), ...shownChats], snap)])], known)
    const workers = Object.fromEntries(described.filter(row => assignees.includes(row.ref)).map(row => [row.ref, { ...named(row.ref, snap, described), state: row.state, title: row.title, id: row.id }]))
    const card = ({ entry, room, unread, mentioned }) => ({
      ...room,
      unread,
      mentioned,
      last: room.last ? { ...room.last, who: named(room.last.author, snap, described) } : null,
    })
    const rooms = counted.filter(row => row.entry !== topic && row.entry.kind !== 'room').map(card)
    const sessionRooms = shownChats.map(row => chatCard(row, snap, described, archivedIds))
    const generalRoom = topic ? card(counted.find(row => row.entry === topic)) : generalVisible ? { id: 'general', kind: 'topic', title: general, count: 0, unread: 0, mentioned: 0, last: null, latest: null, pending: true } : null
    const byLatest = (a, b) => String(b.latest ?? '').localeCompare(String(a.latest ?? ''))
    return json(200, {
      me: { person: viewer.person, name: viewer.name ?? names[viewer.person] ?? viewer.person, level: viewer.level },
      today: snap.today,
      columns: COLUMNS,
      rooms: [...rooms].sort(byLatest),
      chats: [...rooms, ...sessionRooms].sort(byLatest),
      done: done.map(entry => roomOf(entry, { closed: true, zone: snap.zone })).sort((a, b) => String(b.closed).localeCompare(String(a.closed))),
      general: generalRoom,
      archived: closed.length + chatRows.filter(row => archivedIds.has(row.entry.session)).length,
      workers,
      mentions: [...rooms, ...sessionRooms, ...(generalRoom ? [generalRoom] : [])].reduce((n, room) => n + room.mentioned, 0),
      assistant: assistant.name || null,
    })
  })

  const live = handle(async (_request, viewer) => {
    if (viewer.level !== 'all') return json(200, { sessions: [] })
    const { snap, open } = await seen(viewer)
    const described = await sessions.describe(sessions.running(), snap.agents.map(row => row.session))
    const running = new Set(described.map(row => row.id))
    const above = [...new Set(described.map(row => row.parent).filter(id => id && !running.has(id)))]
    const parents = [...described, ...await sessions.describe(above, above)]
    return json(200, { sessions: liveRows({ sessions: described, parents, open, who: ref => who(ref, snap) }) })
  })

  const archived = handle(async (_request, viewer) => {
    const { snap, closed, chats } = await seen(viewer)
    const archivedIds = sessions.archived()
    const gone = chats.filter(entry => archivedIds.has(entry.session))
    const counted = await withCounts(viewer, gone, snap.zone)
    const described = await sessions.describe([...new Set([...gone.map(entry => entry.session), ...unnamedAuthors(counted, snap)])], snap.agents.map(row => row.session))
    const closedRooms = closed.map(entry => roomOf(entry, { closed: true, zone: snap.zone })).sort((a, b) => String(b.closed).localeCompare(String(a.closed)))
    const chatRooms = counted.map(row => chatCard(row, snap, described, archivedIds)).sort((a, b) => String(b.latest ?? '').localeCompare(String(a.latest ?? '')))
    return json(200, { rooms: [...chatRooms, ...closedRooms] })
  })

  async function entryOf(viewer, id) {
    if (typeof id !== 'string' || !ROOM_ID.test(id)) throw fail(400, 'No such room.')
    const { snap, open, topic, closed, chats, generalVisible } = await seen(viewer)
    const found = [...open, ...(topic ? [topic] : []), ...closed, ...chats].find(entry => roomOf(entry).id === id)
    if (found !== undefined) return { snap, entry: found, closed: closed.includes(found), isGeneral: found === topic }
    if (id === 'general' && topic === null && generalVisible) return { snap, entry: null, closed: false, isGeneral: true }
    throw fail(404, 'No such room, or not one you can see.')
  }

  function candidates(entry, snap, viewer, described) {
    const out = []
    const add = row => { if (!out.some(c => c.token.toLowerCase() === row.token.toLowerCase())) out.push(row) }
    const state = ref => described.find(row => sameSession(row.ref, ref))?.state
    for (const ref of entry ? members(entry, everyone) : []) {
      const w = who(ref, snap)
      if (w.kind === 'session') add({ token: w.token, label: w.label, detail: described.find(row => sameSession(row.ref, ref))?.title ?? undefined, state: dot(state(ref)), kind: 'session' })
    }
    if (assistant.ref) add({ token: assistant.ref, label: assistant.name || assistant.ref, kind: 'assistant', aliases: [assistant.name].filter(Boolean) })
    for (const row of entry?.session ? snap.agents.filter(item => item.parent && sameSession(item.parent, entry.session)) : []) {
      const token = row.names?.[0] ?? row.short ?? shortId(row.session)
      add({ token, label: token, detail: row.names?.[0] ? shortId(row.session) : undefined, kind: 'session', aliases: [shortId(row.session)] })
    }
    const recent = Date.now() - RECENT_AGENT_DAYS * DAY_MS
    for (const row of snap.agents) {
      if (!(boardTime(row.updated) >= recent) || isAssistant(row.session, snap)) continue
      add({ token: row.names?.[0] ?? row.short ?? shortId(row.session), label: row.names?.[0] ?? row.short ?? shortId(row.session), detail: row.names?.[0] ? shortId(row.session) : undefined, kind: 'session', aliases: [shortId(row.session)] })
    }
    for (const person of everyone) if (person !== viewer.person) add({ token: person, label: names[person] ?? person, kind: 'person' })
    if (entry && members(entry, everyone).length > 1) add({ token: 'all', label: 'all', kind: 'all' })
    return out
  }
  const dot = state => (state === 'running' ? 'ongoing' : state === 'idle' ? 'done' : 'idle')

  const room = handle(async (request, viewer) => {
    const id = new URL(request.url).searchParams.get('id') ?? ''
    const { snap, entry, closed, isGeneral } = await entryOf(viewer, id)
    const known = snap.agents.map(row => row.session)
    const sessionRefs = entry ? members(entry, everyone) : []
    const described = await sessions.describe(sessionRefs, known, { finals: true })
    const comments = (entry?.comments ?? []).map((comment, i) => ({
      i,
      time: comment.time,
      text: String(comment.text ?? ''),
      who: named(comment.author, snap, described),
      mine: String(comment.author).toLowerCase() === viewer.person,
      me: mentions(comment, viewer.person),
    }))
    const milestones = described.flatMap(row => [
      row.createdAt && { kind: 'started', time: row.createdAt, session: row },
      row.final && { kind: 'finished', time: row.final.time, text: row.final.text, session: row },
    ].filter(Boolean)).map(m => ({ ...m, who: named(m.session.ref, snap, described) }))
    const counted = entry ? (await withCounts(viewer, [entry], snap.zone))[0] : { read: 0 }
    const isChat = entry?.kind === 'room'
    const holder = isChat ? entry.session : entry?.assignee
    const assigned = holder ? described.find(row => sameSession(row.ref, holder)) ?? null : null
    const live = new Set(described.filter(row => row.state !== 'stored').map(row => row.ref))
    const defaults = entry ? recipients({ text: '', entry, people: everyone, live: ref => live.has(ref), assistant: assistantIn(snap).id ?? assistant.ref }) : { reach: assistant.ref ? [assistant.ref] : [] }
    const canPost = !closed && (viewer.level === 'all' || (entry !== null && visible(entry, viewer)))
    return json(200, {
      room: !entry ? { id: 'general', kind: 'topic', title: general, general: true, count: 0 }
        : isChat ? { ...chatCard({ entry, room: roomOf(entry, { zone: snap.zone }), unread: 0, mentioned: 0 }, snap, described, sessions.archived()), step: null, for: null, links: [], general: false }
          : { ...roomOf(entry, { closed, zone: snap.zone }), step: entry.step ?? null, for: entry.for ?? null, links: entry.links ?? [], general: isGeneral },
      assignee: assigned ? { ...named(assigned.ref, snap, described), ...assigned, dot: dot(assigned.state) } : null,
      sessions: described.map(row => ({ ...named(row.ref, snap, described), ...row, dot: dot(row.state) })),
      comments,
      milestones,
      read: counted.read,
      canPost,
      candidates: canPost ? candidates(entry, snap, viewer, described) : [],
      defaultTo: defaults.reach.map(ref => named(ref, snap, described)),
    })
  })

  const post = handle(async (request, viewer) => {
    const value = await body(request)
    const text = typeof value.text === 'string' ? value.text.trim() : ''
    if (text === '') return json(400, { error: 'An empty message says nothing.' })
    if (text.length > MAX_TEXT) return json(413, { error: `Keep it under ${MAX_TEXT} characters.` })
    let { snap, entry, closed } = await entryOf(viewer, value.id)
    if (closed) return json(409, { error: 'This issue is closed; its chat is read-only.' })
    if (viewer.level !== 'all' && !(entry !== null && visible(entry, viewer))) return json(403, { error: 'You can read this chat but not write in it.' })
    if (entry === null) {
      await board.topic(general, viewer.person)
      snap = await board.snapshot()
      entry = snap.topics.find(row => String(row.title).trim().toLowerCase() === general.toLowerCase())
      if (entry === undefined) return json(500, { error: 'The standing chat could not be made.' })
    }
    const known = snap.agents.map(row => row.session)
    const live = ref => sessions.live(ref, known)
    const plan = recipients({ text, entry, people: everyone, live, assistant: assistantIn(snap).id ?? assistant.ref })
    const ref = entry.kind === 'topic' ? String(entry.id) : entry.kind === 'room' ? `@${entry.session ?? entry.name}` : `#${entry.number}`
    try {
      await board.comment(ref, text, viewer.person, plan.extra.map(target => (sessions.resolve(target, known) ?? target)))
    } catch (error) {
      return json(502, { error: `The board did not take it: ${error.message}` })
    }
    await marks.mark(viewer.person, roomOf(entry).id, (entry.comments?.length ?? 0) + 1)
    return json(200, { ok: true, to: plan.reach.map(target => who(target, snap)), people: plan.people, mentions: mentionsIn(text) })
  })

  const read = handle(async (request, viewer) => {
    const value = await body(request)
    if (!Number.isInteger(value.count) || value.count < 0) return json(400, { error: 'Send id and count.' })
    const { entry } = await entryOf(viewer, value.id)
    if (entry !== null) await marks.mark(viewer.person, roomOf(entry).id, Math.min(value.count, entry.comments?.length ?? 0), value.force === true)
    return json(200, { ok: true })
  })

  const summary = handle(async (_request, viewer) => {
    const { snap, open, topic, chats } = await seen(viewer)
    const archivedIds = sessions.archived()
    const counted = (await withCounts(viewer, [...open, ...(topic ? [topic] : []), ...chats], snap.zone)).filter(row => row.entry.kind !== 'room' || !archivedIds.has(row.entry.session) || row.unread > 0)
    return json(200, { mentions: counted.reduce((n, row) => n + row.mentioned, 0), unread: counted.reduce((n, row) => n + row.unread, 0) })
  })

  const events = handle(async (request, viewer) =>
    streams.respond(request, ({ send }) => changes.listen(viewer.person, what => send({ type: 'change', what, at: new Date().toISOString() }))))

  const words = async () => json(200, { tables: await strings() }, { 'cache-control': 'private, no-cache' })

  const get = (path, fetch) => ({ path: `${PREFIX}${path}`, methods: ['GET'], requestBody: 'buffered', fetch })
  const postRoute = (path, fetch) => ({ path: `${PREFIX}${path}`, methods: ['POST'], requestBody: 'buffered', fetch })
  return [
    get('/overview', overview),
    get('/live', live),
    get('/archived', archived),
    get('/room', room),
    postRoute('/post', post),
    postRoute('/read', read),
    get('/summary', summary),
    get('/events', events),
    get('/strings', words),
  ]
}
