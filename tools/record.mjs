import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const CHECK_TIMEOUT_MS = 15 * 60_000
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim()
const listed = (text) => text.split('\n').filter(Boolean)
const seconds = (ms) => Math.round(ms / 100) / 10
const within = (path, areas) => areas.some((area) => {
  const clean = area.replace(/\/+$/, '')
  return clean === '.' || clean === '' || path === clean || path.startsWith(`${clean}/`)
})

export function sessionRow(id, events, role) {
  const of = (type) => events.filter((event) => event.type === type)
  const usage = of('assistant/message').map((event) => event.data?.usage).filter(Boolean)
  const sum = (key) => usage.reduce((total, row) => total + (row[key] ?? 0), 0)
  const context = usage.map((row) => (row.inputTokens ?? 0) + (row.cacheReadTokens ?? 0) + (row.cacheWriteTokens ?? 0))
  const calls = new Map(of('tool/call').map((event) => [event.data.callId, event]))
  const tools = {}
  let toolMs = 0
  for (const call of calls.values()) tools[call.data.name] = (tools[call.data.name] ?? 0) + 1
  for (const result of of('tool/result')) {
    const call = calls.get(result.data?.message?.toolCallId)
    if (call !== undefined) toolMs += result.time - call.time
  }
  const starts = new Map(of('step/start').map((event) => [`${event.data.turn}:${event.data.step}`, event.time]))
  const stepMs = of('step/end').reduce((total, event) => total + (event.time - (starts.get(`${event.data.turn}:${event.data.step}`) ?? event.time)), 0)
  const turnStarts = of('turn/start')
  const turnEnds = of('turn/end')
  const selection = of('model/selection').at(-1)?.data
  return {
    id,
    role,
    preset: events[0]?.agentPreset ?? null,
    model: selection === undefined ? null : [selection.provider, selection.model, selection.reasoningEffort].filter(Boolean).join('/'),
    turns: turnStarts.length,
    steps: of('step/start').length,
    toolCalls: calls.size,
    tools,
    ends: turnEnds.map((event) => event.data?.reason?.error?.message ?? event.data?.reason?.kind),
    firstTurnAt: turnStarts[0]?.time ?? null,
    lastTurnEndAt: turnEnds.at(-1)?.time ?? null,
    stepSeconds: seconds(stepMs),
    toolSeconds: seconds(toolMs),
    tokens: {
      measuredSteps: usage.length,
      input: sum('inputTokens'),
      cacheRead: sum('cacheReadTokens'),
      cacheWrite: sum('cacheWriteTokens'),
      output: sum('outputTokens'),
      reasoning: sum('reasoningTokens'),
      contextSummed: context.reduce((total, value) => total + value, 0),
      contextPeak: context.reduce((peak, value) => Math.max(peak, value), 0),
    },
  }
}

export function together(attempts, until) {
  const edges = attempts.filter((attempt) => attempt.session !== null).flatMap((attempt) => [[attempt.started_at, 1], [attempt.ended_at ?? until, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const secondsAt = {}
  let level = 0
  let most = 0
  let since
  for (const [at, step] of edges) {
    if (since !== undefined && level > 0) secondsAt[level] = seconds((secondsAt[level] ?? 0) * 1000 + (at - since))
    level += step
    most = Math.max(most, level)
    since = at
  }
  return { most, secondsAt }
}

function headOf(attempt, repo) {
  if (typeof attempt.head !== 'string') return undefined
  if (repo === '') return attempt.head
  return attempt.head.split(', ').map((part) => part.split('@')).find(([name]) => name === repo)?.[1]
}

export function touched(project, task, attempt) {
  const changed = []
  for (const [repo, start] of Object.entries(attempt.commits ?? {})) {
    const head = headOf(attempt, repo)
    if (head === undefined) continue
    for (const path of listed(git(join(project, repo), 'diff', '--name-only', start, head))) changed.push(repo === '' ? path : `${repo}/${path}`)
  }
  return { changed, outside: changed.filter((path) => !within(path, task.areas)) }
}

export function touchedBySolo(project, repos, areas) {
  const changed = []
  for (const [repo, start] of Object.entries(repos)) {
    const dir = join(project, repo)
    const names = new Set([...listed(git(dir, 'diff', '--name-only', start)), ...listed(git(dir, 'ls-files', '--others', '--exclude-standard'))])
    for (const path of names) changed.push(repo === '' ? path : `${repo}/${path}`)
  }
  return { changed, outside: areas.length === 0 ? [] : changed.filter((path) => !within(path, areas)) }
}

function run(command, cwd) {
  const started = Date.now()
  const out = spawnSync('nice', ['-n', '10', 'sh', '-c', command], { cwd, encoding: 'utf8', timeout: CHECK_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' } })
  const output = `${out.stdout ?? ''}${out.stderr ?? ''}`.trim()
  return { exit: out.status ?? 124, seconds: seconds(Date.now() - started), output, tail: output.split('\n').slice(-3).join('\n').slice(-400) }
}

function check(command, cwd) {
  const { output, ...rest } = run(command, cwd)
  return rest
}

export function score(items, project, open) {
  return items.map((item) => {
    const places = [{ where: 'project', ...check(item.check, project) }]
    for (const { task, dir } of open) if (existsSync(join(dir, item.repo ?? ''))) places.push({ where: `task ${task}`, ...check(item.check, dir) })
    return { id: item.id, title: item.title, inProject: places[0].exit === 0, anywhere: places.some((place) => place.exit === 0), places }
  })
}

export function suites(list, project) {
  return list.map(({ name, command, known = [] }) => {
    const { exit, seconds: took, output, tail } = run(command, project)
    const count = (word) => Number(output.match(new RegExp(`(\\d+) ${word}`))?.[1] ?? 0)
    const failures = [...new Set([...output.matchAll(/^(?:FAILED|ERROR) (\S+)/gm)].map((match) => match[1]))]
    return { name, command, exit, seconds: took, passed: count('passed'), failed: count('failed'), failures, fresh: failures.filter((test) => !known.includes(test)), tail }
  })
}

export function setupOf(repo, plugins, patch) {
  const head = (dir) => {
    try {
      return { head: git(dir, 'rev-parse', '--short=12', 'HEAD'), branch: git(dir, 'rev-parse', '--abbrev-ref', 'HEAD'), dirty: git(dir, 'status', '--porcelain') !== '' }
    } catch {
      return { head: null }
    }
  }
  return { work: head(repo), plugins: plugins.map(({ name, dir }) => ({ name, dir, ...head(dir) })), patch: patch ?? null }
}

export function reposIn(project, names) {
  return Object.fromEntries(names.map((repo) => [repo, git(join(project, repo), 'rev-parse', 'HEAD')]))
}

export function record({ arm, route, outcome, started, saidAt, project, base, ledger, logs, roles, items, areas, asked }) {
  const sessions = [...logs].map(([id, events]) => sessionRow(id, events, roles.get(id) ?? 'other'))
  const working = sessions.filter((row) => row.role !== 'other')
  const total = (pick) => working.reduce((sum, row) => sum + pick(row), 0)
  const settles = (ledger?.events ?? []).filter((event) => event.kind === 'settle').map((event) => event.at)
  const lastWork = arm === 'solo' ? Math.max(0, ...working.map((row) => row.lastTurnEndAt ?? 0)) : Math.max(0, ...settles)
  const attempts = (ledger?.attempts ?? []).map((attempt) => ({ ...attempt, commits: JSON.parse(attempt.commits) }))
  const tasks = (ledger?.tasks ?? []).map((task) => {
    const areas = JSON.parse(task.areas)
    const mine = attempts.filter((attempt) => attempt.task === task.id)
    const last = mine.at(-1)
    return {
      id: task.id,
      title: task.title,
      state: task.state,
      areas,
      session: task.session,
      sources: JSON.parse(task.sources),
      continues: task.continues ?? null,
      written: { goal: task.goal, task: task.task, doneWhen: task.done_when, check: task.check_command },
      landed: task.landed ?? null,
      attempts: mine.length,
      seconds: last === undefined ? null : seconds((last.ended_at ?? Date.now()) - last.started_at),
      checks: (ledger.evidence ?? []).filter((row) => mine.some((attempt) => attempt.id === row.attempt)).map((row) => ({ command: row.command, exit: row.exit_code })),
      report: last?.report ? JSON.parse(last.report).state : null,
      setAside: last?.report ? JSON.parse(last.report).setAside || null : null,
      ...(last === undefined ? { changed: [], outside: [] } : touched(project, { areas }, last)),
    }
  })
  const open = tasks.filter((task) => task.landed === null).map((task) => ({ task: task.id, dir: attempts.filter((attempt) => attempt.task === task.id).at(-1)?.dir })).filter((row) => row.dir && existsSync(row.dir))
  const solo = arm === 'solo' ? touchedBySolo(project, base, areas) : undefined
  return {
    arm,
    route,
    outcome,
    seconds: seconds(Date.now() - started),
    secondsToLastSettle: lastWork === 0 || saidAt === undefined ? null : seconds(lastWork - saidAt),
    base,
    sessions,
    totals: {
      sessions: working.length,
      steps: total((row) => row.steps),
      toolCalls: total((row) => row.toolCalls),
      stepSeconds: seconds(total((row) => row.stepSeconds) * 1000),
      toolSeconds: seconds(total((row) => row.toolSeconds) * 1000),
      tokens: Object.fromEntries(['measuredSteps', 'input', 'cacheRead', 'cacheWrite', 'output', 'contextSummed'].map((key) => [key, total((row) => row.tokens[key])])),
    },
    tasks,
    ...(solo === undefined ? {} : { solo }),
    together: together(attempts, Date.now()),
    outside: solo?.outside ?? tasks.flatMap((task) => task.outside),
    questions: { asked: ledger?.asks.length ?? 0, answeredByTheTrial: asked },
    board: { posts: ledger?.posts.length ?? 0, sources: ledger?.sources.length ?? 0 },
    items: items.length === 0 ? [] : score(items, project, open),
    ledger,
  }
}
