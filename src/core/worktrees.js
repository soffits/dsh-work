import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, rm } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { addedMatches } from './gate.js'

const IDENTITY = ['-c', 'user.name=work', '-c', 'user.email=work@localhost']
const NESTED_DEPTH = 3
const safe = (name) => String(name).replace(/[^\w.-]/g, '_')
const isRepo = (dir) => existsSync(join(dir, '.git'))
const hold = (code, repo, text) => ({ code, paths: repo === '' ? [] : [repo], text: repo === '' ? text : `${text} (${repo})` })

function git(dir, args) {
  return new Promise((resolve, reject) => {
    execFile('git', ['-C', dir, ...args], (error, stdout) => (error ? reject(error) : resolve(stdout.trim())))
  })
}

async function signed(dir) {
  const name = await git(dir, ['config', 'user.name']).catch(() => '')
  return name === '' ? IDENTITY : []
}

function enclosing(root, area) {
  for (let at = area; at !== '' && at !== '.'; at = dirname(at)) if (isRepo(join(root, at))) return at
  return undefined
}

async function nested(root, area, depth = NESTED_DEPTH) {
  if (depth === 0) return []
  const entries = await readdir(join(root, area), { withFileTypes: true }).catch(() => [])
  const found = []
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const inner = area === '' ? entry.name : `${area}/${entry.name}`
    if (isRepo(join(root, inner))) found.push(inner)
    else found.push(...await nested(root, inner, depth - 1))
  }
  return found
}

export async function reposOf(root, areas) {
  if (isRepo(root)) return ['']
  const found = new Set()
  const loose = []
  for (const area of areas) {
    const around = enclosing(root, area)
    const inside = around === undefined ? await nested(root, area) : [around]
    if (inside.length === 0) loose.push(area === '' ? 'the whole project' : area)
    for (const repo of inside) found.add(repo)
  }
  if (found.size > 0 && loose.length > 0) throw new Error(`${loose.join(', ')} is in no git repository of this project, so its changes cannot be kept apart`)
  return [...found].sort()
}

export function createWorktrees({ stateDir, warn = () => {} }) {
  const base = join(stateDir, 'worktrees')
  const landing = new Map()

  async function merge(project, task, attempt) {
    const moves = []
    for (const [repo, start] of Object.entries(attempt.commits)) {
      const head = await git(join(attempt.dir, repo), ['rev-parse', 'HEAD'])
      if (head === start) continue
      const target = join(project.dir, repo)
      if (await git(target, ['status', '--porcelain', '--untracked-files=no']) !== '') return { held: hold('dirty', repo, 'the project folder has changes that are not committed') }
      const clean = await git(target, ['merge-tree', '--write-tree', 'HEAD', head]).then(() => true, () => false)
      if (!clean) return { held: hold('conflict', repo, 'it does not merge cleanly into the project') }
      moves.push({ repo, target, head })
    }
    const landed = []
    for (const { repo, target, head } of moves) {
      try {
        await git(target, [...(await signed(target)), 'merge', '-q', '--no-edit', '-m', `work: task ${task.id}, ${task.title}`, head])
      } catch {
        await git(target, ['merge', '--abort']).catch(() => {})
        return { held: hold('conflict', repo, 'it does not merge cleanly into the project'), ...(landed.length === 0 ? {} : { partly: landed.join(', ') }) }
      }
      const now = await git(target, ['rev-parse', 'HEAD'])
      landed.push(repo === '' ? now : `${repo}@${now.slice(0, 12)}`)
    }
    return landed.length === 0 ? {} : { landed: landed.join(', ') }
  }

  return {
    async prepare({ project, task }) {
      const repos = await reposOf(project.dir, task.areas)
      if (repos.length === 0) return { dir: project.dir, commits: {} }
      const name = `t${task.id}-${randomUUID().slice(0, 8)}`
      const dir = join(base, safe(project.id), name)
      const commits = {}
      for (const repo of repos) {
        const from = join(project.dir, repo)
        const to = join(dir, repo)
        await mkdir(dirname(to), { recursive: true })
        commits[repo] = await git(from, ['rev-parse', 'HEAD'])
        await git(from, ['worktree', 'add', '-q', '-b', `work/${name}`, to, 'HEAD'])
      }
      return { dir, commits }
    },

    async seal({ task, attempt }) {
      const repos = Object.entries(attempt.commits)
      if (repos.length === 0) return undefined
      const heads = []
      const changed = []
      for (const [repo, start] of repos) {
        const dir = join(attempt.dir, repo)
        if (await git(dir, ['status', '--porcelain']) !== '') {
          await git(dir, ['add', '-A'])
          await git(dir, [...(await signed(dir)), 'commit', '-q', '-m', `work: task ${task.id}, ${task.title}`])
        }
        const head = await git(dir, ['rev-parse', 'HEAD'])
        heads.push(repo === '' ? head : `${repo}@${head.slice(0, 12)}`)
        for (const path of (await git(dir, ['diff', '--name-only', start, head])).split('\n')) if (path !== '') changed.push(repo === '' ? path : `${repo}/${path}`)
      }
      return { head: heads.join(', '), changed }
    },

    async scan({ attempt, patterns }) {
      const hits = []
      for (const [repo, start] of Object.entries(attempt.commits)) {
        const diff = await git(join(attempt.dir, repo), ['diff', '-U0', '--no-color', start, 'HEAD'])
        for (const path of addedMatches(diff, patterns)) hits.push(repo === '' ? path : `${repo}/${path}`)
      }
      return hits
    },

    land({ project, task, attempt }) {
      const next = (landing.get(project.id) ?? Promise.resolve()).then(() => merge(project, task, attempt))
      landing.set(project.id, next.catch(() => {}))
      return next
    },

    async discard({ project, attempt }) {
      const repos = Object.keys(attempt.commits)
      if (repos.length === 0) return
      for (const repo of repos) {
        const from = join(project.dir, repo)
        const to = join(attempt.dir, repo)
        await git(from, ['worktree', 'remove', '--force', to]).catch((error) => warn(`worktree ${to} not removed: ${error.message}`))
        await git(from, ['branch', '-q', '-D', `work/${attempt.dir.split(sep).at(-1)}`]).catch(() => {})
      }
      const inside = relative(base, attempt.dir)
      if (inside !== '' && !inside.startsWith('..') && !isAbsolute(inside)) await rm(attempt.dir, { recursive: true, force: true })
    },
  }
}
