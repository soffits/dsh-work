const LINE_MAX = 280

export function firstLine(message) {
  const parts = Array.isArray(message?.content) ? message.content : []
  const text = parts.filter(part => part?.type === 'text' && typeof part.text === 'string').map(part => part.text).join('\n')
  const line = text.split('\n').map(row => row.replace(/^[#>*\-\s]+/, '').trim()).find(row => row !== '') ?? ''
  return line.length > LINE_MAX ? `${line.slice(0, LINE_MAX - 1)}…` : line
}

export function titleOf(events) {
  const title = events?.findLast?.(event => event?.type === 'session/title')?.data?.title
  return typeof title === 'string' ? title : (title?.title ?? title?.text ?? null)
}

function labelOf(events) {
  const label = events?.findLast?.(event => event?.type === 'subagent/descriptor')?.data?.label
  return typeof label === 'string' && label.trim() !== '' ? label.trim() : null
}

export function displayTitle(header, events) {
  const title = titleOf(events)
  if (header?.origin !== 'subagent') return title
  const renamed = events?.findLast?.(event => event?.type === 'session/title')?.data?.source?.kind === 'user'
  return renamed ? title : (labelOf(events) ?? title)
}

export function finalOf(events) {
  let answer = null
  let ended = null
  for (let i = (events?.length ?? 0) - 1; i >= 0 && (answer === null || ended === null); i -= 1) {
    const event = events[i]
    if (ended === null && event?.type === 'turn/end') ended = event.time
    if (answer === null && event?.type === 'assistant/message') {
      const line = firstLine(event.data?.message)
      if (line !== '') answer = { time: event.time, text: line }
    }
  }
  if (answer === null) return null
  return { time: new Date(ended ?? answer.time).toISOString(), text: answer.text }
}

export function createSessions(services) {
  function resolve(ref, known) {
    const short = String(ref).replace(/^session-/, '').toLowerCase()
    return known.find(id => id === ref) ?? known.find(id => id.replace(/^session-/, '').toLowerCase().startsWith(short)) ?? null
  }

  function state(id) {
    const agent = services().agents?.get?.(id)
    if (agent === undefined) return 'stored'
    return agent.status === 'running' ? 'running' : 'idle'
  }

  function agentName(id) {
    const agent = services().agents?.get?.(id)
    if (agent === undefined) return null
    try {
      const { self, parent } = services().subagents?.namesOf?.(agent) ?? {}
      return parent === undefined || !self || self === id ? null : self
    } catch {
      return null
    }
  }

  async function observe(id, use) {
    let observation
    try {
      observation = await services().sessionQuery?.observeSession?.(id, { projectionMode: 'none' })
      return observation === undefined ? null : use(observation)
    } catch {
      return null
    } finally {
      observation?.[Symbol.dispose]?.()
    }
  }

  const readOf = observation => {
    const head = observation.header
    return {
      title: displayTitle(head, observation.events),
      createdAt: Number.isFinite(head?.createdAt) ? new Date(head.createdAt).toISOString() : null,
      parent: head?.parentSession ?? null,
      final: finalOf(observation.events),
    }
  }

  const stored = new Map()

  async function revisionOf(id) {
    try {
      return (await services().sessionPersistence?.stat?.(id))?.revision
    } catch {
      return undefined
    }
  }

  async function readStored(id) {
    const revision = await revisionOf(id)
    if (revision === undefined) return observe(id, readOf)
    const kept = stored.get(id)
    if (kept?.revision === revision) return kept.read
    const read = observe(id, readOf)
    stored.set(id, { revision, read })
    if (await read === null && stored.get(id)?.read === read) stored.delete(id)
    return read
  }

  async function describe(refs, known = [], { finals: withFinal = false } = {}) {
    return Promise.all(refs.map(async ref => {
      const id = resolve(ref, known) ?? String(ref)
      const now = state(id)
      const read = (await (now === 'stored' ? readStored(id) : observe(id, readOf))) ?? { title: null, createdAt: null, parent: null, final: null }
      return { ref: String(ref), id, name: agentName(id), ...read, final: withFinal && now !== 'running' ? read.final : null, state: now }
    }))
  }

  const live = (ref, known = []) => state(resolve(ref, known) ?? String(ref)) !== 'stored'

  const archived = () => new Set(services().workspaceRegistry?.archivedSessionIds ?? [])

  const running = () => (services().agents?.list?.() ?? []).filter(agent => agent.status === 'running').map(agent => agent.id)

  return { archived, describe, live, resolve, running }
}
