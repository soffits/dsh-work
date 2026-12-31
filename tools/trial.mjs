#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { startRig } from '@soffits/dsh-plugin-sdk/rig'
import { driver } from './driver.mjs'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const POLL_MS = 2000
const QUIET_MS = 20_000
const FINAL = ['done', 'review', 'failed', 'blocked']
const { values } = parseArgs({
  options: {
    project: { type: 'string' },
    words: { type: 'string' },
    route: { type: 'string' },
    plugin: { type: 'string', multiple: true, default: [] },
    patch: { type: 'string' },
    minutes: { type: 'string', default: '30' },
    root: { type: 'string' },
    profile: { type: 'string', default: 'web' },
  },
})
if (!values.project || !values.words || !values.route) {
  console.error('usage: trial.mjs --project <git folder> --words <file with the person\'s message> --route provider/model[@effort] [--plugin name=folder]... [--patch rows.yml] [--minutes 30] [--root folder] [--profile web|acp]')
  process.exit(2)
}

const root = values.root ? resolve(values.root) : mkdtempSync(join(tmpdir(), 'dsh-work-trial-'))
mkdirSync(root, { recursive: true })
const state = join(root, 'state')
const project = resolve(values.project)
const words = readFileSync(values.words, 'utf8').trim()
const [path, effort] = values.route.split('@')
const provider = path.slice(0, path.indexOf('/'))
const model = path.slice(path.indexOf('/') + 1)
const started = Date.now()
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const say = (line) => console.log(`[${String(Math.round((Date.now() - started) / 1000)).padStart(4)}s] ${line}`)
const git = (...args) => execFileSync('git', ['-C', project, ...args], { encoding: 'utf8' }).trim()

const helper = driver(root)

function read() {
  const db = new DatabaseSync(join(state, 'ledger.db'), { readOnly: true })
  try {
    const all = (sql) => db.prepare(sql).all()
    return { tasks: all('SELECT * FROM task ORDER BY id'), attempts: all('SELECT * FROM attempt ORDER BY id'), evidence: all('SELECT * FROM evidence ORDER BY id'), posts: all('SELECT * FROM post ORDER BY id'), asks: all('SELECT * FROM ask ORDER BY id'), events: all('SELECT * FROM event ORDER BY seq'), sources: all('SELECT * FROM source ORDER BY id') }
  } finally {
    db.close()
  }
}

const base = git('rev-parse', 'HEAD')
const rig = await startRig({
  root,
  profile: values.profile,
  decide: () => ({ text: 'Title' }),
  env: { DSH_PERMISSION_MODE: 'danger-full-access' },
  plugins: [{ name: '@soffits/dsh-work', dir: REPO }, ...values.plugin.map((entry) => ({ name: entry.slice(0, entry.indexOf('=')), dir: resolve(entry.slice(entry.indexOf('=') + 1)) }))],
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
    '- id: agent-default-model',
    '  config:',
    `    provider: ${provider}`,
    `    model: ${model}`,
    ...(effort ? [`    reasoningEffort: ${effort}`] : []),
    '- insert:',
    ...(values.profile === 'acp' ? ['    - id: agent-preset-registry', "      name: '@deepseek-ai/dsh-agent-preset-registry'"] : []),
    ...helper.rows,
    ...(values.patch ? readFileSync(values.patch, 'utf8').split('\n') : []),
  ],
})
say(`home ${root}`)
let seen = 0
let outcome = 'deadline'
try {
  const made = await helper.order({ op: 'create', dir: project })
  say(`project ${made.id}, lead ${made.lead}`)
  await helper.order({ op: 'say', session: made.lead, text: words })
  say('the words are with the lead')
  const deadline = started + Number(values.minutes) * 60_000
  let quietSince
  while (Date.now() < deadline) {
    await sleep(POLL_MS)
    const now = read()
    for (const event of now.events.slice(seen)) say(`${event.kind} ${event.refs}`)
    seen = now.events.length
    const running = helper.running()
    const settled = now.tasks.every((task) => FINAL.includes(task.state)) && now.asks.every((ask) => ask.state !== 'open')
    if (running || !settled) quietSince = undefined
    else quietSince ??= Date.now()
    if (quietSince !== undefined && Date.now() - quietSince > QUIET_MS) {
      outcome = 'quiet'
      break
    }
  }
} catch (error) {
  outcome = `error: ${error.message}`
  console.error(error)
} finally {
  const ledger = existsSync(join(state, 'ledger.db')) ? read() : undefined
  const sessions = [...rig.logs()].map(([id, lines]) => {
    const count = (type) => lines.filter((line) => line.type === type).length
    const usage = lines.filter((line) => line.type === 'step/end').map((line) => line.data?.usage).filter(Boolean)
    const sum = (key) => usage.reduce((total, row) => total + (row[key] ?? 0), 0)
    const ends = lines.filter((line) => line.type === 'turn/end').map((line) => line.data?.reason?.error?.message ?? line.data?.reason?.kind)
    return { id, ends, turns: count('turn/start'), steps: count('step/start'), toolCalls: count('tool/call'), usageKeys: [...new Set(usage.flatMap((row) => Object.keys(row)))], input: sum('inputTokens'), cached: sum('cachedInputTokens'), output: sum('outputTokens') }
  })
  const result = { outcome, seconds: Math.round((Date.now() - started) / 1000), route: values.route, base, head: git('rev-parse', 'HEAD'), files: git('diff', '--stat', base, 'HEAD'), ledger, sessions }
  writeFileSync(join(root, 'trial.json'), JSON.stringify(result, null, 2))
  for (const session of sessions) say(`${session.id.slice(0, 16)}: ${session.turns} turns, ${session.steps} steps, ${session.toolCalls} tool calls; ended ${session.ends.join(' | ').slice(0, 200)}`)
  say(`${outcome}; ${ledger?.tasks.map((task) => `t${task.id} ${task.state}`).join(', ') ?? 'no ledger'}; written to ${join(root, 'trial.json')}`)
  await rig.close()
}
