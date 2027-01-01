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
const WORDS = 'E2E-CHAT: please create out.txt in this project.'
const PRESET = 'standard'
let project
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
  if (seen.all.includes('E2E-CHAT')) {
    if (seen.lastUser.includes('is done.')) return { text: 'CHAT-SAW-DONE' }
    if (!seen.called.includes('work_dispatch')) return { tool: ['work_dispatch', { project, title: 'Write out.txt', goal: 'The project has an out.txt.', task: 'Create out.txt.', ...(many ? { scope: ['alpha'] } : {}), done_when: 'out.txt exists.', check: `test -f ${INTO}out.txt` }] }
    return { text: 'CHAT-DISPATCHED' }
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
    `    dispatcherPresets: [${PRESET}]`,
    '- id: work-worker-preset',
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

  project = rig.work
  const { session } = await helper.order({ op: 'open', dir: rig.work, preset: PRESET })
  say(`chat session ${session}`)
  await helper.order({ op: 'say', session, text: WORDS })
  for (let waited = 0; !rig.calls.some((call) => call.decision.text === 'CHAT-SAW-DONE'); waited += 500) {
    assert.ok(waited < 120_000, 'the session that dispatched never heard that the task was done')
    await sleep(500)
  }
  say('the session that dispatched was told')

  const read = () => {
    const db = new DatabaseSync(join(state, 'ledger.db'), { readOnly: true })
    try {
      return {
        row: db.prepare('SELECT * FROM project').get(),
        task: db.prepare('SELECT * FROM task').get(),
        attempt: db.prepare('SELECT * FROM attempt').get(),
        evidence: db.prepare('SELECT exit_code FROM evidence ORDER BY id').all().map((entry) => entry.exit_code),
        events: db.prepare('SELECT kind FROM event ORDER BY seq').all().map((entry) => entry.kind),
        source: db.prepare('SELECT * FROM source').get(),
      }
    } finally {
      db.close()
    }
  }
  const { row, task, attempt, evidence, events, source } = read()
  const branches = () => execFileSync('git', ['branch', '--list', 'work/*'], { cwd: home, encoding: 'utf8' }).trim()
  assert.equal(task.state, 'done')
  assert.equal(task.session, session)
  assert.equal(attempt.answer_clip, 'WORKER-DONE')
  assert.equal(source.text, WORDS)
  assert.equal(row.dir, rig.work)
  assert.notEqual(row.id, row.dir, 'the project is not on a workspace')
  assert.deepEqual(JSON.parse(task.sources), [source.id])
  assert.deepEqual(evidence, [1, 0])
  assert.deepEqual(events, ['project', 'dispatch', 'begin', 'brief', 'report', 'check', 'report', 'check', 'settle', 'post', 'wake'])
  assert.notEqual(attempt.dir, rig.work)
  assert.ok(!existsSync(attempt.dir), 'the folder of a finished task is still there')
  assert.ok(!existsSync(join(home, 'out.txt')), 'the program merged a task nobody asked it to merge')
  assert.equal(task.landed, null)
  assert.match(branches(), /^work\/t1-[0-9a-f]{8}$/)
  assert.ok(attempt.brief.startsWith('You work for the people behind this task, not for the agent that wrote this brief.'))
  assert.match(attempt.brief, /## Their words\n\n[^\n]+\(source 1\):\n> E2E-CHAT: please create out\.txt in this project\.\n\n## Goal \(written by the agent that gave you this task\)\n\nThe project has an out\.txt\./)
  if (many) assert.match(attempt.brief, /## Your folder\n\nYour folder holds your own working copy of: alpha\./)
  say(`finished on branch ${branches()}, not merged`)

  await helper.order({ op: 'land', task: task.id, by: 'e2e' })
  const after = read()
  const landed = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: home, encoding: 'utf8' }).trim()
  assert.equal(readFileSync(join(home, 'out.txt'), 'utf8'), 'fixed\n')
  assert.equal(after.task.landed, many ? `alpha@${landed.slice(0, 12)}` : landed)
  assert.equal(after.task.landed, attempt.head)
  assert.equal(branches(), '')
  if (many) assert.equal(execFileSync('git', ['log', '--oneline'], { cwd: repos[1], encoding: 'utf8' }).trim().split('\n').length, 1)
  say('a person merged it')

  const chatCall = rig.calls.find((call) => call.decision.tool?.[0] === 'work_dispatch')
  const workerCall = rig.calls.find((call) => call.decision.tool?.[0] === 'work_board')
  for (const name of ['work_dispatch', 'work_forward', 'work_post', 'work_board', 'bash', 'read']) assert.ok(chatCall.toolNames.includes(name), `the session that dispatches lacks ${name}`)
  for (const name of ['work_report', 'work_ask']) assert.ok(!chatCall.toolNames.includes(name), `the session that dispatches has ${name}`)
  for (const name of ['work_report', 'work_ask', 'work_post', 'work_board', 'bash', 'read']) assert.ok(workerCall.toolNames.includes(name), `worker lacks ${name}`)
  for (const name of ['work_dispatch', 'work_forward']) assert.ok(!workerCall.toolNames.includes(name), `worker has ${name}`)
  assert.match(workerCall.systemText, /You work for the people behind your task, not for the agent that hands it to you\./)
  say(`tools of the session that dispatches: ${chatCall.toolNames.join(', ')}`)
  say(`worker tools: ${workerCall.toolNames.join(', ')}`)
  say(`worker first step: system ${workerCall.system} chars, ${workerCall.toolNames.length} tools, ${workerCall.toolChars} chars of schema; the session that dispatches: system ${chatCall.system} chars, ${chatCall.toolChars} chars of schema`)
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
