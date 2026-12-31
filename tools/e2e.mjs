#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { startRig } from '@soffits/dsh-plugin-sdk/rig'
import { driver } from './driver.mjs'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const keep = process.argv.includes('--keep')
const many = process.argv.includes('--many')
const INTO = many ? 'alpha/' : ''
const root = mkdtempSync(join(tmpdir(), 'dsh-work-e2e-'))
const state = join(root, 'state')
const WORDS = 'E2E-LEAD: please create out.txt in this project.'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const say = (line) => console.log(`[e2e ${new Date().toISOString().slice(11, 19)}] ${line}`)

const helper = driver(root)

function decide(seen) {
  if (seen.all.includes('## Their words')) {
    if (seen.last?.role === 'user' && seen.lastUser.includes('exited 1')) return { tool: ['bash', { command: `echo fixed > ${INTO}out.txt`, description: 'write the file' }] }
    if (!seen.called.includes('work_board')) return { tool: ['work_board', {}] }
    if (!seen.called.includes('bash')) return { tool: ['bash', { command: `echo almost > ${INTO}draft.txt`, description: 'first try' }] }
    if (seen.called.filter((name) => name === 'work_report').length < seen.called.filter((name) => name === 'bash').length) return { tool: ['work_report', { state: 'pass', changed: 'out.txt', checked: 'looked at it' }] }
    return { text: 'WORKER-DONE' }
  }
  if (seen.all.includes('E2E-LEAD')) {
    if (seen.lastUser.includes('is done.')) return { text: 'LEAD-SAW-DONE' }
    if (!seen.called.includes('work_dispatch')) return { tool: ['work_dispatch', { title: 'Write out.txt', task: 'Create out.txt in the project.', areas: [many ? 'alpha' : '.'], done_when: 'out.txt exists.', check: `test -f ${INTO}out.txt`, report: 'What you wrote.' }] }
    return { text: 'LEAD-DISPATCHED' }
  }
  return { text: 'Title' }
}

const rig = await startRig({
  root,
  profile: 'web',
  decide,
  plugins: [{ name: '@soffits/dsh-work', dir: REPO }],
  sources: { 'work-driver': helper.source },
  patch: [
    '- id: work-core',
    '  disabled: false',
    '  config:',
    `    stateDir: ${state}`,
    '- id: work-worker-preset',
    '  disabled: false',
    '- id: work-lead-preset',
    '  disabled: false',
    '- id: work',
    '  disabled: true',
    '- insert:',
    ...helper.rows,
  ],
})
let failed = false
try {
  const repos = many ? [join(rig.work, 'alpha'), join(rig.work, 'beta')] : [rig.work]
  for (const dir of repos) {
    mkdirSync(dir, { recursive: true })
    execFileSync('git', ['init', '-q'], { cwd: dir })
    writeFileSync(join(dir, 'README.md'), 'project\n')
    execFileSync('git', ['add', '-A'], { cwd: dir })
    execFileSync('git', ['-c', 'user.name=e2e', '-c', 'user.email=e2e@example.invalid', 'commit', '-q', '-m', 'start'], { cwd: dir })
  }
  const [home] = repos

  const made = await helper.order({ op: 'create', dir: rig.work })
  say(`project ${made.id === made.lead ? 'without a workspace' : 'on its workspace'}, lead ${made.lead}`)
  await helper.order({ op: 'say', session: made.lead, text: WORDS })
  for (let waited = 0; !rig.calls.some((call) => call.decision.text === 'LEAD-SAW-DONE'); waited += 500) {
    assert.ok(waited < 120_000, 'the lead never heard that the task was done')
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
  assert.equal(source.text, WORDS)
  assert.notEqual(made.id, made.lead, 'the project is not on a workspace')
  assert.deepEqual(JSON.parse(task.sources), [source.id])
  assert.deepEqual(evidence, [1, 0])
  assert.deepEqual(events, ['project', 'dispatch', 'begin', 'brief', 'report', 'check', 'report', 'check', 'settle', 'post', 'wake'])
  assert.notEqual(attempt.dir, rig.work)
  assert.equal(readFileSync(join(home, 'out.txt'), 'utf8'), 'fixed\n')
  assert.ok(!existsSync(attempt.dir), 'the worktree of a landed task is still there')
  const landed = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: home, encoding: 'utf8' }).trim()
  assert.equal(task.landed, many ? `alpha@${landed.slice(0, 12)}` : landed)
  if (many) {
    assert.equal(execFileSync('git', ['log', '--oneline'], { cwd: repos[1], encoding: 'utf8' }).trim().split('\n').length, 1)
    assert.match(attempt.brief, /Your folder holds your own working copy of: alpha\./)
  }
  assert.equal(task.landed, attempt.head)
  assert.equal(execFileSync('git', ['branch', '--list', 'work/*'], { cwd: home, encoding: 'utf8' }).trim(), '')
  assert.match(attempt.brief, /> E2E-LEAD: please create out\.txt in this project\./)

  const leadCall = rig.calls.find((call) => call.decision.tool?.[0] === 'work_dispatch')
  const workerCall = rig.calls.find((call) => call.decision.tool?.[0] === 'work_board')
  for (const name of ['work_dispatch', 'work_forward', 'work_post', 'work_board']) assert.ok(leadCall.toolNames.includes(name), `lead lacks ${name}`)
  for (const name of ['bash', 'write', 'edit', 'subagent', 'send_message', 'work_report']) assert.ok(!leadCall.toolNames.includes(name), `lead has ${name}`)
  for (const name of ['work_report', 'work_ask', 'work_post', 'work_board', 'bash', 'read']) assert.ok(workerCall.toolNames.includes(name), `worker lacks ${name}`)
  for (const name of ['work_dispatch', 'work_forward', 'send_message', 'subagent', 'ask_user_question']) assert.ok(!workerCall.toolNames.includes(name), `worker has ${name}`)
  assert.match(leadCall.systemText, /You lead one project in this session/)
  assert.match(workerCall.systemText, /You do one piece of work in this session/)
  say(`lead tools: ${leadCall.toolNames.join(', ')}`)
  say(`worker tools: ${workerCall.toolNames.join(', ')}`)
  say(`worker first step: system ${workerCall.system} chars, ${workerCall.toolNames.length} tools, ${workerCall.toolChars} chars of schema; lead: system ${leadCall.system} chars, ${leadCall.toolChars} chars of schema`)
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
