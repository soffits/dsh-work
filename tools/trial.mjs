#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parseArgs } from 'node:util'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { startRig } from '@soffits/dsh-plugin-sdk/rig'
import { driver } from './driver.mjs'
import { record, reposIn, setupOf, suites } from './record.mjs'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const SDK = dirname(dirname(fileURLToPath(import.meta.resolve('@soffits/dsh-plugin-sdk/rig'))))
const POLL_MS = 2000
const QUIET_MS = 20_000
const FINAL = ['done', 'review', 'failed', 'blocked']
const ARMS = ['chat', 'solo', 'split']
const PRESET = 'standard'
const SCRIPTED = 'rig/m1'
const { values } = parseArgs({
  options: {
    project: { type: 'string' },
    desk: { type: 'string' },
    words: { type: 'string' },
    route: { type: 'string' },
    arm: { type: 'string', default: 'chat' },
    pieces: { type: 'string' },
    items: { type: 'string' },
    suites: { type: 'string' },
    script: { type: 'string' },
    answer: { type: 'string', default: 'The request is all there is. Choose what can be undone and say what you chose.' },
    person: { type: 'string', default: 'person' },
    plugin: { type: 'string', multiple: true, default: [] },
    patch: { type: 'string' },
    minutes: { type: 'string', default: '30' },
    root: { type: 'string' },
    profile: { type: 'string', default: 'web' },
  },
})
const usage = `usage: trial.mjs --project <folder> --words <file with the person's message> (--route provider/model[@effort] | --script <module that exports decide(seen)>)
  [--arm chat|solo|split] [--pieces pieces.json] [--items items.json] [--suites suites.json] [--answer <what every question is answered with>] [--person name]
  [--plugin name=folder]... [--patch rows.yml] [--minutes 30] [--root folder] [--profile web|acp] [--desk folder]

  chat   the words go to one standard session that has the dispatch tools and decides what to give out (the core as it is)
  solo   the words go to one standard session in the project folder; no core
  split  the pieces of --pieces are dispatched as they are, at once; the session that dispatches stays on the scripted model and decides nothing
  At the end every finished task is merged into the project folder the way a person does it on the page, before the items and suites run.
  --items  checks run in the project folder at the end, each { id, title, repo, check }; with { areas } they also bound what solo may write
  --suites whole test suites run in the project folder at the very end, each { name, command, known }: known lists the tests that failed before the run
  --desk   the folder the session that gets the words is opened in, when it is not the project folder (chat and split); its instruction files are that session's alone
  --script a dry run: every session runs on the scripted model that module drives; no --route needed`
if (!values.project || !values.words || (!values.route && !values.script) || !ARMS.includes(values.arm) || (values.arm === 'split' && !values.pieces)) {
  console.error(usage)
  process.exit(2)
}

const arm = values.arm
const root = values.root ? resolve(values.root) : mkdtempSync(join(tmpdir(), 'dsh-work-trial-'))
mkdirSync(root, { recursive: true })
const state = join(root, 'state')
const project = resolve(values.project)
const desk = values.desk && values.arm !== 'solo' ? resolve(values.desk) : project
const words = readFileSync(values.words, 'utf8').trim()
const route = values.route ?? SCRIPTED
const [path, effort] = route.split('@')
const provider = path.slice(0, path.indexOf('/'))
const model = path.slice(path.indexOf('/') + 1)
const json = (file) => (file ? JSON.parse(readFileSync(file, 'utf8')) : [])
const pieces = json(values.pieces)
const items = json(values.items)
const wholeSuites = json(values.suites)
const extraPlugins = values.plugin.map((entry) => ({ name: entry.slice(0, entry.indexOf('=')), dir: resolve(entry.slice(entry.indexOf('=') + 1)) }))
const extraPatch = values.patch ? readFileSync(values.patch, 'utf8') : undefined
const scripted = values.script ? (await import(pathToFileURL(resolve(values.script)).href)).decide : () => ({ text: 'Noted.' })
const decide = values.arm === 'split' ? (seen) => (seen.toolNames.includes('work_dispatch') ? { text: 'Noted.' } : scripted(seen)) : scripted
const started = Date.now()
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const say = (line) => console.log(`[${String(Math.round((Date.now() - started) / 1000)).padStart(4)}s] ${line}`)
const isRepo = (dir) => existsSync(join(dir, '.git'))
const repoNames = isRepo(project) ? [''] : [...new Set(items.map((item) => item.repo).filter((repo) => repo && isRepo(join(project, repo))))]

const helper = driver(root, { core: arm !== 'solo' })
const quietGit = join(root, 'gitconfig')
writeFileSync(quietGit, '[user]\n\tname = trial\n\temail = trial@example.invalid\n')
mkdirSync(join(root, 'no-gh'), { recursive: true })

function read() {
  if (!existsSync(join(state, 'ledger.db'))) return undefined
  const db = new DatabaseSync(join(state, 'ledger.db'), { readOnly: true })
  try {
    const all = (sql) => db.prepare(sql).all()
    return { tasks: all('SELECT * FROM task ORDER BY id'), attempts: all('SELECT * FROM attempt ORDER BY id'), evidence: all('SELECT * FROM evidence ORDER BY id'), posts: all('SELECT * FROM post ORDER BY id'), asks: all('SELECT * FROM ask ORDER BY id'), events: all('SELECT * FROM event ORDER BY seq'), sources: all('SELECT * FROM source ORDER BY id') }
  } finally {
    db.close()
  }
}

const base = reposIn(project, repoNames)
const everyone = values.script === undefined && arm !== 'split'
const rig = await startRig({
  root,
  profile: values.profile,
  decide,
  env: { DSH_PERMISSION_MODE: 'danger-full-access', GIT_CONFIG_GLOBAL: quietGit, GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: 'false', GH_CONFIG_DIR: join(root, 'no-gh'), GH_TOKEN: '', GITHUB_TOKEN: '' },
  plugins: [{ name: '@soffits/dsh-work', dir: REPO }, { name: '@soffits/dsh-plugin-sdk', dir: SDK, bundle: false }, ...extraPlugins],
  sources: { 'work-driver': helper.source },
  patch: [
    '- id: work-core',
    `  disabled: ${arm === 'solo'}`,
    '  config:',
    `    stateDir: ${state}`,
    `    dispatcherPresets: [${PRESET}]`,
    '- id: work-worker-preset',
    `  disabled: ${arm === 'solo'}`,
    '- id: work',
    '  disabled: true',
    ...(everyone ? ['- id: agent-default-model', '  config:', `    provider: ${provider}`, `    model: ${model}`, ...(effort ? [`    reasoningEffort: ${effort}`] : [])] : []),
    '- insert:',
    ...(values.profile === 'acp' ? ['    - id: agent-preset-registry', "      name: '@deepseek-ai/dsh-agent-preset-registry'"] : []),
    ...helper.rows,
    ...(extraPatch ? extraPatch.split('\n') : []),
  ],
})
say(`home ${root}; arm ${arm}; ${values.script ? `scripted by ${values.script}` : route}`)
const roles = new Map()
const answered = new Set()
let seen = 0
let outcome = 'deadline'
let saidAt
const merged = []
try {
  const { session } = await helper.order({ op: 'open', dir: desk, preset: PRESET })
  roles.set(session, arm === 'solo' ? 'solo' : 'dispatcher')
  saidAt = Date.now()
  await helper.order({ op: 'say', session, text: words })
  say(`the words are with one standard session, ${session}${arm === 'solo' ? '' : ', which has the dispatch tools'}`)
  if (arm === 'split') {
    for (let waited = 0; (await helper.order({ op: 'people', session })).length === 0; waited += 500) {
      if (waited > 60_000) throw new Error('the words never reached the session')
      await sleep(500)
    }
    for (const { done_when: doneWhen, report: _report, ...piece } of pieces) {
      const result = await helper.order({ op: 'dispatch', session, piece: { project, goal: doneWhen ?? piece.title, ...piece, ...(doneWhen === undefined ? {} : { doneWhen }), ...(values.script ? {} : { route }) } })
      say(`piece "${piece.title}": task ${result.task} ${result.state}`)
    }
  }
  const deadline = started + Number(values.minutes) * 60_000
  let quietSince
  while (Date.now() < deadline) {
    await sleep(POLL_MS)
    const now = read()
    for (const event of (now?.events ?? []).slice(seen)) say(`${event.kind} ${event.refs}`)
    seen = now?.events.length ?? 0
    for (const ask of (now?.asks ?? []).filter((row) => row.state === 'open' && !answered.has(row.id))) {
      answered.add(ask.id)
      await helper.order({ op: 'answer', ask: ask.id, by: values.person, text: values.answer })
      say(`question ${ask.id} got the fixed answer`)
    }
    const running = helper.running()
    const begun = arm === 'solo' || (now !== undefined && now.tasks.length > 0) || Date.now() - saidAt > 3 * QUIET_MS
    const settled = now === undefined || (now.tasks.every((task) => FINAL.includes(task.state)) && now.asks.every((ask) => ask.state !== 'open'))
    if (running || !settled || !begun) quietSince = undefined
    else quietSince ??= Date.now()
    if (quietSince !== undefined && Date.now() - quietSince > QUIET_MS) {
      outcome = 'quiet'
      break
    }
  }
  for (const task of read()?.tasks ?? []) {
    if (task.state !== 'done' || task.landed !== null) continue
    try {
      const done = await helper.order({ op: 'land', task: task.id, by: values.person })
      merged.push({ task: task.id, landed: done.landed ?? null })
    } catch (error) {
      merged.push({ task: task.id, refused: error.message.split('\n')[0] })
    }
    say(`merge of task ${task.id}: ${merged.at(-1).refused ?? merged.at(-1).landed ?? 'nothing to merge'}`)
  }
} catch (error) {
  outcome = `error: ${error.message}`
  console.error(error)
} finally {
  const ledger = read()
  for (const attempt of ledger?.attempts ?? []) if (attempt.session !== null) roles.set(attempt.session, `task ${attempt.task}`)
  let result
  try {
    result = record({ arm, route: values.script ? `scripted (${values.script})` : route, outcome, started, saidAt, project, base, ledger, logs: rig.logs(), roles, items, areas: items.flatMap((item) => item.areas ?? []), asked: answered.size })
    result.setup = setupOf(REPO, [{ name: '@soffits/dsh-plugin-sdk', dir: SDK }, ...extraPlugins], extraPatch)
    result.merged = merged
  } catch (error) {
    console.error(error)
    result = { arm, outcome: `${outcome}; the record failed: ${error.message}`, ledger }
  }
  await rig.close()
  if (wholeSuites.length > 0) {
    say(`${wholeSuites.length} whole suites in the project folder`)
    result.suites = suites(wholeSuites, project)
    for (const suite of result.suites) say(`suite ${suite.name}: ${suite.passed} passed, ${suite.failed} failed, ${suite.fresh.length} that did not fail before; ${suite.seconds} s`)
  }
  writeFileSync(join(root, 'trial.json'), JSON.stringify(result, null, 2))
  for (const session of result.sessions ?? []) if (session.role !== 'other') say(`${session.role}: ${session.turns} turns, ${session.steps} steps, ${session.toolCalls} tool calls, ${session.tokens.contextSummed} context tokens; ended ${session.ends.join(' | ').slice(0, 160)}`)
  for (const item of result.items ?? []) say(`item ${item.id}: ${item.inProject ? 'passes in the project' : item.anywhere ? 'passes only in a worker folder' : 'fails'}`)
  say(`${outcome}; ${ledger?.tasks.map((task) => `t${task.id} ${task.state}`).join(', ') ?? 'no ledger'}; to last settle ${result.secondsToLastSettle ?? '?'} s; ${result.together?.most ?? 0} at once at most; outside the write areas: ${result.outside?.length ?? '?'}; written to ${join(root, 'trial.json')}`)
}
