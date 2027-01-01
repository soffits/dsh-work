import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import z from '@deepseek-ai/schemastery'
import { expandHome } from '@soffits/dsh-plugin-sdk/host'
import { createDshHost, personOf, sessionIdOf, textOf } from './src/core/dsh-host.js'
import { createEngine, isProgramRequest } from './src/core/engine.js'
import { openLedger } from './src/core/ledger.js'
import { dispatcherTools, workerTools } from './src/core/tools.js'

export const name = 'dsh-work-core'
export const inject = ['agents', 'tools']

export const Config = z.object({
  stateDir: z.string().default('~/.dsh/work/core')
    .description('Where the ledger, the kept answers and check outputs, and the workers\' worktrees live.'),
  workerPreset: z.string().default('work-worker')
    .description('The agent preset every worker session is opened with.'),
  dispatcherPresets: z.array(z.string()).default([])
    .description('The agent presets whose sessions get the four dispatch tools. A session keeps every other tool it has.'),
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
  const registered = []
  const turns = new Map()
  const chains = new Map()
  let engine

  const isWorker = (session) => ledger.attemptOfSession(session) !== undefined

  function roleOf(agent) {
    if (isWorker(sessionIdOf(agent))) return 'worker'
    const preset = agent.session === undefined ? undefined : ctx.get('agentPresets')?.presetForSession(agent.session)
    return typeof preset === 'string' && preset !== config.workerPreset && config.dispatcherPresets.includes(preset) ? 'dispatcher' : undefined
  }

  function decorate(agent) {
    if (decorated.has(agent)) return
    const role = roleOf(agent)
    if (role === undefined) return
    decorated.add(agent)
    const session = sessionIdOf(agent)
    for (const tool of role === 'worker' ? workerTools(engine, session) : dispatcherTools(engine, session)) registered.push(agent.ctx.effect(() => agent.ctx.tools.register(tool), `work: ${tool.name}`))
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
    if (source?.kind !== 'user' || isProgramRequest(source.rpcId) || !isWorker(id)) return
    engine.heard(id, { person: personOf(source), message: message.id, text: textOf(message.content), at: Date.now() })
  }

  ctx.on('session/event', (session, event) => {
    const id = session.id
    if (event.type === 'agent/inbox/spliced') {
      for (const message of event.data?.inserted ?? []) hear(id, message)
      return
    }
    if (event.type === 'turn/start') {
      turns.set(id, { program: false, answer: '', reason: 'completed' })
      return
    }
    const turn = turns.get(id)
    if (turn === undefined) return
    if (event.type === 'user/message') {
      const source = event.data?.source
      if (isProgramRequest(source?.rpcId)) turn.program = true
      else hear(id, event.data)
    } else if (event.type === 'assistant/message') {
      const said = textOf(event.data?.message?.content ?? event.data?.content)
      if (said !== '') turn.answer = said
    } else if (event.type === 'turn/end') {
      turns.delete(id)
      const reason = event.data?.reason
      if (isWorker(id)) serially(id, () => engine.turnEnded(id, { ...turn, reason: reason?.error?.message ?? reason?.kind ?? 'completed' }))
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
      const attempt = ledger.attemptOfSession(session)
      return attempt === undefined ? undefined : { id: ledger.task(attempt.task).project, role: 'worker' }
    },
    questions: () => engine.questions(),
    land: (task, { by }) => engine.land(task, { by }),
    create: ({ dir }) => engine.projectAt(dir),
  }
  ctx.effect(() => ctx.provide('workCore', core), 'work: core service')
  ctx.effect(() => () => {
    for (const off of registered.splice(0)) Promise.resolve().then(off).catch(() => {})
    ledger.close()
  })
  serially('recover', () => engine.recover())
  logger.info(`work core: ledger in ${stateDir}`)
}
