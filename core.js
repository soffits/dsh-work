import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import z from '@deepseek-ai/schemastery'
import { expandHome } from '@soffits/dsh-plugin-sdk/host'
import { createDshHost, sessionIdOf, textOf } from './src/core/dsh-host.js'
import { createEngine, isProgramRequest } from './src/core/engine.js'
import { openLedger } from './src/core/ledger.js'
import { publishGuard } from './src/core/gate.js'
import { leadTools, workerTools } from './src/core/tools.js'

export const name = 'dsh-work-core'
export const inject = ['agents', 'tools']

export const Config = z.object({
  stateDir: z.string().default('~/.dsh/work/core')
    .description('Where the ledger, the kept answers and check outputs, and the workers\' worktrees live.'),
  leadPreset: z.string().default('work-lead')
    .description('The agent preset a new project\'s lead session is opened with.'),
  workerPreset: z.string().default('work-worker')
    .description('The agent preset every worker session is opened with.'),
  leadKeeps: z.array(z.string()).default(['read', 'read_image', 'glob', 'grep', 'skill', 'web_search', 'web_fetch', 'todo_write'])
    .description('The tools a project\'s lead keeps from its preset, besides the four work tools. It gets none that write files or start other agents.'),
  workerDenies: z.array(z.string()).default(['send_message'])
    .description('The tools a worker loses from its preset: agents talk through the board, not to each other.'),
  privatePatterns: z.string().default('')
    .description('A file of regular expressions, one a line. A task whose changes add a line matching one is not merged by the program and waits for a person. Empty: no scan.'),
  routeWaitSeconds: z.natural().default(20)
    .description('How long a worker waits for the provider of its route to appear, as after a start, before its task fails.'),
  checkTimeoutSeconds: z.natural().min(1).default(600)
    .description('How long a task\'s check command may run.'),
})

export function apply(ctx, config) {
  const logger = ctx.logger('work-core')
  const warn = (message) => logger.warn(message)
  const expanded = expandHome(config.stateDir, homedir())
  const stateDir = isAbsolute(expanded) ? expanded : resolve(expanded)
  mkdirSync(stateDir, { recursive: true })
  const listeners = new Set()
  const ledger = openLedger(join(stateDir, 'ledger.db'), { onEvent: (project, kind, refs) => { for (const listener of listeners) listener({ project, kind, refs }) } })
  const decorated = new WeakSet()
  const turns = new Map()
  const chains = new Map()
  let engine

  const roleOf = (session) => (ledger.projectOfLead(session) !== undefined ? 'lead' : ledger.attemptOfSession(session) !== undefined ? 'worker' : undefined)

  function keeps(agent) {
    return config.leadKeeps.filter((tool) => {
      try {
        agent.ctx.tools.restrict({ allow: [tool] })()
        return true
      } catch {
        return false
      }
    })
  }

  function decorate(agent) {
    if (decorated.has(agent)) return
    const session = sessionIdOf(agent)
    const role = roleOf(session)
    if (role === undefined) return
    decorated.add(agent)
    for (const tool of role === 'lead' ? leadTools(engine, session) : workerTools(engine, session)) agent.ctx.effect(() => agent.ctx.tools.register(tool), `work: ${tool.name}`)
    if (role === 'lead') agent.ctx.effect(() => agent.ctx.tools.restrict({ allow: keeps(agent) }), 'work: lead tools')
    else {
      if (config.workerDenies.length > 0) agent.ctx.effect(() => agent.ctx.tools.restrict({ deny: config.workerDenies }), 'work: worker tools')
      agent.ctx.effect(() => agent.ctx.tools.guard(publishGuard), 'work: no publishing')
    }
  }

  const host = createDshHost({ ctx, config, stateDir, decorate, warn, notify: async ({ ask }) => { ctx.emit('work/ask', ask) } })
  engine = createEngine({ ledger, host })

  function serially(session, work) {
    const next = (chains.get(session) ?? Promise.resolve()).then(work).catch((error) => { logger.warn(`work: ${session}: ${error?.stack ?? error}`) })
    chains.set(session, next)
    return next
  }

  ctx.on('agent/created', ({ agent }) => { decorate(agent) })
  for (const agent of ctx.agents.list()) decorate(agent)

  function hear(id, message) {
    const source = message?.source
    if (source?.kind !== 'user' || isProgramRequest(source.rpcId) || roleOf(id) === undefined) return
    engine.heard(id, { person: source.principal?.name ?? source.principal?.id ?? 'person', message: message.id, text: textOf(message.content), at: Date.now() })
  }

  ctx.on('session/event', (session, event) => {
    const id = session.id
    if (event.type === 'agent/inbox/spliced') {
      for (const message of event.data?.inserted ?? []) hear(id, message)
      return
    }
    if (event.type === 'turn/start') {
      turns.set(id, { program: false, answer: '' })
      return
    }
    const turn = turns.get(id)
    if (turn === undefined) return
    if (event.type === 'user/message') {
      const source = event.data?.source
      if (isProgramRequest(source?.rpcId)) turn.program = true
      else hear(id, event.data)
    } else if (event.type === 'assistant/message') {
      const said = textOf(event.data?.content)
      if (said !== '') turn.answer = said
    } else if (event.type === 'turn/end') {
      turns.delete(id)
      if (roleOf(id) === 'worker') serially(id, () => engine.turnEnded(id, turn))
    }
  })

  const core = {
    ledger,
    engine,
    summary: () => engine.summary(),
    overview: (id) => engine.overview(id),
    events: (id, after) => engine.events(id, after),
    answer: (ask, { by, text }) => engine.answer(ask, { by, text }),
    say: (id, { by, text, names }) => engine.say(id, { by, text, names }),
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    roles: () => engine.roles(),
    projectOf(session) {
      const role = roleOf(session)
      if (role === undefined) return undefined
      return { id: role === 'lead' ? ledger.projectOfLead(session).id : ledger.task(ledger.attemptOfSession(session).task).project, role }
    },
    questions: () => engine.questions(),
    land: (task, { by }) => engine.land(task, { by }),
    async create({ dir }) {
      return core.adopt({ session: await host.lead({ dir }), dir })
    },
    async adopt({ session, dir, id, width }) {
      const project = engine.adopt({ id: id ?? (await host.place({ session, dir })), dir, lead: session, width })
      const agent = ctx.agents.get(session)
      if (agent !== undefined) decorate(agent)
      return project
    },
  }
  ctx.effect(() => ctx.provide('workCore', core), 'work: core service')
  ctx.effect(() => () => ledger.close())
  serially('recover', () => engine.recover())
  logger.info(`work core: ledger in ${stateDir}`)
}
