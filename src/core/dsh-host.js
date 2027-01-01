import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { homedir, setPriority } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { attachToWorkspace, createSession, defaultModelOf, resolveAgent, selectSessionModel, sessionModelOf, workspaceDirectory } from '@soffits/dsh-plugin-sdk/channel'
import { expandHome } from '@soffits/dsh-plugin-sdk/host'

import { isProgramRequest } from './engine.js'
import { Refused } from './ledger.js'
import { createWorktrees } from './worktrees.js'

const TIMED_OUT = 124
const CHECK_PRIORITY = 10
const safe = (name) => String(name).replace(/[^\w.-]/g, '_')

const ROUTE_POLL_MS = 100

export function parseRoute(route) {
  const [path, reasoningEffort] = route.split('@')
  const at = path.indexOf('/')
  if (at < 1 || at === path.length - 1) throw new Error(`a route is provider/model or provider/model@effort, not ${route}`)
  return { provider: path.slice(0, at), model: path.slice(at + 1), ...(reasoningEffort ? { reasoningEffort } : {}) }
}

export function textOf(content) {
  if (typeof content === 'string') return content
  return (content ?? []).filter((part) => part?.type === 'text').map((part) => part.text).join('\n')
}

export const personOf = (source) => source?.principal?.name ?? source?.principal?.id ?? 'person'
const fromPerson = (message) => message?.source?.kind === 'user' && !isProgramRequest(message.source.rpcId)

export function sessionIdOf(agent) {
  return agent.session?.id ?? agent.id
}

function carries(agent, id) {
  const ours = (message) => message?.source?.rpcId === id
  const inbox = agent.inbox
  if (inbox?.nextTurn?.some?.(ours) === true || inbox?.nextStep?.some?.(ours) === true) return true
  const events = typeof agent.session?.snapshotEvents === 'function' ? agent.session.snapshotEvents() : []
  return events.some((event) => event?.type === 'user/message' && ours(event.data))
}

export function createDshHost({ ctx, config, stateDir, decorate, warn, notify }) {
  const kept = join(stateDir, 'kept')
  const worktrees = createWorktrees({ stateDir, warn })

  async function compose({ cwd, preset }) {
    const presets = ctx.get('agentPresets')
    const usable = await presets?.resolve(preset)
    if (usable?.broken !== undefined) throw new Error(`the preset ${preset} cannot be used: ${usable.broken}`)
    const agent = await createSession(ctx, { cwd, preset, warn })
    const composed = presets?.composedPreset(agent.ctx)
    if (presets !== undefined && composed !== preset) throw new Error(`the session was made without the preset ${preset}${composed === undefined ? '' : ` (it has ${composed})`}`)
    return agent
  }

  async function routed(provider) {
    const listed = () => ctx.get('llm')?.listProviders().some((entry) => entry.id === provider) === true
    const until = Date.now() + config.routeWaitSeconds * 1000
    while (!listed()) {
      if (Date.now() >= until) throw new Error(`no such route: ${provider} is not a provider here`)
      await new Promise((resolve) => setTimeout(resolve, ROUTE_POLL_MS))
    }
  }

  return {
    prepare: worktrees.prepare,
    seal: worktrees.seal,
    land: worktrees.land,
    discard: worktrees.discard,

    tidy: worktrees.tidy,
    branch: worktrees.branch,

    async locate(dir) {
      const expanded = expandHome(dir.trim(), homedir())
      const path = isAbsolute(expanded) ? resolve(expanded) : undefined
      const folder = path === undefined ? undefined : await stat(path).catch(() => undefined)
      if (folder?.isDirectory() !== true) throw new Refused(`a project is the absolute path of a folder that exists, not ${dir}`)
      const registry = ctx.get('workspaceRegistry')
      if (registry === undefined) return { id: path, dir: path }
      const known = registry.list().find((entry) => workspaceDirectory(registry, entry) === path) ?? await registry.create(path)
      return { id: known.id, dir: path }
    },

    async recent(session, limit) {
      const agent = await resolveAgent(ctx, session)
      const events = typeof agent.session?.snapshotEvents === 'function' ? agent.session.snapshotEvents() : []
      return events
        .filter((event) => event?.type === 'user/message' && fromPerson(event.data) && textOf(event.data.content).trim() !== '')
        .slice(-limit)
        .map((event) => ({ message: event.data.id, person: personOf(event.data.source), text: textOf(event.data.content), at: event.time ?? Date.now() }))
    },

    async open({ project, task, attempt }) {
      const selection = task.route ? parseRoute(task.route) : (await sessionModelOf(ctx, task.session)) ?? defaultModelOf(ctx)
      if (task.route) await routed(selection.provider)
      const refusal = await ctx.serial('work/route', { project: project.id, task: task.id, session: task.session, route: selection === undefined ? null : `${selection.provider}/${selection.model}` })
      if (typeof refusal === 'string' && refusal !== '') throw new Error(refusal)
      const agent = await compose({ cwd: attempt.dir, preset: config.workerPreset })
      const session = sessionIdOf(agent)
      await attachToWorkspace(ctx, session, project.dir, warn)
      if (selection !== undefined) await selectSessionModel(ctx, agent, selection)
      return session
    },

    async send(session, { id, text, steer = false }) {
      const agent = await resolveAgent(ctx, session)
      decorate(agent)
      if (carries(agent, id)) return
      const message = { id: randomUUID(), role: 'user', content: [{ type: 'text', text }], source: { kind: 'user', rpcId: id } }
      if (steer && agent.status === 'running') agent.steer(message)
      else agent.followup(message)
    },

    async keep(name, text) {
      await mkdir(kept, { recursive: true })
      const file = join(kept, safe(name))
      await writeFile(file, text)
      return file
    },

    async check({ dir, command, name }) {
      await mkdir(kept, { recursive: true })
      const outputFile = join(kept, safe(name))
      const output = createWriteStream(outputFile)
      const exitCode = await new Promise((resolve) => {
        const child = spawn('sh', ['-c', command], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] })
        try {
          setPriority(child.pid, CHECK_PRIORITY)
        } catch (error) {
          warn(`check priority not lowered: ${error.message}`)
        }
        const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(TIMED_OUT) }, config.checkTimeoutSeconds * 1000)
        child.stdout.pipe(output, { end: false })
        child.stderr.pipe(output, { end: false })
        child.once('error', (error) => { output.write(String(error)); clearTimeout(timer); resolve(127) })
        child.once('close', (code, signal) => { clearTimeout(timer); resolve(code ?? (signal === null ? 1 : TIMED_OUT)) })
      })
      await new Promise((resolve) => output.end(resolve))
      return { exitCode, outputFile }
    },

    async release(session) {
      ctx.emit('work/release', { session })
    },

    notify,
  }
}
