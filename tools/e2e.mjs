#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { startRig } from '@soffits/dsh-plugin-sdk/rig'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const keep = process.argv.includes('--keep')
const root = mkdtempSync(join(tmpdir(), 'dsh-work-e2e-'))
const state = join(root, 'state')
const commands = join(root, 'command.json')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const say = (line) => console.log(`[e2e ${new Date().toISOString().slice(11, 19)}] ${line}`)

const DRIVER = `import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
export const name = 'e2e-driver'
export const inject = ['workCore']
export function apply(ctx) {
  const file = ${JSON.stringify(commands)}
  const timer = setInterval(() => {
    if (!existsSync(file)) return
    const command = JSON.parse(readFileSync(file, 'utf8'))
    rmSync(file)
    ctx.workCore.adopt(command).then((project) => writeFileSync(file + '.done', JSON.stringify(project)), (error) => writeFileSync(file + '.done', JSON.stringify({ error: String(error?.stack ?? error) })))
  }, 100)
  ctx.effect(() => () => clearInterval(timer))
}
`

function decide(seen) {
  if (seen.all.includes('## Their words')) {
    if (seen.last?.role === 'user' && seen.lastUser.includes('exited 1')) return { tool: ['bash', { command: 'echo fixed > out.txt', description: 'write the file' }] }
    if (!seen.called.includes('work_board')) return { tool: ['work_board', {}] }
    if (!seen.called.includes('bash')) return { tool: ['bash', { command: 'echo almost > draft.txt', description: 'first try' }] }
    if (seen.called.filter((name) => name === 'work_report').length < seen.called.filter((name) => name === 'bash').length) return { tool: ['work_report', { state: 'pass', changed: 'out.txt', checked: 'looked at it' }] }
    return { text: 'WORKER-DONE' }
  }
  if (seen.all.includes('E2E-LEAD')) {
    if (seen.lastUser.includes('is done.')) return { text: 'LEAD-SAW-DONE' }
    if (!seen.called.includes('work_dispatch')) return { tool: ['work_dispatch', { title: 'Write out.txt', task: 'Create out.txt in the project.', areas: ['.'], done_when: 'out.txt exists.', check: 'test -f out.txt', report: 'What you wrote.' }] }
    return { text: 'LEAD-DISPATCHED' }
  }
  return { text: 'Title' }
}

const rig = await startRig({
  root,
  decide,
  plugins: [{ name: '@soffits/dsh-work', dir: REPO }],
  sources: { 'e2e-driver': DRIVER },
  patch: [
    '- id: work-core',
    '  disabled: false',
    '  config:',
    `    stateDir: ${state}`,
    '- id: work-worker-preset',
    '  disabled: false',
    '- id: work',
    '  disabled: true',
    '- insert:',
    '    - id: agent-preset-registry',
    "      name: '@deepseek-ai/dsh-agent-preset-registry'",
    '    - id: e2e-driver',
    '      name: e2e-driver',
  ],
})
let failed = false
try {
  execFileSync('git', ['init', '-q'], { cwd: rig.work })
  writeFileSync(join(rig.work, 'README.md'), 'project\n')
  execFileSync('git', ['add', '-A'], { cwd: rig.work })
  execFileSync('git', ['-c', 'user.name=e2e', '-c', 'user.email=e2e@example.invalid', 'commit', '-q', '-m', 'start'], { cwd: rig.work })

  const lead = await rig.session()
  writeFileSync(commands, JSON.stringify({ session: lead, dir: rig.work }))
  for (let waited = 0; !existsSync(`${commands}.done`); waited += 200) {
    assert.ok(waited < 20_000, 'the core never adopted the project')
    await sleep(200)
  }
  say('project adopted')
  await rig.prompt(lead, 'E2E-LEAD: please create out.txt in this project.', 120_000)
  say('lead turn ended')
  for (let waited = 0; !rig.calls.some((call) => call.decision.text === 'LEAD-SAW-DONE'); waited += 500) {
    assert.ok(waited < 90_000, 'the lead never heard that the task was done')
    await sleep(500)
  }
  say('lead was told')

  const db = new DatabaseSync(join(state, 'ledger.db'), { readOnly: true })
  const task = db.prepare('SELECT * FROM task').get()
  const attempt = db.prepare('SELECT * FROM attempt').get()
  const evidence = db.prepare('SELECT exit_code FROM evidence ORDER BY id').all().map((row) => row.exit_code)
  const events = db.prepare('SELECT kind FROM event ORDER BY seq').all().map((row) => row.kind)
  const source = db.prepare('SELECT * FROM source').get()
  db.close()
  assert.equal(task.state, 'done')
  assert.equal(source.text, 'E2E-LEAD: please create out.txt in this project.')
  assert.deepEqual(JSON.parse(task.sources), [source.id])
  assert.deepEqual(evidence, [1, 0])
  assert.deepEqual(events, ['project', 'dispatch', 'begin', 'brief', 'report', 'check', 'report', 'check', 'settle', 'post', 'wake'])
  assert.notEqual(attempt.dir, rig.work)
  assert.equal(readFileSync(join(rig.work, 'out.txt'), 'utf8'), 'fixed\n')
  assert.ok(!existsSync(attempt.dir), 'the worktree of a landed task is still there')
  assert.equal(task.landed, execFileSync('git', ['rev-parse', 'HEAD'], { cwd: rig.work, encoding: 'utf8' }).trim())
  assert.equal(task.landed, attempt.head)
  assert.equal(execFileSync('git', ['branch', '--list', 'work/*'], { cwd: rig.work, encoding: 'utf8' }).trim(), '')
  assert.match(attempt.brief, /> E2E-LEAD: please create out\.txt in this project\./)

  const leadCall = rig.calls.find((call) => call.decision.tool?.[0] === 'work_dispatch')
  const workerCall = rig.calls.find((call) => call.decision.tool?.[0] === 'work_board')
  for (const name of ['work_dispatch', 'work_forward', 'work_post', 'work_board']) assert.ok(leadCall.toolNames.includes(name), `lead lacks ${name}`)
  for (const name of ['bash', 'write', 'edit', 'subagent', 'send_message', 'work_report']) assert.ok(!leadCall.toolNames.includes(name), `lead has ${name}`)
  for (const name of ['work_report', 'work_ask', 'work_post', 'work_board', 'bash', 'read']) assert.ok(workerCall.toolNames.includes(name), `worker lacks ${name}`)
  for (const name of ['work_dispatch', 'work_forward', 'send_message']) assert.ok(!workerCall.toolNames.includes(name), `worker has ${name}`)
  say(`lead tools: ${leadCall.toolNames.join(', ')}`)
  say(`worker first step: system ${workerCall.system} chars, ${workerCall.toolNames.length} tools, ${workerCall.toolChars} chars of schema`)
  say('PASS')
} catch (error) {
  failed = true
  console.error(error)
  say(`model calls: ${rig.calls.map((call) => call.decision.text ?? call.decision.tool?.[0]).join(' > ')}`)
} finally {
  await rig.close()
  if (keep || failed) say(`kept ${root}`)
  else rmSync(root, { recursive: true, force: true })
}
process.exitCode = failed ? 1 : 0
