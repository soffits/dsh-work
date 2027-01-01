#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startRig } from '@soffits/dsh-plugin-sdk/rig'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const SDK = dirname(dirname(fileURLToPath(import.meta.resolve('@soffits/dsh-plugin-sdk/rig'))))
const root = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'dsh-work-look-'))
mkdirSync(root, { recursive: true })
const state = join(root, 'state')
const commands = join(root, 'command.json')
const boardFile = join(root, 'board.mjs')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const say = (line) => console.log(`[look ${new Date().toISOString().slice(11, 19)}] ${line}`)

const DRIVER = `import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createSession, defaultModelOf, resolveAgent, selectSessionModel, sessionModelOf } from '@soffits/dsh-plugin-sdk/channel'
export const name = 'look-driver'
export const inject = ['workCore']
export function apply(ctx) {
  const file = ${JSON.stringify(commands)}
  const run = async (command) => {
    if (command.op === 'create') return ctx.workCore.create({ dir: command.dir })
    if (command.op === 'open') {
      const made = await createSession(ctx, { cwd: command.dir, preset: command.preset, warn: (message) => ctx.logger('look-driver').warn(message) })
      return { session: made.session?.id ?? made.id }
    }
    if (command.op === 'tasks') return ctx.workCore.overview(command.project).tasks.map((task) => ({ title: task.title, state: task.state, session: task.attempts.at(-1)?.session ?? null }))
    const agent = await resolveAgent(ctx, command.session)
    const selection = (await sessionModelOf(ctx, command.session)) ?? defaultModelOf(ctx)
    if (selection !== undefined) await selectSessionModel(ctx, agent, selection)
    agent.followup({ id: randomUUID(), role: 'user', content: [{ type: 'text', text: command.text }], source: { kind: 'user', principal: { name: command.person } } })
    return { sent: true }
  }
  const wait = { name: 'look_wait', description: 'Keep working for a while.', parameters: { type: 'object', properties: {}, additionalProperties: false }, output: { schema: { type: 'object' }, render: () => [{ type: 'text', text: 'still working' }] }, execute: () => new Promise((resolve) => setTimeout(() => resolve({ ok: true }), 240000)) }
  const give = (agent) => { agent.ctx.effect(() => agent.ctx.tools.register(wait), 'look: wait') }
  ctx.on('agent/created', ({ agent }) => give(agent))
  const timer = setInterval(() => {
    if (!existsSync(file)) return
    const command = JSON.parse(readFileSync(file, 'utf8'))
    rmSync(file)
    run(command).then((result) => writeFileSync(file + '.done', JSON.stringify(result)), (error) => writeFileSync(file + '.done', JSON.stringify({ error: String(error?.stack ?? error) })))
  }, 100)
  ctx.effect(() => () => clearInterval(timer))
}
`

const day = new Date().toISOString().slice(0, 10)
const BOARD = `const args = process.argv.slice(2)
const said = (time, author, text) => ({ time: '${day}T' + time + ':00Z', author, text })
const open = [
  { number: '31', kind: 'issue', title: 'Renew the domain before it lapses', status: 'needs-owner', participants: ['owner'], next: '${day}', labels: ['site'], created: '${day}', comments: [said('08:10', 'owner', 'Which registrar holds it now?')] },
  { number: '28', kind: 'issue', title: 'Photo archive: sort 2019 by trip', status: 'doing', participants: ['owner'], labels: ['photos'], created: '${day}', comments: [said('07:40', 'owner', 'Start with the summer folder.')] },
  { number: '25', kind: 'issue', title: 'Quarterly numbers for the workshop', status: 'waiting', participants: ['owner'], labels: [], created: '${day}', comments: [] },
]
const topics = [{ id: 'general', number: 1, kind: 'topic', title: 'general', created: '${day}', participants: ['owner'], comments: [said('07:00', 'owner', 'Morning.')] }]
if (args[0] === 'agents') console.log('[]')
else if (args[0] === 'list') console.log(JSON.stringify({ today: '${day}', entries: args.includes('--topics') ? topics : args.includes('--closed') || args.includes('--rooms') ? [] : open }))
else console.log(JSON.stringify({ deliveries: [] }))
`

const TASKS = [
  { key: 'Node 22', title: 'Bump the build to Node 22', goal: 'The build runs on Node 22.', task: 'Raise the build and its CI image to Node 22.', scope: ['package.json', '.ci'], done_when: 'The build runs on Node 22.', check: 'test -f package.json' },
  { key: 'dark theme', title: 'Dark theme for the docs pages', goal: 'The docs follow the system theme.', task: 'Give the docs pages a dark theme that follows the system setting.', scope: ['docs/theme'], done_when: 'The docs follow the system theme.', check: 'test -f docs/theme/dark.css' },
  { key: 'inline', title: 'Inline the CSS at build time', goal: 'Pages render without a separate CSS request.', task: 'Try inlining the critical CSS at build time.', scope: ['build'], done_when: 'Pages render without a separate CSS request.', check: 'false' },
  { key: 'sitemap', title: 'Rewrite the sitemap builder', goal: 'Every public route is in the sitemap once.', task: 'Rebuild the sitemap from the new routes table.', scope: ['src/sitemap'], done_when: 'Every public route is in the sitemap once.', check: 'true' },
  { key: 'thumbnails', title: 'Move the image pipeline to sharp', goal: 'Thumbnails come out of sharp.', task: 'Replace the old resizer with sharp for thumbnails.', scope: ['src/images'], done_when: 'Thumbnails come out of sharp.', check: 'true' },
  { key: 'empty states', title: 'Empty states for the list pages', goal: 'No list page is blank when empty.', task: 'Give each list page a line for when it has nothing to show.', scope: ['docs/empty.md'], done_when: 'No list page is blank when empty.', check: 'true' },
  { key: 'redirects', title: 'Redirects for the old blog paths', goal: 'Every old blog path answers with a redirect.', task: 'Add redirects from the old blog paths to the new ones.', scope: ['src/sitemap/redirects.json'], done_when: 'Every old blog path answers with a redirect.', check: 'true' },
]
const SETUP = [
  { key: 'preview', title: 'A preview for every branch', goal: 'A pushed branch gets a preview.', task: 'Give every branch a preview build.', scope: ['.ci/preview'], done_when: 'A pushed branch gets a preview.', check: 'test -f .ci/preview/build.sh' },
  { key: 'lint', title: 'Lint and format on commit', goal: 'A commit with a lint fault is refused.', task: 'Add lint and format checks that run on commit.', scope: ['.lint'], done_when: 'A commit with a lint fault is refused.', check: 'test -f .lint/rules' },
]
const BANK = { key: 'split rows', title: 'Import bank CSV with split rows', goal: 'A split row imports as its parts.', task: 'Read the bank export, split rows included.', scope: ['src/import'], done_when: 'A split row imports as its parts.', check: 'true' }

const once = (seen, steps) => steps.find(([name]) => !seen.called.includes(name))?.[1]
const worker = {
  'Node 22': (seen) => once(seen, [
    ['bash', { tool: ['bash', { command: 'mkdir -p .ci && echo node:22 > .ci/image && echo \'{"engines":{"node":">=22"}}\' > package.json', description: 'raise the engine' }] }],
    ['work_report', { tool: ['work_report', { state: 'pass', changed: 'package.json, .ci/image', checked: 'the build on Node 22' }] }],
  ]) ?? { text: 'Raised to Node 22.' },
  'dark theme': (seen) => once(seen, [
    ['bash', { tool: ['bash', { command: 'mkdir -p docs/theme && echo ":root{color-scheme:light dark}" > docs/theme/dark.css && echo "samples stay light" > NOTES.txt', description: 'write the theme' }] }],
    ['work_report', { tool: ['work_report', { state: 'pass', changed: 'docs/theme/dark.css', checked: 'three pages in both themes' }] }],
  ]) ?? { text: 'Theme written.' },
  'empty states': (seen) => once(seen, [['work_report', { tool: ['work_report', { state: 'issues', changed: 'docs/empty.md', checked: 'the list pages', open: 'The search page has no empty state yet.' }] }]]) ?? { text: 'Two of three pages done.' },
  inline: (seen) => once(seen, [
    ['work_post', { tool: ['work_post', { kind: 'dead-end', text: 'Tried inlining the CSS at build time: pages got 40% larger, backed out.' }] }],
    ['work_report', { tool: ['work_report', { state: 'pass', changed: 'nothing kept', checked: 'page sizes' }] }],
  ]) ?? { text: 'Backed out.' },
  sitemap: (seen) => once(seen, [['work_post', { tool: ['work_post', { kind: 'finding', text: 'The routes table lists 212 public routes; 9 of them are aliases of each other.' }] }]]) ?? { tool: ['look_wait', {}] },
  thumbnails: (seen) => once(seen, [
    ['work_post', { tool: ['work_post', { kind: 'finding', text: 'sharp 0.34 drops the libvips flag we used; the resize options moved to `fit`.' }] }],
    ['work_ask', { tool: ['work_ask', { question: 'The old thumbnails are 320 px wide. Keep that width, or go to 480 as the new layout uses?', options: ['Keep 320', 'Use 480', 'Both'] }] }],
  ]) ?? { text: 'Waiting for the width.' },
  redirects: () => ({ tool: ['look_wait', {}] }),
  preview: (seen) => once(seen, [
    ['bash', { tool: ['bash', { command: 'mkdir -p .ci/preview && echo "build the branch" > .ci/preview/build.sh', description: 'add the preview build' }] }],
    ['work_report', { tool: ['work_report', { state: 'pass', changed: '.ci/preview/build.sh', checked: 'a branch build' }] }],
  ]) ?? { text: 'Previews are on.' },
  lint: (seen) => once(seen, [
    ['bash', { tool: ['bash', { command: 'mkdir -p .lint && echo "no-unused" > .lint/rules', description: 'add the rules' }] }],
    ['work_report', { tool: ['work_report', { state: 'pass', changed: '.lint/rules', checked: 'a commit with a fault' }] }],
  ]) ?? { text: 'Lint is on.' },
  'split rows': (seen) => once(seen, [['work_ask', { tool: ['work_ask', { question: 'The check needs the network to fetch the rate table. Allow it for this task?', options: ['Allow', 'No'] }] }]]) ?? { text: 'Waiting for the answer.' },
}

const DIRS = {}
const fields = ({ key: _key, ...task }, project) => ({ project, ...task })

function decide(seen) {
  const brief = seen.all.includes('## Their words')
  const key = brief ? [...TASKS, ...SETUP, BANK].find((task) => seen.all.includes(`: ${task.title}\n`))?.key : undefined
  if (seen.toolNames.length === 0) return { text: key ? [...TASKS, ...SETUP, BANK].find((task) => task.key === key).title : seen.all.includes('bank') ? 'Bank imports' : seen.all.includes('new site') ? 'Site on the new layout' : 'Notes' }
  if (key !== undefined) return worker[key](seen)
  const given = seen.called.filter((name) => name === 'work_dispatch').length
  if (seen.all.includes('bank')) return given === 0 ? { tool: ['work_dispatch', fields(BANK, DIRS.ledger)] } : { text: 'One piece is out.' }
  if (seen.all.includes('new layout')) {
    if (given < SETUP.length + TASKS.length) return { tool: ['work_dispatch', fields(TASKS[given - SETUP.length], DIRS.atlas)] }
    if (!seen.called.includes('work_post')) return { tool: ['work_post', { project: DIRS.atlas, kind: 'note', text: 'The sitemap and the redirects both read the routes table; agree on the board who changes it.' }] }
    return { text: 'The pieces are out.' }
  }
  if (seen.all.includes('new site')) return given < SETUP.length ? { tool: ['work_dispatch', fields(SETUP[given], DIRS.atlas)] } : { text: 'The repo is set up.' }
  return { text: 'Nothing to do yet.' }
}

writeFileSync(boardFile, BOARD)
const rig = await startRig({
  root,
  profile: 'web',
  decide,
  plugins: [{ name: '@soffits/dsh-work', dir: REPO }, { name: '@soffits/dsh-plugin-sdk', dir: SDK }],
  sources: { 'look-driver': DRIVER },
  patch: [
    '- id: work',
    '  config:',
    `    command: [${JSON.stringify(process.execPath)}, ${JSON.stringify(boardFile)}]`,
    `    dataDir: ${join(root, 'marks')}`,
    '    names:',
    '      owner: Mara',
    '- id: work-core',
    '  disabled: false',
    '  config:',
    `    stateDir: ${state}`,
    '    dispatcherPresets: [standard]',
    '- id: work-worker-preset',
    '  disabled: false',
    '- insert:',
    '    - id: look-driver',
    '      name: look-driver',
  ],
})

async function command(value, waitMs = 60_000) {
  rmSync(`${commands}.done`, { force: true })
  writeFileSync(commands, JSON.stringify(value))
  for (let waited = 0; !existsSync(`${commands}.done`); waited += 200) {
    if (waited > waitMs) throw new Error(`the driver did not answer ${value.op}`)
    await sleep(200)
  }
  const result = JSON.parse(readFileSync(`${commands}.done`, 'utf8'))
  if (result.error) throw new Error(result.error)
  return result
}

function repo(name) {
  const dir = join(root, 'code', name)
  mkdirSync(dir, { recursive: true })
  execFileSync('git', ['init', '-q'], { cwd: dir })
  writeFileSync(join(dir, 'README.md'), `${name}\n`)
  execFileSync('git', ['add', '-A'], { cwd: dir })
  execFileSync('git', ['-c', 'user.name=look', '-c', 'user.email=look@example.invalid', 'commit', '-q', '-m', 'start'], { cwd: dir })
  return dir
}

try {
  say(`web at ${rig.url}`)
  DIRS.atlas = repo('atlas-site')
  DIRS.ledger = repo('ledger-tools')
  const atlas = await command({ op: 'create', dir: DIRS.atlas })
  const ledger = await command({ op: 'create', dir: DIRS.ledger })
  await command({ op: 'create', dir: repo('field-notes') })
  const chat = await command({ op: 'open', dir: join(root, 'code'), preset: 'standard' })
  const other = await command({ op: 'open', dir: join(root, 'code'), preset: 'standard' })
  const until = async (ready) => {
    for (let waited = 0; waited < 90_000; waited += 500) {
      const tasks = await command({ op: 'tasks', project: atlas.id })
      if (ready(tasks)) return tasks
      await sleep(500)
    }
    throw new Error('the seeded tasks did not get that far')
  }
  await command({ op: 'prompt', session: chat.session, person: 'Mara', text: 'Set the repo up for the new site: a preview for every branch, lint on commit.' })
  await until((tasks) => tasks.length === SETUP.length && tasks.every((task) => task.state === 'done'))
  await command({ op: 'prompt', session: chat.session, person: 'Mara', text: 'Move the site to the new layout: sitemap, images, docs theme, Node 22. Keep the old URLs alive for a year.' })
  await command({ op: 'prompt', session: other.session, person: 'Mara', text: 'Import the bank exports, split rows included.' })
  const tasks = await until((rows) => rows.length === SETUP.length + TASKS.length && rows.some((task) => task.title === 'Move the image pipeline to sharp' && task.session !== null))
  await command({ op: 'prompt', session: tasks.find((task) => task.title === 'Move the image pipeline to sharp').session, person: 'Mara', text: 'Keep WebP as the output format.' })
  writeFileSync(join(root, 'look.json'), JSON.stringify({ url: rig.url, atlas: atlas.id, ledger: ledger.id, pid: process.pid }))
  say(`seeded; projects ${atlas.id} and ${ledger.id}; details in ${join(root, 'look.json')}; stop with SIGTERM`)
  const dump = setInterval(() => writeFileSync(join(root, 'calls.json'), JSON.stringify(rig.calls.map((call) => ({ decision: call.decision, tools: call.toolNames })))), 5000)
  await new Promise((resolve) => { process.once('SIGTERM', resolve); process.once('SIGINT', resolve) })
  clearInterval(dump)
} catch (error) {
  console.error(error)
  say(`model calls: ${rig.calls.map((call) => call.decision.text ?? call.decision.tool?.[0]).join(' > ')}`)
  process.exitCode = 1
} finally {
  await rig.close()
  say(`left ${root}`)
}
