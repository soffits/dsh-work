import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { setPriority } from 'node:os'
import { join } from 'node:path'
import { attachToWorkspace, createSession, defaultModelOf, listWorkspaces, resolveAgent, selectSessionModel, sessionModelOf, workspaceDirectory } from '@soffits/dsh-plugin-sdk/channel'

const TIMED_OUT = 124
const CHECK_PRIORITY = 10
const safe = (name) => String(name).replace(/[^\w.-]/g, '_')

function git(dir, args) {
  return new Promise((resolve, reject) => {
    execFile('git', ['-C', dir, ...args], (error, stdout) => (error ? reject(error) : resolve(stdout.trim())))
  })
}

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
  return {
    async prepare({ project, task }) {
      const head = await git(project.dir, ['rev-parse', 'HEAD']).catch(() => undefined)
      if (head === undefined) return { dir: project.dir, commits: {} }
      const name = `t${task.id}-${randomUUID().slice(0, 8)}`
      const dir = join(stateDir, 'worktrees', safe(project.id), name)
      await mkdir(join(stateDir, 'worktrees', safe(project.id)), { recursive: true })
      await git(project.dir, ['worktree', 'add', '-q', '-b', `work/${name}`, dir, 'HEAD'])
      return { dir, commits: { [project.dir]: head } }
    },

    async lead({ dir }) {
      const agent = await createSession(ctx, { cwd: dir, preset: config.leadPreset, warn })
      const session = sessionIdOf(agent)
      await attachToWorkspace(ctx, session, dir, warn)
      const registry = ctx.get('workspaceRegistry')
      const workspace = listWorkspaces(ctx).find((entry) => workspaceDirectory(registry, entry) === dir)
      return { session, id: workspace?.id ?? session }
    },

    async open({ project, task, attempt }) {
      const agent = await createSession(ctx, { cwd: attempt.dir, preset: config.workerPreset, warn })
      const session = sessionIdOf(agent)
      const workspace = ctx.get('workspaceRegistry')?.list().find((entry) => entry.id === project.id)
      if (workspace !== undefined) await workspace.attachSession(session)
      const selection = task.route ? parseRoute(task.route) : (await sessionModelOf(ctx, project.lead)) ?? defaultModelOf(ctx)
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
