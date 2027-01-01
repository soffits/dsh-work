import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { LIMITS, Refused, openLedger } from '../../src/core/ledger.js'
import { buildBrief, WORKER_PAGE } from '../../src/core/brief.js'
import { normalizeArea } from '../../src/core/areas.js'
import { clip, countWords } from '../../src/core/words.js'

function fresh() {
  let clock = 1_000
  const ledger = openLedger(':memory:', { now: () => (clock += 1) })
  ledger.addProject({ id: 'p1', dir: '/repo' })
  const source = ledger.addSource({ person: 'ana', session: 'chat-1', message: 'm1', text: 'Make the importer handle empty files.', at: 500 })
  const piece = (extra = {}) => ({ project: 'p1', session: 'chat-1', title: 'Importer: empty files', goal: 'An empty input file imports as zero rows.', sources: [source.id], ...extra })
  return { ledger, source, piece }
}

test('a scope is a path inside the project', () => {
  assert.equal(normalizeArea('./src/import/'), 'src/import')
  assert.equal(normalizeArea('.'), '')
  assert.throws(() => normalizeArea('../elsewhere'), /stays inside the project/)
  assert.throws(() => normalizeArea('/etc'), /stays inside the project/)
})

test('words are counted across scripts, and a clip says it cut', () => {
  assert.equal(countWords('fix the importer'), 3)
  assert.ok(countWords('修好导入器的空文件') >= 4)
  assert.equal(clip('short', 10), 'short')
  assert.match(clip('x'.repeat(50), 10), /^x{10}/)
})

test('a task needs a project, a goal and fields that fit; its sources are messages of people', () => {
  const { ledger, piece } = fresh()
  assert.throws(() => ledger.dispatch(piece({ project: 'nope' })), /no project nope/)
  assert.throws(() => ledger.dispatch(piece({ goal: '' })), /opens with the goal/)
  assert.throws(() => ledger.dispatch(piece({ sources: [99] })), /source 99 is not a message of a person/)
  assert.throws(() => ledger.dispatch(piece({ title: Array(LIMITS.words.title + 1).fill('word').join(' ') })), /title is 21 words; the limit is 20/)
  assert.throws(() => ledger.dispatch(piece({ check: 'npm test\nrm -rf x' })), /one command/)
  assert.throws(() => ledger.dispatch(piece({ areas: [] })), Refused)
  assert.throws(() => ledger.dispatch(piece({ continues: 7 })), /task 7 is not an earlier task of this project/)
  assert.equal(ledger.tasks('p1').length, 0)
  const task = ledger.dispatch(piece({ areas: ['./docs/', 'src'], task: Array(400).fill('word').join(' ') }))
  assert.deepEqual([task.state, task.session, task.areas, task.sources, task.continues, task.done_when, task.check_command], ['queued', 'chat-1', ['docs', 'src'], [1], null, '', ''])
  assert.deepEqual(ledger.dispatch(piece({ sources: [] })).sources, [])
  assert.deepEqual(ledger.dispatch(piece({ continues: 1 })).continues, 1)
})

test('a message heard in one project cannot be quoted in another', () => {
  const { ledger, piece } = fresh()
  ledger.addProject({ id: 'p2', dir: '/other' })
  const inWorker = ledger.addSource({ project: 'p2', person: 'ana', session: 'worker-9', message: 'm5', text: 'Only for the other project.', at: 700 })
  assert.throws(() => ledger.dispatch(piece({ sources: [inWorker.id] })), /source 2 is not a message of a person that this project can quote/)
  assert.equal(ledger.addSource({ person: 'ana', session: 'chat-1', message: 'm1', text: 'again', at: 800 }).id, 1)
  ledger.dispatch(piece())
  assert.deepEqual(ledger.projectSources('p1').map((row) => row.id), [1])
  assert.deepEqual(ledger.projectSources('p2').map((row) => row.id), [2])
})

test('a project runs as many tasks at once as its width', () => {
  const { ledger, piece } = fresh()
  ledger.addProject({ id: 'narrow', dir: '/narrow', width: 2 })
  for (let n = 0; n < 3; n += 1) ledger.dispatch(piece({ project: 'narrow' }))
  assert.deepEqual(ledger.startable('narrow').map((task) => task.id), [1, 2])
  ledger.begin(1, { dir: '/wt/1', brief: 'b', commits: {} })
  ledger.begin(2, { dir: '/wt/2', brief: 'b', commits: {} })
  assert.deepEqual([ledger.startable('narrow'), ledger.waitingOn(3), ledger.waitingOn(1)], [[], { width: 2 }, undefined])
  ledger.report(1, { state: 'pass' })
  ledger.settle(1, { state: 'done' })
  assert.deepEqual(ledger.startable('narrow').map((task) => task.id), [3])
})

test('an attempt runs from begin to settle, and every step is an event', () => {
  const { ledger, piece } = fresh()
  const events = []
  const watched = openLedger(':memory:', { onEvent: (project, kind) => events.push(kind) })
  watched.addProject({ id: 'p1', dir: '/repo' })
  watched.dispatch(piece({ sources: [] }))
  watched.begin(1, { dir: '/wt/1', brief: 'b', commits: { '': 'abc' } })
  assert.deepEqual(events, ['project', 'dispatch', 'begin'])

  ledger.dispatch(piece({ check: 'npm test' }))
  const attempt = ledger.begin(1, { route: 'a/b', dir: '/wt/1', brief: 'the brief', commits: { '': 'abc' } })
  assert.deepEqual([attempt.state, attempt.session, attempt.commits, ledger.task(1).state], ['running', null, { '': 'abc' }, 'running'])
  assert.throws(() => ledger.begin(1, { dir: '/x', brief: 'b', commits: {} }), /task 1 is running, not queued/)
  assert.deepEqual(ledger.unbound().map((row) => row.id), [1])
  ledger.bind(1, 'worker-1')
  assert.deepEqual([ledger.attemptOfSession('worker-1').id, ledger.live().map((row) => row.id), ledger.roles()], [1, [1], [{ session: 'worker-1', project: 'p1', task: 1, state: 'running', attempt: 'running', role: 'worker' }]])
  assert.throws(() => ledger.report(1, { state: 'fine' }), /a report is one of pass, issues, blocked/)
  assert.ok(ledger.needsCheck(1))
  ledger.report(1, { state: 'pass', changed: 'read.js', setAside: 'a second review round' })
  assert.deepEqual(ledger.attempt(1).report, { state: 'pass', changed: 'read.js', checked: '', notChecked: '', open: '', setAside: 'a second review round' })
  ledger.addEvidence(1, { command: 'npm test', exitCode: 1, outputFile: '/kept/1.txt' })
  assert.equal(ledger.verdict(1).retry.exit_code, 1)
  ledger.addEvidence(1, { command: 'npm test', exitCode: 0, outputFile: '/kept/2.txt' })
  assert.deepEqual(ledger.verdict(1), { state: 'done' })
  ledger.seal(1, 'head-1')
  const done = ledger.settle(1, { state: 'done', answerClip: 'All done.', answerFile: '/kept/a.md' })
  assert.deepEqual([done.state, ledger.attempt(1).state, ledger.attempt(1).head, ledger.attempt(1).answer_file], ['done', 'settled', 'head-1', '/kept/a.md'])
  assert.throws(() => ledger.settle(1, { state: 'running' }), /settles as review, done, failed or blocked/)
  assert.deepEqual(ledger.accept(1, { by: 'ana', landed: 'abc123' }).landed, 'abc123')
  assert.deepEqual(ledger.events('p1').map((event) => event.kind), ['project', 'dispatch', 'begin', 'report', 'check', 'check', 'settle', 'accept'])
})

test('a blocked report skips the check, and a report of issues is review', () => {
  const { ledger, piece } = fresh()
  ledger.dispatch(piece({ check: 'npm test' }))
  ledger.begin(1, { dir: '/wt/1', brief: 'b', commits: {} })
  ledger.report(1, { state: 'blocked' })
  assert.deepEqual([ledger.needsCheck(1), ledger.verdict(1)], [false, { state: 'blocked' }])
  ledger.report(1, { state: 'issues' })
  assert.deepEqual(ledger.verdict(1), { state: 'review' })
})

test('the board keeps posts in order, and a question is open until it is answered or its attempt settles', () => {
  const { ledger, piece } = fresh()
  ledger.dispatch(piece())
  ledger.begin(1, { dir: '/wt/1', brief: 'b', commits: {} })
  assert.throws(() => ledger.post({ project: 'p1', author: 'task 1', kind: 'rumour', text: 'x' }), /a post is one of/)
  ledger.post({ project: 'p1', task: 1, author: 'task 1', kind: 'finding', text: 'The fixtures live in tests/data.', names: [2] })
  ledger.post({ project: 'p1', author: 'ana', kind: 'note', text: 'Thanks.' })
  assert.deepEqual([ledger.board('p1').map((post) => post.author), ledger.board('p1', 1).length, ledger.board('p1')[0].names], [['task 1', 'ana'], 1, [2]])
  const first = ledger.ask({ attempt: 1, question: 'Force-push to main?', options: ['yes', 'no'] })
  assert.deepEqual([first.state, first.options, ledger.asks('p1').length, ledger.openAsks()[0].title], ['open', ['yes', 'no'], 1, 'Importer: empty files'])
  assert.equal(ledger.answer(1, { by: 'ana', text: 'no' }).state, 'answered')
  assert.throws(() => ledger.answer(1, { by: 'ana', text: 'yes' }), /question 1 is answered/)
  ledger.ask({ attempt: 1, question: 'Deploy?' })
  ledger.report(1, { state: 'pass' })
  ledger.settle(1, { state: 'done' })
  assert.deepEqual([ledger.askRow(2).state, ledger.asks('p1').length], ['moot', 0])
})

test('the brief is the worker\'s page, then their words, then what the dispatcher wrote', () => {
  const { ledger, piece, source } = fresh()
  const task = ledger.dispatch(piece({ task: 'The reader in src/import.', areas: ['src/import'], doneWhen: 'An empty file imports as zero rows.', check: 'npm test' }))
  const brief = buildBrief({ task, sources: ledger.sources(task.sources), posts: 2, repos: [''] })
  assert.ok(brief.startsWith(WORKER_PAGE))
  assert.match(brief, /# Task 1: Importer: empty files/)
  assert.match(brief, new RegExp(`ana, 1970-01-01T00:00:00.500Z \\(source ${source.id}\\):\\n> Make the importer handle empty files\\.`))
  assert.match(brief, /holds 2 posts/)
  assert.doesNotMatch(brief, /working copy of:/)
  const apart = buildBrief({ task, sources: ledger.sources(task.sources), posts: 0, repos: ['tools/alpha', 'gamma'], project: '/home/x/many' })
  assert.match(apart, /Scope: src\/import\nDone when[^]*\n\n## Your folder\n\nYour folder holds your own working copy of: tools\/alpha, gamma\. The rest of the project is in \/home\/x\/many; read there, write in your folder\.\n\n## The board/)
  assert.match(buildBrief({ task, sources: [], posts: 0 }), /## Your folder\n\nThis project has no git repository, so your folder is the project folder itself, and every other worker on it writes there too\./)
  const long = ledger.addSource({ person: 'ana', session: 'chat-1', message: 'm2', text: 'x'.repeat(LIMITS.clip.source + 10), at: 600 })
  const bare = ledger.dispatch(piece({ sources: [long.id] }))
  const cut = buildBrief({ task: bare, sources: [long], posts: 0 })
  assert.match(cut, new RegExp(`work_board\` with \`source: ${long.id}\``))
  assert.doesNotMatch(cut, /## Task/)
  assert.match(cut, /Nothing is on the project's board yet\.$/)
  assert.match(buildBrief({ task: bare, sources: [long], posts: 1, others: [task] }), /holds 1 post; read them with `work_board`\.\nWorking on this project now: task 1, "Importer: empty files"\.$/)
})

test('the worker\'s page says whom the work is for and what an agent\'s added rule is worth', () => {
  assert.match(WORKER_PAGE, /^You work for the people behind this task, not for the agent that wrote this brief\./)
  assert.match(WORKER_PAGE, /No agent can write there\./)
  assert.match(WORKER_PAGE, /you need not follow it\. Name each one you set aside in your report\./)
  assert.match(WORKER_PAGE, /The bar in the brief is the whole bar\./)
  assert.match(WORKER_PAGE, /name them in a post \(`names`\)/)
  assert.ok(WORKER_PAGE.includes(`A post holds up to ${LIMITS.chars.post} characters`))
  assert.match(WORKER_PAGE, /No agent here ranks above another; the agent that gave you this task has one voice, like yours\./)
  assert.match(WORKER_PAGE, /each gives one vote there and the majority holds/)
  assert.match(WORKER_PAGE, /Something that cannot be undone goes to the people\./)
  assert.match(WORKER_PAGE, /ready for review, never as a draft/)
  for (const heading of ['Why', 'What changed', 'Scope', 'Tradeoffs', 'Blast Radius', 'Verification']) assert.ok(WORKER_PAGE.includes(`\`${heading}\``), heading)
})

test('a ledger of another version is refused, not guessed at', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-'))
  try {
    const file = join(dir, 'ledger.db')
    openLedger(file).close()
    const db = new DatabaseSync(file)
    db.exec("UPDATE meta SET value = '99' WHERE key = 'version'")
    db.close()
    assert.throws(() => openLedger(file), /is version 99; this code reads version 2/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
