import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createWorktrees, reposOf } from '../../src/core/worktrees.js'

const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { encoding: 'utf8' }).trim()

function repo(dir, files = { 'README.md': 'start\n' }) {
  mkdirSync(dir, { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main', dir])
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'start')
  return dir
}

function world(t) {
  const root = mkdtempSync(join(tmpdir(), 'worktrees-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const trees = createWorktrees({ stateDir: join(root, 'state') })
  const task = (areas, id = 1) => ({ id, title: 'A piece', areas })
  return { root, trees, task }
}

test('a project that is one repository gets one worktree, and a finished piece is merged from its branch after its folder is gone', async (t) => {
  const { root, trees, task } = world(t)
  const project = { id: 'p', dir: repo(join(root, 'one')) }
  const place = await trees.prepare({ project, task: task(['src']) })
  assert.deepEqual(Object.keys(place.commits), [''])
  mkdirSync(join(place.dir, 'src'))
  writeFileSync(join(place.dir, 'src/a.txt'), 'a\n')
  const attempt = { dir: place.dir, commits: place.commits }
  const sealed = await trees.seal({ task: task(['src']), attempt })
  assert.deepEqual(sealed.changed, ['src/a.txt'])
  assert.match(sealed.head, /^[0-9a-f]{40}$/)
  await trees.tidy({ project, attempt })
  assert.ok(!existsSync(place.dir))
  const landed = await trees.land({ project, task: task(['src']), attempt })
  assert.equal(landed.landed, git(project.dir, 'rev-parse', 'HEAD'))
  assert.equal(readFileSync(join(project.dir, 'src/a.txt'), 'utf8'), 'a\n')
  await trees.discard({ project, attempt })
  assert.equal(git(project.dir, 'branch', '--list', 'work/*'), '')
})

test('a project that is a folder of repositories gets a worktree for each repository a write area touches', async (t) => {
  const { root, trees, task } = world(t)
  const dir = join(root, 'many')
  repo(join(dir, 'tools/alpha'))
  repo(join(dir, 'tools/beta'))
  repo(join(dir, 'gamma'))
  writeFileSync(join(dir, 'notes.txt'), 'loose\n')
  const project = { id: 'p', dir }
  assert.deepEqual(await reposOf(dir, ['tools/alpha/src', 'gamma']), ['gamma', 'tools/alpha'])
  assert.deepEqual(await reposOf(dir, ['tools']), ['tools/alpha', 'tools/beta'])
  assert.deepEqual(await reposOf(dir, ['']), ['gamma', 'tools/alpha', 'tools/beta'])
  assert.deepEqual(await reposOf(dir, ['notes.txt']), [])
  await assert.rejects(reposOf(dir, ['gamma', 'notes.txt']), /notes\.txt is in no git repository of this project/)

  const piece = task(['tools/alpha', 'gamma/docs'])
  const place = await trees.prepare({ project, task: piece })
  assert.deepEqual(Object.keys(place.commits), ['gamma', 'tools/alpha'])
  assert.ok(!existsSync(join(place.dir, 'tools/beta')))
  writeFileSync(join(place.dir, 'tools/alpha/new.txt'), 'n\n')
  const attempt = { dir: place.dir, commits: place.commits }
  const sealed = await trees.seal({ task: piece, attempt })
  assert.deepEqual(sealed.changed, ['tools/alpha/new.txt'])
  const landed = await trees.land({ project, task: piece, attempt })
  assert.match(landed.landed, /^tools\/alpha@[0-9a-f]{12}$/)
  assert.equal(readFileSync(join(dir, 'tools/alpha/new.txt'), 'utf8'), 'n\n')
  assert.equal(git(join(dir, 'gamma'), 'log', '--oneline').split('\n').length, 1)
  await trees.discard({ project, attempt })
  assert.ok(!existsSync(place.dir))
  assert.equal(git(join(dir, 'gamma'), 'branch', '--list', 'work/*'), '')
})

test('a folder without a repository is worked on in place, and nothing is merged', async (t) => {
  const { root, trees, task } = world(t)
  const dir = join(root, 'plain')
  mkdirSync(dir)
  const project = { id: 'p', dir }
  const place = await trees.prepare({ project, task: task(['']) })
  assert.deepEqual(place, { dir, commits: {} })
  assert.equal(await trees.seal({ task: task(['']), attempt: place }), undefined)
  await trees.discard({ project, attempt: place })
  assert.ok(existsSync(dir))
})

test('nothing is merged when one repository would conflict or the project has uncommitted changes', async (t) => {
  const { root, trees, task } = world(t)
  const dir = join(root, 'many')
  repo(join(dir, 'alpha'), { 'a.txt': 'one\n' })
  repo(join(dir, 'beta'), { 'b.txt': 'one\n' })
  const project = { id: 'p', dir }
  const piece = task(['alpha', 'beta'])
  const place = await trees.prepare({ project, task: piece })
  const attempt = { dir: place.dir, commits: place.commits }
  writeFileSync(join(place.dir, 'alpha/a.txt'), 'mine\n')
  writeFileSync(join(place.dir, 'beta/b.txt'), 'mine\n')
  await trees.seal({ task: piece, attempt })
  writeFileSync(join(dir, 'beta/b.txt'), 'theirs\n')
  assert.deepEqual(await trees.land({ project, task: piece, attempt }), { refused: 'the project folder has changes that are not committed (beta)' })
  git(join(dir, 'beta'), 'commit', '-q', '-am', 'theirs')
  assert.deepEqual(await trees.land({ project, task: piece, attempt }), { refused: 'it does not merge cleanly into the project (beta)' })
  assert.equal(readFileSync(join(dir, 'alpha/a.txt'), 'utf8'), 'one\n')
  assert.equal(git(join(dir, 'beta'), 'status', '--porcelain'), '')
})

test('a piece that changed nothing lands nothing and is not held', async (t) => {
  const { root, trees, task } = world(t)
  const project = { id: 'p', dir: repo(join(root, 'one')) }
  const place = await trees.prepare({ project, task: task(['']) })
  const attempt = { dir: place.dir, commits: place.commits }
  assert.deepEqual((await trees.seal({ task: task(['']), attempt })).changed, [])
  assert.deepEqual(await trees.land({ project, task: task(['']), attempt }), {})
})

test('a finished piece gives up its folder and keeps its branch, and a fix round starts from that branch', async (t) => {
  const { root, trees, task } = world(t)
  const dir = join(root, 'many')
  repo(join(dir, 'alpha'))
  repo(join(dir, 'beta'))
  const project = { id: 'p', dir }
  const first = task(['alpha'])
  const place = await trees.prepare({ project, task: first })
  const attempt = { id: 1, dir: place.dir, commits: place.commits }
  writeFileSync(join(place.dir, 'alpha/new.txt'), 'first round\n')
  await trees.seal({ task: first, attempt })
  const branch = trees.branch(attempt)
  assert.match(branch, /^work\/t1-[0-9a-f]{8}$/)
  assert.equal(trees.branch({ dir, commits: {} }), undefined)
  await trees.tidy({ project, attempt })
  assert.ok(!existsSync(place.dir))
  assert.equal(git(join(dir, 'alpha'), 'branch', '--list', 'work/*').replace('*', '').trim(), branch)

  const second = task(['alpha', 'beta'], 2)
  const again = await trees.prepare({ project, task: second, after: attempt })
  assert.equal(readFileSync(join(again.dir, 'alpha/new.txt'), 'utf8'), 'first round\n')
  assert.ok(!existsSync(join(again.dir, 'beta/new.txt')))
  assert.equal(git(join(again.dir, 'beta'), 'rev-parse', 'HEAD'), git(join(dir, 'beta'), 'rev-parse', 'HEAD'))
})

test('work a worker moved to a branch of its own is what gets merged, and a failing hook does not lose it', async (t) => {
  const { root, trees, task } = world(t)
  const project = { id: 'p', dir: repo(join(root, 'one')) }
  mkdirSync(join(project.dir, '.git/hooks'), { recursive: true })
  writeFileSync(join(project.dir, '.git/hooks/pre-commit'), '#!/bin/sh\nexit 1\n')
  chmodSync(join(project.dir, '.git/hooks/pre-commit'), 0o755)
  const place = await trees.prepare({ project, task: task(['']) })
  const attempt = { dir: place.dir, commits: place.commits }
  git(place.dir, 'checkout', '-q', '-b', 'feat/own')
  writeFileSync(join(place.dir, 'a.txt'), 'a\n')
  git(place.dir, 'add', '-A')
  git(place.dir, 'commit', '-q', '--no-verify', '-m', 'feat: a')
  writeFileSync(join(place.dir, 'left.txt'), 'left\n')
  const sealed = await trees.seal({ task: task(['']), attempt })
  assert.deepEqual(sealed.changed, ['a.txt', 'left.txt'])
  assert.equal(git(project.dir, 'rev-parse', trees.branch(attempt)), sealed.head)
  await trees.tidy({ project, attempt })
  const landed = await trees.land({ project, task: task(['']), attempt })
  assert.equal(landed.landed, git(project.dir, 'rev-parse', 'HEAD'))
  assert.deepEqual([readFileSync(join(project.dir, 'a.txt'), 'utf8'), readFileSync(join(project.dir, 'left.txt'), 'utf8')], ['a\n', 'left\n'])
})

test('a branch that is gone is a refusal, and a folder inside a repository is not a project', async (t) => {
  const { root, trees, task } = world(t)
  const project = { id: 'p', dir: repo(join(root, 'one'), { 'packages/x/a.txt': 'a\n' }) }
  const place = await trees.prepare({ project, task: task(['']) })
  const attempt = { dir: place.dir, commits: place.commits }
  writeFileSync(join(place.dir, 'b.txt'), 'b\n')
  await trees.seal({ task: task(['']), attempt })
  await trees.tidy({ project, attempt })
  git(project.dir, 'branch', '-q', '-D', trees.branch(attempt))
  assert.match((await trees.land({ project, task: task(['']), attempt })).refused, /^its branch work\/t1-[0-9a-f]{8} is gone$/)
  await assert.rejects(trees.prepare({ project: { id: 'q', dir: join(project.dir, 'packages/x') }, task: task(['']) }), /packages\/x is a folder inside the repository .*one; give that repository as the project and this folder as the scope/)
})

test('a piece that cannot be placed in every repository leaves none behind', async (t) => {
  const { root, trees, task } = world(t)
  const dir = join(root, 'many')
  repo(join(dir, 'alpha'))
  mkdirSync(join(dir, 'beta'))
  execFileSync('git', ['init', '-q', '-b', 'main', join(dir, 'beta')])
  await assert.rejects(trees.prepare({ project: { id: 'p', dir }, task: task(['alpha', 'beta']) }))
  assert.equal(git(join(dir, 'alpha'), 'branch', '--list', 'work/*'), '')
  assert.equal(git(join(dir, 'alpha'), 'worktree', 'list').split('\n').length, 1)
})
