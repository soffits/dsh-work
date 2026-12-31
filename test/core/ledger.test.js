import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { LIMITS, Refused, openLedger } from '../../src/core/ledger.js'
import { buildBrief, WORKER_PAGE } from '../../src/core/brief.js'
import { normalizeArea, overlap } from '../../src/core/areas.js'
import { clip, countWords } from '../../src/core/words.js'

function fresh() {
  let clock = 1_000
  const ledger = openLedger(':memory:', { now: () => (clock += 1) })
  ledger.addProject({ id: 'p1', dir: '/repo', lead: 'lead-1' })
  const source = ledger.addSource({ project: 'p1', person: 'ana', session: 'lead-1', message: 'm1', text: 'Make the importer handle empty files.', at: 500 })
  const piece = (extra = {}) => ({ project: 'p1', title: 'Importer: empty files', task: 'Handle an empty input file in the importer.', areas: ['src/import'], doneWhen: 'An empty file imports as zero rows.', check: 'npm test', report: 'What changed and the test output.', sources: [source.id], ...extra })
  return { ledger, source, piece }
}

test('words are counted in any script, and a clip keeps whole characters', () => {
  assert.equal(countWords('fix the importer, please'), 4)
  assert.ok(countWords('修复导入器处理空文件的问题') >= 5)
  assert.equal(clip('héllo wörld', 5), 'héllo…')
  assert.equal(clip('short', 5), 'short')
})

test('write areas are project paths, and overlap is by folder', () => {
  assert.equal(normalizeArea('./src/import/'), 'src/import')
  assert.equal(normalizeArea('.'), '')
  assert.throws(() => normalizeArea('../elsewhere'), /inside the project/)
  assert.throws(() => normalizeArea('/etc'), /inside the project/)
  assert.deepEqual(overlap(['src/import'], ['src/import/csv.js']), ['src/import', 'src/import/csv.js'])
  assert.equal(overlap(['src/import'], ['src/importer']), undefined)
  assert.deepEqual(overlap([''], ['docs']), ['', 'docs'])
})

test('a task needs a person\'s message, a write area and fields within their limits', () => {
  const { ledger, piece } = fresh()
  assert.throws(() => ledger.dispatch(piece({ sources: [] })), Refused)
  assert.throws(() => ledger.dispatch(piece({ sources: [99] })), /not a message of a person in this project/)
  assert.throws(() => ledger.dispatch(piece({ areas: [] })), /where it may write/)
  assert.throws(() => ledger.dispatch(piece({ task: Array(LIMITS.words.task + 1).fill('word').join(' ') })), /task is 61 words; the limit is 120/)
  assert.throws(() => ledger.dispatch(piece({ check: 'npm test\nrm -rf x' })), /one command/)
  assert.equal(ledger.tasks('p1').length, 0)
  const task = ledger.dispatch(piece())
  assert.deepEqual([task.state, task.areas, task.sources.length], ['queued', ['src/import'], 1])
})

test('the same message is one source however often it is recorded', () => {
  const { ledger, source } = fresh()
  const again = ledger.addSource({ project: 'p1', person: 'ana', session: 'lead-1', message: 'm1', text: 'changed', at: 900 })
  assert.equal(again.id, source.id)
  assert.equal(again.text, 'Make the importer handle empty files.')
})

test('tasks start while the project has room and their write areas are apart', () => {
  const { ledger, piece } = fresh()
  const first = ledger.dispatch(piece())
  const clashing = ledger.dispatch(piece({ areas: ['src/import/csv.js'] }))
  const apart = ledger.dispatch(piece({ areas: ['docs'] }))
  assert.deepEqual(ledger.startable('p1').map((task) => task.id), [first.id, apart.id])
  ledger.begin(first.id, { dir: '/wt/1', brief: 'b', commits: { '/repo': 'abc' } })
  assert.deepEqual(ledger.startable('p1').map((task) => task.id), [apart.id])
  assert.deepEqual(ledger.waitingOn(clashing.id), { task: first.id, areas: ['src/import/csv.js', 'src/import'] })
  assert.equal(ledger.waitingOn(apart.id), undefined)
})

test('a project never runs more tasks than its width', () => {
  const { ledger, piece } = fresh()
  const ids = ['a', 'b', 'c', 'd', 'e'].map((name) => ledger.dispatch(piece({ areas: [name] })).id)
  for (const id of ledger.startable('p1').map((task) => task.id)) ledger.begin(id, { dir: '/wt', brief: 'b', commits: {} })
  assert.deepEqual(ledger.tasks('p1').map((task) => task.state), ['running', 'running', 'running', 'running', 'queued'])
  assert.deepEqual(ledger.startable('p1'), [])
  assert.deepEqual(ledger.waitingOn(ids[4]), { width: 4 })
})

test('a passing report and a passing check make the task done', () => {
  const { ledger, piece } = fresh()
  const task = ledger.dispatch(piece())
  const attempt = ledger.begin(task.id, { route: 'rig/m1', dir: '/wt/1', brief: 'the brief', commits: { '/repo': 'abc' } })
  ledger.bind(attempt.id, 'worker-1')
  assert.equal(ledger.attemptOfSession('worker-1').id, attempt.id)
  ledger.report(attempt.id, { state: 'pass', changed: 'csv.js', checked: 'npm test' })
  assert.equal(ledger.needsCheck(attempt.id), true)
  ledger.addEvidence(attempt.id, { command: 'npm test', exitCode: 0, outputFile: '/out/1.txt' })
  assert.deepEqual(ledger.verdict(attempt.id), { state: 'done' })
  assert.equal(ledger.settle(attempt.id, { state: 'done', answerClip: 'done' }).state, 'done')
  assert.deepEqual(ledger.events('p1').map((event) => event.kind), ['project', 'dispatch', 'begin', 'report', 'check', 'settle'])
  assert.throws(() => ledger.report(attempt.id, { state: 'pass' }), /is settled/)
})

test('a failing check goes back to the worker once, then the task has failed', () => {
  const { ledger, piece } = fresh()
  const attempt = ledger.begin(ledger.dispatch(piece()).id, { dir: '/wt/1', brief: 'b', commits: {} })
  ledger.report(attempt.id, { state: 'pass' })
  ledger.addEvidence(attempt.id, { command: 'npm test', exitCode: 1, outputFile: '/out/1.txt' })
  assert.equal(ledger.verdict(attempt.id).retry.exit_code, 1)
  ledger.addEvidence(attempt.id, { command: 'npm test', exitCode: 1, outputFile: '/out/2.txt' })
  assert.deepEqual(ledger.verdict(attempt.id), { state: 'failed' })
})

test('no report, or one with issues, leaves the task for review; blocked needs no check', () => {
  const { ledger, piece } = fresh()
  const silent = ledger.begin(ledger.dispatch(piece({ check: '', areas: ['a'] })).id, { dir: '/wt/1', brief: 'b', commits: {} })
  assert.equal(ledger.needsCheck(silent.id), false)
  assert.deepEqual(ledger.verdict(silent.id), { state: 'review' })
  const stuck = ledger.begin(ledger.dispatch(piece({ areas: ['b'] })).id, { dir: '/wt/2', brief: 'b', commits: {} })
  ledger.report(stuck.id, { state: 'blocked', open: 'needs the API key' })
  assert.equal(ledger.needsCheck(stuck.id), false)
  assert.deepEqual(ledger.verdict(stuck.id), { state: 'blocked' })
  const task = ledger.settle(stuck.id, { state: 'blocked' })
  assert.equal(ledger.requeue(task.id).state, 'queued')
})

test('a question belongs to its attempt and is answered once, by a person', () => {
  const { ledger, piece } = fresh()
  const attempt = ledger.begin(ledger.dispatch(piece()).id, { dir: '/wt/1', brief: 'b', commits: {} })
  const ask = ledger.ask({ attempt: attempt.id, question: 'Skip or fail on an empty file?', options: ['skip', 'fail'] })
  assert.deepEqual(ledger.asks('p1').map((row) => [row.id, row.options]), [[ask.id, ['skip', 'fail']]])
  const answered = ledger.answer(ask.id, { by: 'ana', text: 'skip' })
  assert.deepEqual([answered.state, answered.answer, answered.answered_by], ['answered', 'skip', 'ana'])
  assert.throws(() => ledger.answer(ask.id, { by: 'ben', text: 'fail' }), /is answered/)
  assert.deepEqual(ledger.asks('p1'), [])
})

test('the board is one list for the project, read from any point', () => {
  const { ledger } = fresh()
  const first = ledger.post({ project: 'p1', author: 'worker-1', kind: 'finding', text: 'csv.js already skips blank lines' })
  ledger.post({ project: 'p1', author: 'ana', kind: 'note', text: 'keep the old column order', names: [3] })
  assert.throws(() => ledger.post({ project: 'p1', author: 'x', kind: 'gossip', text: 'x' }), Refused)
  assert.deepEqual(ledger.board('p1', first.id).map((post) => [post.author, post.names]), [['ana', [3]]])
})

test('the brief is the fixed page, their words as written, and the lead\'s four fields', () => {
  const { ledger, piece, source } = fresh()
  const task = ledger.dispatch(piece())
  const brief = buildBrief({ task, sources: ledger.sources(task.sources), posts: 2 })
  assert.ok(brief.startsWith(WORKER_PAGE))
  assert.match(brief, /# Task 1: Importer: empty files/)
  assert.match(brief, new RegExp(`ana, 1970-01-01T00:00:00.500Z \\(source ${source.id}\\):\\n> Make the importer handle empty files\\.`))
  assert.match(brief, /Write area: src\/import\nDone when: An empty file imports as zero rows\.\nChecked with: `npm test`, run by the program in your folder after your report\.\nReport: What changed and the test output\./)
  assert.match(brief, /holds 2 posts/)
  assert.doesNotMatch(brief, /working copy/)
  const apart = buildBrief({ task, sources: ledger.sources(task.sources), posts: 0, repos: ['tools/alpha', 'gamma'], project: '/home/x/many' })
  assert.match(apart, /Write area: src\/import\nYour folder holds your own working copy of: tools\/alpha, gamma\. The rest of the project is in \/home\/x\/many; read there, write only in your folder\.\nDone when/)
  const long = ledger.addSource({ project: 'p1', person: 'ana', session: 'lead-1', message: 'm2', text: 'x'.repeat(LIMITS.clip.source + 10), at: 600 })
  const cut = buildBrief({ task: { ...task, check_command: '' }, sources: [long], posts: 0 })
  assert.match(cut, new RegExp(`work_board\` with \`source: ${long.id}\``))
  assert.match(cut, /No command checks this piece/)
  assert.match(cut, /What: Handle an empty input file in the importer\./)
  const whole = ledger.dispatch(piece({ task: undefined }))
  assert.equal(whole.task, '')
  assert.match(buildBrief({ task: whole, sources: [long], posts: 0 }), /What: the whole request\n/)
})

test('a ledger of another version is refused, not guessed at', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-'))
  try {
    const file = join(dir, 'ledger.db')
    openLedger(file).close()
    const db = new DatabaseSync(file)
    db.exec("UPDATE meta SET value = '99' WHERE key = 'version'")
    db.close()
    assert.throws(() => openLedger(file), /is version 99; this code reads version 1/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
