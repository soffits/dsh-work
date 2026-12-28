export const COLUMNS = Object.freeze(['needs-owner', 'doing', 'waiting', 'done'])
const COLUMN_OF = { 'needs-owner': 'needs-owner', doing: 'doing', waiting: 'waiting', paused: 'waiting' }

export const MENTION = /(?<![A-Za-z0-9_.@])@([\p{L}\p{N}](?:[\p{L}\p{N}._-]*[\p{L}\p{N}])?)(?![\p{L}\p{N}_/])/gu
const NOT_SPOKEN = /```[\s\S]*?```|`[^`\n]*`|\b[a-z][a-z0-9+.-]*:\/\/\S+/gi
export const mentionsIn = text => [...new Set([...String(text ?? '').replace(NOT_SPOKEN, ' ').matchAll(MENTION)].map(match => match[1].toLowerCase()))]

const KINDS = ['topic', 'room']
const KIND_PREFIX = /^session-/
export const shortId = id => String(id ?? '').replace(KIND_PREFIX, '').slice(0, 8)

const ZONE = /(?:Z|[+-]\d{2}:?\d{2})$/

export const zoneOf = value => String(value ?? '').trim().match(ZONE)?.[0] ?? ''

export function boardTime(value, zone = '') {
  const text = String(value ?? '').trim().split(' by ')[0]
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return Date.parse(`${text}T12:00:00${zone}`)
  const stamp = text.replace(' ', 'T')
  return Date.parse(ZONE.test(stamp) ? stamp : `${stamp}${zone}`)
}

export const roomId = entry => (entry.number !== undefined && entry.number !== null && entry.number !== '' && entry.kind !== 'topic' && entry.kind !== 'room' ? String(entry.number) : String(entry.id))

export function members(entry, people = new Set()) {
  const out = []
  for (const who of [entry.assignee, entry.session, ...(entry.comments ?? []).map(c => c.author)]) {
    const value = String(who ?? '').trim()
    if (value === '' || people.has(value.toLowerCase()) || out.some(id => sameSession(id, value))) continue
    out.push(value)
  }
  return out
}

export function sessionName(person, session) {
  if (person.kind !== 'session' || person.label !== shortId(person.ref)) return person.label
  return session?.name || session?.title || person.label
}

export function sameSession(a, b) {
  const x = shortId(a).toLowerCase()
  const y = shortId(b).toLowerCase()
  return x !== '' && x === y
}

export function boardZone(entries) {
  const stamps = entries.flatMap(entry => entry.comments ?? []).map(comment => ({ at: Date.parse(comment.time), zone: zoneOf(comment.time) })).filter(stamp => stamp.zone !== '' && Number.isFinite(stamp.at))
  return stamps.reduce((newest, stamp) => (newest === null || stamp.at > newest.at ? stamp : newest), null)?.zone ?? ''
}

export function roomOf(entry, { closed = false, points = false, zone: fallback = '' } = {}) {
  const comments = entry.comments ?? []
  const last = comments[comments.length - 1]
  const zone = zoneOf(last?.time) || fallback
  const times = [entry.created, entry.updated, last?.time, closed ? entry.closed : undefined].map(value => boardTime(value, zone)).filter(Number.isFinite)
  const latest = times.length > 0 ? Math.max(...times) : NaN
  return {
    id: roomId(entry),
    number: entry.kind === 'topic' ? null : Number(entry.number) || null,
    kind: KINDS.includes(entry.kind) ? entry.kind : 'issue',
    title: String(entry.title ?? ''),
    status: closed ? 'closed' : String(entry.status ?? ''),
    column: closed ? 'done' : entry.kind === 'room' ? null : COLUMN_OF[entry.status] ?? 'waiting',
    labels: Array.isArray(entry.labels) ? entry.labels.map(String) : [],
    assignee: entry.assignee ? String(entry.assignee) : null,
    session: entry.session ? String(entry.session) : null,
    next: entry.next ? String(entry.next) : null,
    overdue: Number(entry.overdue_days) > 0,
    points: points && !closed && entry.status === 'needs-owner' && Number(entry.points) > 0 ? Number(entry.points) : null,
    closed: closed ? String(entry.closed ?? '') : null,
    outcome: closed ? String(entry.outcome ?? '') : null,
    count: comments.length,
    last: last ? { time: last.time, author: String(last.author ?? ''), text: String(last.text ?? '') } : null,
    latest: Number.isFinite(latest) ? new Date(latest).toISOString() : null,
  }
}

export const mentions = (comment, person) => person !== undefined && person !== null && mentionsIn(comment.text).includes(String(person).toLowerCase())

export function unreadOf(entry, read, person) {
  const comments = entry.comments ?? []
  let unread = 0
  let mentioned = 0
  for (const comment of comments.slice(Math.max(0, read))) {
    if (person && String(comment.author).toLowerCase() === person) continue
    unread += 1
    if (mentions(comment, person)) mentioned += 1
  }
  return { unread, mentioned }
}

export function recipients({ text, entry, people = new Set(), live = () => false, assistant = '' }) {
  const named = mentionsIn(text)
  const all = members(entry, people)
  if (entry.kind === 'room') {
    const reach = named.includes('all') ? all : [entry.session ?? entry.name, ...named.filter(name => !people.has(name))]
    return { reach, extra: [], people: named.filter(name => people.has(name)) }
  }
  let reach
  let extra
  if (named.includes('all')) {
    reach = all
    extra = []
  } else if (named.length > 0) {
    reach = named.filter(name => !people.has(name))
    extra = []
  } else {
    reach = all.filter((id, i) => (entry.assignee && sameSession(id, entry.assignee)) || (i >= 0 && live(id)))
    extra = [...reach]
  }
  if (assistant && !reach.some(id => sameSession(id, assistant))) {
    reach = [...reach, assistant]
    extra = [...extra, assistant]
  }
  return { reach, extra, people: named.filter(name => people.has(name)) }
}

export function visible(entry, viewer) {
  if (viewer.level === 'all') return true
  if (viewer.level !== 'mentioned') return false
  return (entry.comments ?? []).some(comment => mentions(comment, viewer.person))
}
