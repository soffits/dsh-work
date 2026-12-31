import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

export function driver(root, { core = true } = {}) {
  const command = join(root, 'command.json')
  const status = join(root, 'status.json')
  const source = `import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
export const name = 'work-driver'
export const inject = ${JSON.stringify(core ? ['workCore', 'agents'] : ['agents'])}
export function apply(ctx) {
  const file = ${JSON.stringify(command)}
  const status = ${JSON.stringify(status)}
  const run = {
    create: ({ dir }) => ctx.workCore.create({ dir }),
    say: ({ session, text }) => { ctx.agents.get(session).followup({ id: randomUUID(), role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } }) },
    async open({ dir, preset }) {
      const { createSession, defaultModelOf, selectSessionModel, sessionModelOf } = await import('@soffits/dsh-plugin-sdk/channel')
      const agent = await createSession(ctx, { cwd: dir, preset, warn: (message) => ctx.logger('work-driver').warn(message) })
      const session = agent.session?.id ?? agent.id
      const selection = (await sessionModelOf(ctx, session)) ?? defaultModelOf(ctx)
      if (selection !== undefined) await selectSessionModel(ctx, agent, selection)
      return { session }
    },
    heard: ({ session, person, text }) => ctx.workCore.engine.heard(session, { person, message: randomUUID(), text, at: Date.now() }),
    dispatch: ({ session, piece }) => ctx.workCore.engine.dispatch(session, piece),
    answer: ({ ask, by, text }) => ctx.workCore.answer(ask, { by, text }),
    land: ({ task, by }) => ctx.workCore.land(task, { by }),
  }
  let busy = false
  const timer = setInterval(async () => {
    writeFileSync(status + '.tmp', JSON.stringify(Object.fromEntries(ctx.agents.list().map((agent) => [agent.session?.id ?? agent.id, agent.status]))))
    renameSync(status + '.tmp', status)
    if (busy || !existsSync(file)) return
    busy = true
    const { op, ...rest } = JSON.parse(readFileSync(file, 'utf8'))
    rmSync(file)
    let result
    try {
      result = { ok: await run[op](rest) ?? null }
    } catch (error) {
      result = { error: String(error?.stack ?? error) }
    }
    writeFileSync(file + '.done', JSON.stringify(result))
    busy = false
  }, 500)
  ctx.effect(() => () => clearInterval(timer))
}
`
  return {
    source,
    rows: ['    - id: work-driver', '      name: work-driver'],
    running: () => (existsSync(status) ? Object.values(JSON.parse(readFileSync(status, 'utf8'))).some((value) => value === 'running') : true),
    async order(op) {
      const done = `${command}.done`
      writeFileSync(`${command}.tmp`, JSON.stringify(op))
      renameSync(`${command}.tmp`, command)
      for (let waited = 0; !existsSync(done); waited += 200) {
        if (waited > 60_000) throw new Error(`the driver never answered ${op.op}`)
        await sleep(200)
      }
      const result = JSON.parse(readFileSync(done, 'utf8'))
      renameSync(done, `${done}.${Date.now()}`)
      if (result.error) throw new Error(result.error)
      return result.ok
    },
  }
}
