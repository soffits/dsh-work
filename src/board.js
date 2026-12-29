import { execFile } from 'node:child_process'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { boardZone } from './rooms.js'

const TTL_MS = 5000
const TIMEOUT_MS = 30000
const DELIVERY_TIMEOUT_MS = 300000
const MAX_OUTPUT = 32 * 1024 * 1024

export function runCommand(argv, { cwd, env, timeout = TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    execFile(argv[0], argv.slice(1), { cwd: cwd || undefined, env, timeout, maxBuffer: MAX_OUTPUT, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error) {
        const said = String(stderr || error.message).trim().split('\n').filter(Boolean).pop() ?? 'failed'
        reject(Object.assign(new Error(said), { code: error.code }))
      } else {
        resolve(stdout)
      }
    })
  })
}

export function unreadable(command, error) {
  const name = command[0]
  const why = error.code === 'ENOENT' ? `"${name}" was not found. Set \`command\` on the work row to your board command.`
    : error instanceof SyntaxError ? `"${name}" printed something that is not JSON.`
    : `"${name}" failed: ${error.message}`
  return Object.assign(new Error(`The board command ${why}`), { status: 502 })
}

function deliveriesIn(out) {
  try {
    const rows = JSON.parse(out)?.deliveries
    return Array.isArray(rows) ? rows : null
  } catch {
    return null
  }
}

export async function folderSignature(dir) {
  const parts = []
  for (const sub of ['', 'closed', 'rooms']) {
    let names
    try {
      names = await readdir(join(dir, sub))
    } catch {
      continue
    }
    for (const name of names.sort()) {
      if (!name.endsWith('.md') && !name.endsWith('.json')) continue
      try {
        const info = await stat(join(dir, sub, name))
        parts.push(`${sub}/${name}:${info.size}:${info.mtimeMs}`)
      } catch {
      }
    }
  }
  return parts.join('|')
}

export function createBoard({ command, cwd, dir = '', env, run = runCommand }) {
  let cache = null
  let writing = Promise.resolve()

  const call = (args, options = {}) => run([...command, ...args], { cwd, env, ...options })
  const json = async args => JSON.parse(await call([...args, '--json']))

  async function signature() {
    return dir ? folderSignature(dir) : ''
  }

  async function snapshot() {
    const key = await signature()
    if (cache !== null && (dir ? cache.key === key : Date.now() - cache.at < TTL_MS)) return cache.value
    const value = Promise.all([
      json(['list']),
      json(['list', '--topics']),
      json(['list', '--closed']),
      json(['agents']).catch(() => []),
      json(['list', '--rooms']).catch(() => ({ entries: [] })),
    ]).catch(error => { throw unreadable(command, error) }).then(([open, topics, closed, agents, rooms]) => ({
      today: open.today ?? null,
      open: open.entries ?? [],
      topics: topics.entries ?? [],
      closed: closed.entries ?? [],
      agents: Array.isArray(agents) ? agents : [],
      rooms: rooms.entries ?? [],
    })).then(snap => ({ ...snap, zone: boardZone([...snap.open, ...snap.topics, ...snap.closed, ...snap.rooms]) }))
    cache = { key, at: Date.now(), value }
    value.catch(() => { if (cache?.value === value) cache = null })
    return value
  }

  function write(args) {
    const done = writing.then(() => call(args, { timeout: DELIVERY_TIMEOUT_MS }))
    writing = done.catch(() => {})
    return done.finally(() => { cache = null })
  }

  return {
    snapshot,
    signature,
    comment: async (ref, text, by, to = []) => deliveriesIn(await write(['comment', '--json', '--by', by, ...to.flatMap(target => ['--to', target]), '--', ref, text])),
    topic: (title, by) => write(['topic', '--by', by, '--', title]),
    forget: () => { cache = null },
  }
}
