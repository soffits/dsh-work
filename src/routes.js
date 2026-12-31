import { viewerOf } from './access.js'
import { liveRows } from './live.js'
import { createProjectRoutes, standingOf } from './projects.js'
import { COLUMNS, boardTime, mentions, participants, recipients, roomOf, sameSession, sessionName, shortId, unreadOf, visible } from './rooms.js'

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

export function createRoutes({ board, sessions, mainSession, marks, people, identity, settings, changes, streams, strings, core = () => undefined, workspaces = () => [] }) {
  const { access, owner, names, assistant = '', general, doneDays } = settings
  const everyone = new Set([owner, ...Object.keys(access), ...Object.keys(names)].filter(Boolean).map(id => id.toLowerCase()))
  const alias = assistant.toLowerCase()
  const nameOf = viewer => viewer.name ?? names[viewer.person] ?? viewer.person
  const isGeneral = entry => entry?.kind === 'topic' && String(entry.title).trim().toLowerCase() === general.toLowerCase()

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
    const show = entry => visible(entry, viewer)
    return { snap, open: snap.open.filter(show), topics: snap.topics.filter(show), closed: snap.closed.filter(show), chats: snap.rooms.filter(show), generalMissing: viewer.level === 'all' && !snap.topics.some(isGeneral) }
  }

  function who(ref, snap) {
    const agents = snap.agents
    const value = String(ref ?? '')
    const lower = value.toLowerCase()
    if (everyone.has(lower)) return { ref: value, kind: 'person', label: names[lower] ?? value, token: lower }
    const agent = agents.find(row => sameSession(row.session, value))
    return { ref: value, kind: 'session', label: agent?.names?.[0] ?? shortId(value), token: agent?.names?.[0] ?? shortId(value), id: agent?.session ?? null }
  }

  function named(ref, snap, described) {
    const person = who(ref, snap)
    return { ...person, label: sessionName(person, described.find(row => sameSession(row.ref, ref))) }
  }

  function standings(snap, described) {
    const known = snap.agents.map(row => row.session)
    const parents = new Map([...snap.agents.map(row => [row.session, row.parent]), ...described.map(row => [row.id, row.parent])])
    const archivedIds = sessions.archived()
    return ref => {
      const id = sessions.resolve(ref, known) ?? String(ref)
      const above = new Set()
      for (let at = id; at && !above.has(at); at = parents.get(at)) {
        if (archivedIds.has(at)) return 'archived'
        above.add(at)
      }
      return parents.get(id) && sessions.stateOf(id) !== 'running' ? 'finished' : null
    }
  }

  const planFor = ({ text, entry, snap, standing, main }) => recipients({
    text, entry, people: everyone, assistant, main,
    archived: ref => standing(ref) === 'archived',
    live: ref => sessions.stateOf(ref, snap.agents.map(row => row.session)) !== 'stored',
  })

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
    const { snap, open, topics, closed, chats, generalMissing } = await seen(viewer)
    const since = Date.now() - doneDays * DAY_MS
    const done = closed.filter(entry => boardTime(entry.closed) >= since)
    const counted = await withCounts(viewer, [...open, ...topics, ...chats], snap.zone)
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
    const rooms = counted.filter(row => open.includes(row.entry)).map(card)
    const topicRows = counted.filter(row => topics.includes(row.entry))
    const topicRooms = topicRows.filter(row => !isGeneral(row.entry)).map(card)
    const sessionRooms = shownChats.map(row => chatCard(row, snap, described, archivedIds))
    const generalRow = topicRows.find(row => isGeneral(row.entry))
    const generalRoom = generalRow ? { ...card(generalRow), general: true } : generalMissing ? { id: 'general', kind: 'topic', general: true, title: general, count: 0, unread: 0, mentioned: 0, last: null, latest: null, pending: true } : null
    const byLatest = (a, b) => String(b.latest ?? '').localeCompare(String(a.latest ?? ''))
    return json(200, {
      me: { person: viewer.person, name: nameOf(viewer), level: viewer.level },
      today: snap.today,
      columns: COLUMNS,
      rooms: [...rooms].sort(byLatest),
      chats: [...rooms, ...topicRooms, ...sessionRooms].sort(byLatest),
      done: done.map(entry => roomOf(entry, { closed: true, zone: snap.zone })).sort((a, b) => String(b.closed).localeCompare(String(a.closed))),
      general: generalRoom,
      archived: closed.length + chatRows.filter(row => archivedIds.has(row.entry.session)).length,
      workers,
      mentions: [...rooms, ...topicRooms, ...sessionRooms, ...(generalRoom ? [generalRoom] : [])].reduce((n, room) => n + room.mentioned, 0),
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
    const { snap, open, topics, closed, chats, generalMissing } = await seen(viewer)
    const all = [...open, ...topics, ...closed, ...chats]
    const found = all.find(entry => roomOf(entry).id === id) ?? all.find(entry => entry.kind === 'topic' && String(entry.number) === id)
    if (found !== undefined) return { snap, entry: found, closed: closed.includes(found) }
    if (id === 'general' && generalMissing) return { snap, entry: null, closed: false }
    throw fail(404, 'No such room, or not one you can see.')
  }

  function candidates(entry, snap, viewer, described, standing, main) {
    const out = []
    const add = row => { if (!out.some(c => c.token.toLowerCase() === row.token.toLowerCase())) out.push(row) }
    const agentRow = row => {
      const token = row.names?.[0] ?? row.short ?? shortId(row.session)
      return { token, label: token, detail: row.names?.[0] ? shortId(row.session) : undefined, kind: 'session', aliases: [shortId(row.session)], standing: standing(row.session) }
    }
    const everybody = participants(entry)
    for (const ref of everybody) {
      const w = who(ref, snap)
      const row = described.find(item => sameSession(item.ref, ref))
      if (w.kind === 'session') add({ token: w.token, label: w.label, detail: row?.title ?? undefined, state: dot(row?.state), kind: 'session', standing: standing(ref) })
    }
    if (alias && main) add({ token: alias, label: assistant, kind: 'assistant', standing: null })
    if (entry?.session) for (const row of snap.agents) if (row.parent && sameSession(row.parent, entry.session)) add(agentRow(row))
    const recent = Date.now() - RECENT_AGENT_DAYS * DAY_MS
    for (const row of snap.agents) if (boardTime(row.updated) >= recent) add(agentRow(row))
    for (const person of everyone) if (person !== viewer.person && person !== alias) add({ token: person, label: names[person] ?? person, kind: 'person' })
    if (everybody.length > 1) add({ token: 'all', label: 'all', kind: 'all' })
    return out
  }
  const dot = state => (state === 'running' ? 'ongoing' : state === 'idle' ? 'done' : 'idle')

  const room = handle(async (request, viewer) => {
    const id = new URL(request.url).searchParams.get('id') ?? ''
    const { snap, entry, closed } = await entryOf(viewer, id)
    const known = snap.agents.map(row => row.session)
    const canPost = !closed && (viewer.level === 'all' || (entry !== null && visible(entry, viewer)))
    const main = canPost ? await mainSession.of(viewer.person) : null
    const refs = participants(entry)
    const described = await sessions.describe(main && !refs.some(ref => sameSession(ref, main)) ? [...refs, main] : refs, known, { finals: true })
    const inside = described.filter(row => refs.includes(row.ref))
    const standing = standings(snap, described)
    const comments = (entry?.comments ?? []).map((comment, i) => ({
      i,
      time: comment.time,
      text: String(comment.text ?? ''),
      who: named(comment.author, snap, described),
      mine: String(comment.author).toLowerCase() === viewer.person,
      me: mentions(comment, viewer.person),
    }))
    const milestones = (entry?.kind === 'topic' ? [] : inside).flatMap(row => [
      row.createdAt && { kind: 'started', time: row.createdAt, session: row },
      row.final && { kind: 'finished', time: row.final.time, text: row.final.text, session: row },
    ].filter(Boolean)).map(m => ({ ...m, who: named(m.session.ref, snap, described) }))
    const counted = entry ? (await withCounts(viewer, [entry], snap.zone))[0] : { read: 0 }
    const isChat = entry?.kind === 'room'
    const holder = isChat ? entry.session : entry?.assignee
    const assigned = holder ? described.find(row => sameSession(row.ref, holder)) ?? null : null
    const plan = canPost && !isChat ? planFor({ text: '', entry, snap, standing, main }) : { to: isChat ? [entry.session ?? entry.name] : [], skipped: [], fallback: false }
    const target = ref => ({ ...named(ref, snap, described), standing: standing(ref) })
    return json(200, {
      room: !entry ? { id: 'general', kind: 'topic', title: general, general: true, count: 0 }
        : isChat ? { ...chatCard({ entry, room: roomOf(entry, { zone: snap.zone }), unread: 0, mentioned: 0 }, snap, described, sessions.archived()), step: null, for: null, links: [], general: false }
          : { ...roomOf(entry, { closed, zone: snap.zone }), step: entry.step ?? null, for: entry.for ?? null, links: entry.links ?? [], canvas: entry.kind === 'topic' ? String(entry.notes ?? '').trim() : '', general: isGeneral(entry) },
      assignee: assigned ? { ...named(assigned.ref, snap, described), ...assigned, dot: dot(assigned.state) } : null,
      sessions: inside.map(row => ({ ...target(row.ref), ...row, dot: dot(row.state) })),
      comments,
      milestones,
      read: counted.read,
      canPost,
      candidates: canPost ? candidates(entry, snap, viewer, described, standing, main) : [],
      defaultTo: plan.to.map(ref => (plan.fallback && assistant ? { ...target(ref), kind: 'assistant', label: assistant } : target(ref))),
      skipped: plan.skipped.map(target),
      fallback: plan.fallback,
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
      entry = snap.topics.find(isGeneral)
      if (entry === undefined) return json(500, { error: 'The standing chat could not be made.' })
    }
    const known = snap.agents.map(row => row.session)
    const main = await mainSession.of(viewer.person)
    const standing = standings(snap, await sessions.describe(participants(entry), known))
    const plan = planFor({ text, entry, snap, standing, main })
    let deliveries
    const ref = entry.kind === 'topic' ? String(entry.id) : entry.kind === 'room' ? `@${entry.session ?? entry.name}` : `#${entry.number}`
    try {
      deliveries = await board.comment(ref, text, viewer.person, plan.to.map(target => sessions.resolve(target, known) ?? target))
    } catch (error) {
      return json(502, { error: `The board did not take it: ${error.message}` })
    }
    await marks.mark(viewer.person, roomOf(entry).id, (entry.comments?.length ?? 0) + 1)
    const told = await sessions.describe((deliveries ?? []).map(row => row.session).filter(Boolean), known)
    const receipt = row => ({
      status: row.status,
      woke: row.woke === true,
      detail: row.detail ?? null,
      wasArchived: row.session ? standing(row.session) === 'archived' : false,
      who: row.session ? named(row.session, snap, told) : { ref: row.token, kind: 'session', label: row.name || row.token, id: null },
    })
    return json(200, {
      ok: true,
      people: plan.people,
      deliveries: deliveries && deliveries.filter(row => row.session || String(row.token).toLowerCase() !== alias).map(receipt),
    })
  })

  const read = handle(async (request, viewer) => {
    const value = await body(request)
    if (!Number.isInteger(value.count) || value.count < 0) return json(400, { error: 'Send id and count.' })
    const { entry } = await entryOf(viewer, value.id)
    if (entry !== null) await marks.mark(viewer.person, roomOf(entry).id, Math.min(value.count, entry.comments?.length ?? 0), value.force === true)
    return json(200, { ok: true })
  })

  const summary = handle(async (_request, viewer) => {
    const { snap, open, topics, chats } = await seen(viewer)
    const archivedIds = sessions.archived()
    const counted = (await withCounts(viewer, [...open, ...topics, ...chats], snap.zone)).filter(row => row.entry.kind !== 'room' || !archivedIds.has(row.entry.session) || row.unread > 0)
    return json(200, { mentions: counted.reduce((n, row) => n + row.mentioned, 0), unread: counted.reduce((n, row) => n + row.unread, 0), ...standingOf(core, viewer) })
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
    ...createProjectRoutes({ core, sessions, workspaces, nameOf, handle, json, body, get, post: postRoute }),
  ]
}
