import { homedir } from 'node:os'
import { delimiter, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import z from '@deepseek-ai/schemastery'
import { listWorkspaces } from '@soffits/dsh-plugin-sdk/channel'
import { createEventStreams, createPeople, expandHome, personKey, readLocales, tables } from '@soffits/dsh-plugin-sdk/host'
import { LEVELS } from './src/access.js'
import { createBoard } from './src/board.js'
import { createChanges } from './src/changes.js'
import { createMainSession } from './src/main-session.js'
import { createMarks } from './src/marks.js'
import { createRoutes } from './src/routes.js'
import { createSessions } from './src/sessions.js'

export const name = 'dsh-work'
export const inject = ['connection']

const ARCHIVE_SETTLE_MS = 300

export const Config = z.object({
  command: z.array(z.string()).default(['kith', 'board'])
    .description('The board command, as an argument list. It must answer list/agents with --json and take comment and topic. A leading ~/ means the home folder.'),
  cwd: z.string().default('')
    .description('Where the command runs, so it finds its home. Empty: DSH\'s working folder.'),
  boardDir: z.string().default('')
    .description('The board\'s folder, watched (a stat per file) so open pages update as soon as anything is written. Empty: pages refresh every few seconds instead.'),
  dataDir: z.string().default('~/.dsh/work')
    .description('Where read marks are kept: <dataDir>/<person>/read.json.'),
  people: z.dict(z.string()).default({})
    .description('Verified user id (from the sign-in plugin, such as an OIDC sub) → person id. With any mapping configured, each request is checked against access.'),
  peopleFile: z.string().default('')
    .description('A JSON file with more of the same mapping, re-read when it changes.'),
  peopleKey: z.string().default('')
    .description('The top-level key in peopleFile that holds the mapping.'),
  access: z.dict(z.union(LEVELS)).default({})
    .description('Person id → all (reads and writes every room) or mentioned (only rooms where someone mentioned them). A person not listed sees nothing.'),
  owner: z.string().default('owner')
    .description('The person id comments are written as when no mapping is configured (a DSH only its owner uses).'),
  names: z.dict(z.string()).default({})
    .description('Person id → the name shown for them. Also the people a message can mention.'),
  assistantName: z.string().default('')
    .description('The name the assistant shows as in the @ list. A message that names it, or that would reach nobody else, goes to the main session (mainSession).'),
  mainSession: z.array(z.string()).default([])
    .description('A command, as an argument list, that says which session a person talks to: it gets the person id as its last argument and prints a JSON list of rows with a `session` id, newest first. The first one that is not archived is their main session. Empty: a message that reaches nobody is only recorded.'),
  general: z.string().default('general')
    .description('The title of the board topic that is the standing chat (made by its first message).'),
  doneDays: z.natural().min(1).max(60).default(7)
    .description('How many days closed issues stay in the Done column.'),
})

export function apply(ctx, config) {
  const logger = ctx.logger('work')
  const home = homedir()
  const absolute = path => {
    const expanded = expandHome(path, home)
    return isAbsolute(expanded) ? expanded : resolve(expanded)
  }
  const warn = message => logger.warn(message)
  const argv = parts => parts.map((part, i) => (i === 0 && part.startsWith('~/') ? absolute(part) : part))
  const command = argv(config.command?.length ? config.command : ['kith', 'board'])
  const cwd = config.cwd ? absolute(config.cwd) : ''
  const env = { ...process.env, PATH: [process.env.PATH, join(home, '.local', 'bin')].filter(Boolean).join(delimiter) }
  const board = createBoard({ command, cwd, dir: config.boardDir ? absolute(config.boardDir) : '', env })
  const marks = createMarks(absolute(config.dataDir || '~/.dsh/work'))
  const sessions = createSessions(() => ({ sessionQuery: ctx.get('sessionQuery'), agents: ctx.get('agents'), sessionPersistence: ctx.get('sessionPersistence'), subagents: ctx.get('subagents'), workspaceRegistry: ctx.get('workspaceRegistry') }))
  const mainSession = createMainSession({ command: argv(config.mainSession ?? []), cwd, env, archived: sessions.archived, warn })
  const people = createPeople({ people: config.people ?? {}, peopleFile: config.peopleFile ? absolute(config.peopleFile) : '', peopleKey: config.peopleKey ?? '' }, { warn })
  const changes = createChanges({ boardSignature: () => board.signature(), marksPath: marks.path })
  const streams = createEventStreams()
  const localeDir = fileURLToPath(new URL('./locale/', import.meta.url))
  const lower = map => Object.fromEntries(Object.entries(map ?? {}).map(([key, value]) => [personKey(key), value]))
  const routes = createRoutes({
    board, sessions, mainSession, marks, people, changes, streams,
    identity: () => ctx.get('requestIdentity'),
    core: () => ctx.get('workCore'),
    workspaces: () => listWorkspaces(ctx),
    strings: () => readLocales(localeDir, { warn }).then(tables),
    settings: {
      access: lower(config.access),
      owner: personKey(config.owner || 'owner'),
      names: lower(config.names),
      assistant: config.assistantName ?? '',
      general: config.general || 'general',
      doneDays: config.doneDays ?? 7,
    },
  })
  for (const route of routes) ctx.connection.fetch.register(route)
  for (const event of ['agent/created', 'agent/status', 'agent/disposed']) ctx.on(event, () => changes.announce('live'))
  ctx.inject(['workCore'], scope => {
    scope.effect(() => scope.workCore.subscribe(() => changes.announce('core')), 'work: core changes')
  })
  const settling = new Set()
  for (const event of ['workspace/session-archived', 'workspace/session-unarchiving']) {
    ctx.on(event, () => {
      const timer = setTimeout(() => {
        settling.delete(timer)
        changes.announce('archive')
      }, ARCHIVE_SETTLE_MS)
      settling.add(timer)
    })
  }
  ctx.effect(() => () => {
    for (const timer of settling) clearTimeout(timer)
    settling.clear()
    streams.close()
    changes.stop()
  })
  logger.info(`work board via ${command.join(' ')}${config.boardDir ? `, watching ${config.boardDir}` : ''} (${people.enabled ? 'per person' : 'single owner'})`)
}
