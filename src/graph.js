const TEXT = 300
const STEPS = 500
export const STEP_KINDS = ['dispatch', 'begin', 'report', 'check', 'settle', 'post', 'ask', 'answer', 'accept', 'requeue', 'deliver']
const TASK_STATE = { dispatch: () => 'queued', begin: () => 'running', settle: refs => refs.state, accept: () => 'done', requeue: () => 'queued' }

const clip = text => (text.length > TEXT ? `${text.slice(0, TEXT - 1)}…` : text)

function stepOf(event) {
  const { task, attempt, post, ask, source, state, by, landed, exitCode, kind } = event.refs
  const step = { at: event.at, kind: event.kind, task, attempt, post, ask, source, state, by, landed, exit: exitCode, what: kind }
  for (const key of Object.keys(step)) if (step[key] === undefined || step[key] === null) delete step[key]
  return step
}

function blockersFirst(ids, waits) {
  const placed = new Set()
  const order = []
  const place = id => {
    if (placed.has(id)) return
    placed.add(id)
    order.push(id)
    for (const other of ids) if (waits.get(other) === id) place(other)
  }
  for (const id of ids) if (!ids.includes(waits.get(id))) place(id)
  for (const id of ids) place(id)
  return order
}

export function graphOf(overview, events) {
  const lead = overview.project.lead
  const workers = new Map(overview.tasks.flatMap(task => task.attempts.filter(attempt => attempt.session).map(attempt => [attempt.session, { task: task.id, attempt: attempt.id }])))
  const named = new Set(overview.tasks.flatMap(task => task.sources))
  const newest = overview.sources.filter(source => source.session === lead).at(-1)
  const heads = overview.sources.filter(source => source.session === lead && (named.has(source.id) || source === newest))
  const direct = overview.sources.filter(source => workers.has(source.session))
  const said = [
    ...heads.map(source => ({ id: source.id, person: source.person, text: clip(source.text), at: source.at, to: 'lead' })),
    ...direct.map(source => ({ id: source.id, person: source.person, text: clip(source.text), at: source.at, to: workers.get(source.session) })),
  ].sort((a, b) => a.id - b.id)

  const waits = new Map(overview.tasks.filter(task => task.waiting?.task !== undefined).map(task => [task.id, task.waiting.task]))
  const groups = new Map(heads.map(source => [source.id, []]))
  const loose = []
  const more = []
  for (const task of overview.tasks) {
    const [head, ...rest] = task.sources.filter(id => groups.has(id))
    if (head === undefined) loose.push(task.id)
    else groups.get(head).push(task.id)
    for (const id of rest) more.push([id, task.id])
  }
  const done = new Set(overview.tasks.filter(task => task.state === 'done').map(task => task.id))
  const rows = [...(loose.length > 0 ? [[null, loose]] : []), ...groups]
  const last = rows.length - 1

  const lives = { tasks: {}, asks: [], attempts: {} }
  const open = new Map()
  for (const event of events) {
    const { refs } = event
    const state = TASK_STATE[event.kind]?.(refs)
    if (state !== undefined) (lives.tasks[refs.task] ??= []).push([event.at, state])
    if (event.kind === 'begin') lives.attempts[refs.attempt] = [event.at, null]
    if (event.kind === 'settle' && lives.attempts[refs.attempt] !== undefined) lives.attempts[refs.attempt][1] = event.at
    if (event.kind === 'ask') {
      open.set(refs.ask, { id: refs.ask, task: refs.task, from: event.at, to: null })
      lives.asks.push(open.get(refs.ask))
    }
    if ((event.kind === 'answer' || event.kind === 'moot') && open.has(refs.ask)) open.get(refs.ask).to = event.at
  }

  const steps = [
    ...said.map(row => ({ at: row.at, seq: 0, kind: 'said', source: row.id })),
    ...events.filter(event => STEP_KINDS.includes(event.kind)).map(event => ({ ...stepOf(event), seq: event.seq })),
  ].sort((a, b) => a.at - b.at || a.seq - b.seq).slice(-STEPS).map(({ seq, ...step }) => step)

  return {
    said,
    groups: rows.map(([source, tasks], index) => ({ source, tasks: blockersFirst(tasks, waits), folded: index < last && tasks.length > 1 && tasks.every(id => done.has(id)) })),
    more,
    overlaps: overview.overlaps,
    lives,
    steps,
  }
}
