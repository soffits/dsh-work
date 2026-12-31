import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'
import { graphOf } from './graph.js'

const MAX_TEXT = 8000
const NAME = /(^|[\s(])@([\p{L}\p{N}_-]+)/gu
const TASK_NAME = /^t(\d+)$/i

const iso = ms => (Number.isFinite(ms) ? new Date(ms).toISOString() : null)
const refused = error => error?.name === 'Refused'

export function namesIn(text) {
  return [...new Set([...String(text).matchAll(NAME)].map(match => match[2].toLowerCase()))]
}

export function authorOf(author) {
  const text = String(author)
  if (text === 'lead') return { kind: 'lead' }
  if (text === 'work') return { kind: 'program' }
  const task = /^task (\d+)$/.exec(text)
  return task ? { kind: 'task', task: Number(task[1]) } : { kind: 'person', label: text }
}

const sessionOf = (id, described) => {
  if (!id) return null
  const row = described.find(item => item.id === id || item.ref === id)
  return { id, title: row?.title ?? null, state: row?.state ?? 'stored' }
}

export function projectRow(row, { workspaces, described, archived }) {
  const workspace = workspaces.find(entry => entry.id === row.id)
  return {
    id: row.id,
    name: workspace?.title || basename(row.dir) || row.id,
    dir: row.dir,
    lead: { ...sessionOf(row.lead, described), archived: archived.has(row.lead) },
    states: row.states,
    questions: row.questions,
    created: iso(row.created_at),
  }
}

const checkOf = attempt => (attempt.check ? { command: attempt.check.command, exit: attempt.check.exit_code } : null)

export function taskRow(task, { described, open }) {
  return {
    id: task.id,
    title: task.title,
    task: task.task,
    state: task.state,
    areas: task.areas,
    doneWhen: task.done_when,
    check: task.check_command,
    route: task.route ?? null,
    landed: task.landed ?? null,
    held: task.held ?? null,
    hold: task.hold ?? null,
    waiting: task.waiting ?? null,
    question: open.find(ask => ask.task === task.id)?.id ?? null,
    updated: iso(task.updated_at),
    attempts: task.attempts.map(attempt => ({
      id: attempt.id,
      state: attempt.state,
      route: attempt.route ?? null,
      session: sessionOf(attempt.session, described),
      reason: attempt.session === null ? attempt.answer_clip ?? null : null,
      check: checkOf(attempt),
      checks: attempt.checks,
      report: attempt.report?.state ?? null,
      head: attempt.head ?? null,
      started: iso(attempt.started_at),
      ended: iso(attempt.ended_at),
    })),
  }
}

export function feedOf(overview) {
  const workers = new Map(overview.tasks.flatMap(task => task.attempts.map(attempt => [attempt.session, task.id])))
  const posts = overview.posts.map(post => ({ id: `p${post.id}`, kind: post.kind, who: authorOf(post.author), task: post.task, text: post.text, names: post.names, at: iso(post.at) }))
  const said = overview.sources.map(source => ({ id: `s${source.id}`, kind: 'said', who: { kind: 'person', label: source.person }, to: source.session === overview.project.lead ? 'lead' : workers.get(source.session) ?? null, task: null, text: source.text, names: [], at: iso(source.at) }))
  return [...posts, ...said].sort((a, b) => String(a.at).localeCompare(String(b.at)))
}

export const questionRow = (ask, project, tasks = []) => ({
  id: ask.id,
  project: project.id,
  projectName: project.name,
  task: ask.task,
  title: ask.title ?? tasks.find(task => task.id === ask.task)?.title ?? '',
  kind: ask.kind,
  question: ask.question,
  options: ask.options,
  at: iso(ask.at),
})

export function createProjectRoutes({ core, sessions, workspaces, nameOf, handle, json, body, get, post }) {
  const all = fn => handle(async (request, viewer) => {
    const service = core()
    if (service === undefined) return json(404, { error: 'The work core is not running here.' })
    if (viewer.level !== 'all') return json(403, { error: 'Projects are for people with full access.' })
    try {
      return await fn(request, viewer, service)
    } catch (error) {
      if (refused(error)) return json(409, { error: error.message })
      throw error
    }
  })
  const textOf = value => {
    const text = typeof value.text === 'string' ? value.text.trim() : ''
    if (text === '') throw Object.assign(new Error('An empty message says nothing.'), { status: 400 })
    if (text.length > MAX_TEXT) throw Object.assign(new Error(`Keep it under ${MAX_TEXT} characters.`), { status: 413 })
    return text
  }

  const projects = handle(async (_request, viewer) => {
    const service = core()
    if (service === undefined || viewer.level !== 'all') return json(200, { on: false })
    const rows = service.summary()
    const spaces = workspaces()
    const described = await sessions.describe(rows.map(row => row.lead))
    const archived = sessions.archived()
    const list = rows.map(row => projectRow(row, { workspaces: spaces, described, archived }))
    const questions = service.questions().map(ask => questionRow(ask, list.find(row => row.id === ask.project) ?? { id: ask.project, name: ask.project }))
    const taken = new Set(rows.map(row => row.id))
    return json(200, {
      on: true,
      projects: list,
      questions,
      workspaces: spaces.filter(entry => !taken.has(entry.id) && entry.path).map(entry => ({ id: entry.id, name: entry.title || basename(entry.path), dir: entry.path })),
    })
  })

  const project = all(async (request, _viewer, service) => {
    const query = new URL(request.url).searchParams
    const id = query.get('id') ?? ''
    const overview = service.overview(id)
    if (overview === undefined) return json(404, { error: 'No such project.' })
    const refs = [overview.project.lead, ...overview.tasks.flatMap(task => task.attempts.map(attempt => attempt.session))].filter(Boolean)
    const described = await sessions.describe([...new Set(refs)])
    const row = projectRow({ ...overview.project, states: {}, questions: overview.questions.length }, { workspaces: workspaces(), described, archived: sessions.archived() })
    return json(200, {
      project: row,
      tasks: overview.tasks.map(task => taskRow(task, { described, open: overview.questions })),
      questions: overview.questions.map(ask => questionRow(ask, row, overview.tasks)),
      feed: feedOf(overview),
      ...(query.has('graph') ? { graph: graphOf(overview, service.events(id)) } : {}),
    })
  })

  const answer = all(async (request, viewer, service) => {
    const value = await body(request)
    if (!Number.isInteger(value.ask)) return json(400, { error: 'Send ask and text.' })
    const ask = await service.answer(value.ask, { by: nameOf(viewer), text: textOf(value) })
    return json(200, { ok: true, ask: ask.id })
  })

  const say = all(async (request, viewer, service) => {
    const value = await body(request)
    const text = textOf(value)
    const overview = service.overview(String(value.project ?? ''))
    if (overview === undefined) return json(404, { error: 'No such project.' })
    const names = namesIn(text).map(name => {
      if (name === 'lead') return 'lead'
      const task = TASK_NAME.exec(name)
      if (task && overview.tasks.some(row => row.id === Number(task[1]))) return String(Number(task[1]))
      throw Object.assign(new Error(`Nobody on this board is called @${name}. A board message can name @lead or a task such as @t3.`), { status: 400 })
    })
    const result = await service.say(overview.project.id, { by: nameOf(viewer), text, names })
    return json(200, { ok: true, post: result.post })
  })

  const land = all(async (request, viewer, service) => {
    const value = await body(request)
    if (!Number.isInteger(value.task)) return json(400, { error: 'Send task.' })
    const task = await service.land(value.task, { by: nameOf(viewer) })
    return json(200, { ok: true, task: task.id, landed: task.landed ?? null })
  })

  const start = all(async (request, _viewer, service) => {
    const value = await body(request)
    const typed = typeof value.dir === 'string' ? value.dir.trim() : ''
    const dir = typed === '~' ? homedir() : typed.startsWith('~/') ? join(homedir(), typed.slice(2)) : typed
    if (!isAbsolute(dir)) return json(400, { error: 'Send dir, an absolute folder path.' })
    const info = await stat(dir).catch(error => error)
    if (info instanceof Error) return json(400, { error: info.message })
    if (!info.isDirectory()) return json(400, { error: `${dir} is not a folder.` })
    const made = await service.create({ dir: dir.replace(/(.)\/+$/, '$1') })
    return json(200, { ok: true, project: made.id, lead: made.lead })
  })

  const adopt = all(async (request, _viewer, service) => {
    const value = await body(request)
    const session = typeof value.session === 'string' ? value.session : ''
    const workspace = workspaces().find(entry => entry.sessionIds?.includes(session))
    if (workspace === undefined || !workspace.path) return json(409, { error: 'That conversation is in no workspace with a folder.' })
    const made = await service.adopt({ session, dir: workspace.path })
    return json(200, { ok: true, project: made.id, lead: made.lead })
  })

  return [
    get('/core/projects', projects),
    get('/core/project', project),
    post('/core/answer', answer),
    post('/core/say', say),
    post('/core/land', land),
    post('/core/start', start),
    post('/core/adopt', adopt),
  ]
}

export function standingOf(core, viewer) {
  const service = core()
  if (service === undefined || viewer.level !== 'all') return { core: false, questions: 0, roles: [] }
  const rows = service.summary()
  const waiting = new Map(rows.map(row => [row.id, row.questions]))
  return {
    core: true,
    questions: rows.reduce((n, row) => n + row.questions, 0),
    roles: service.roles().map(role => (role.role === 'lead' ? { session: role.session, role: 'lead', project: role.project, questions: waiting.get(role.project) ?? 0 } : { session: role.session, role: 'worker', project: role.project, task: role.task, state: role.state, attempt: role.attempt })),
  }
}
