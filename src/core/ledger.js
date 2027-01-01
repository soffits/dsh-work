import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { normalizeArea } from './areas.js'
import { countWords } from './words.js'

export const LIMITS = JSON.parse(readFileSync(new URL('./limits.json', import.meta.url), 'utf8'))

const VERSION = 2
const SCHEMA = `
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE project (id TEXT PRIMARY KEY, dir TEXT NOT NULL UNIQUE, width INTEGER NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE source (id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT REFERENCES project(id), person TEXT NOT NULL, session TEXT NOT NULL, message TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL, UNIQUE (session, message));
CREATE TABLE task (id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT NOT NULL REFERENCES project(id), session TEXT NOT NULL, title TEXT NOT NULL, goal TEXT NOT NULL, task TEXT NOT NULL, areas TEXT NOT NULL, done_when TEXT NOT NULL, check_command TEXT NOT NULL, sources TEXT NOT NULL, continues INTEGER REFERENCES task(id), route TEXT, state TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, landed TEXT);
CREATE TABLE attempt (id INTEGER PRIMARY KEY AUTOINCREMENT, task INTEGER NOT NULL REFERENCES task(id), route TEXT, session TEXT UNIQUE, dir TEXT NOT NULL, brief TEXT NOT NULL, commits TEXT NOT NULL, state TEXT NOT NULL, report TEXT, answer_clip TEXT, answer_file TEXT, checks INTEGER NOT NULL DEFAULT 0, started_at INTEGER NOT NULL, ended_at INTEGER, head TEXT);
CREATE TABLE post (id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT NOT NULL REFERENCES project(id), task INTEGER REFERENCES task(id), author TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, file TEXT, names TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE ask (id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT NOT NULL REFERENCES project(id), task INTEGER NOT NULL REFERENCES task(id), attempt INTEGER NOT NULL REFERENCES attempt(id), kind TEXT NOT NULL, question TEXT NOT NULL, options TEXT NOT NULL, state TEXT NOT NULL, answer TEXT, answered_by TEXT, at INTEGER NOT NULL, answered_at INTEGER);
CREATE TABLE evidence (id INTEGER PRIMARY KEY AUTOINCREMENT, attempt INTEGER NOT NULL REFERENCES attempt(id), command TEXT NOT NULL, exit_code INTEGER NOT NULL, output_file TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE event (seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, project TEXT NOT NULL, kind TEXT NOT NULL, refs TEXT NOT NULL);
CREATE INDEX task_by_project ON task(project, state);
CREATE INDEX task_by_session ON task(session);
CREATE INDEX attempt_by_task ON attempt(task);
CREATE INDEX post_by_project ON post(project, id);
CREATE INDEX ask_by_project ON ask(project, state);
CREATE INDEX event_by_project ON event(project, seq);
`

export const TASK_STATES = ['queued', 'running', 'review', 'done', 'failed', 'blocked']
export const REPORT_STATES = ['pass', 'issues', 'blocked']
export const POST_KINDS = ['finding', 'dead-end', 'note', 'report', 'notice']
const LIVE_ATTEMPTS = ['running']
const JSON_COLUMNS = ['areas', 'sources', 'commits', 'names', 'options', 'refs', 'report']

export class Refused extends Error {
  constructor(message) {
    super(message)
    this.name = 'Refused'
  }
}

function decode(row) {
  if (row === undefined) return undefined
  const decoded = { ...row }
  for (const column of JSON_COLUMNS) if (typeof decoded[column] === 'string') decoded[column] = JSON.parse(decoded[column])
  return decoded
}

function capped(field, text) {
  const limit = LIMITS.words[field]
  const words = countWords(text)
  if (words > limit) throw new Refused(`${field} is ${words} words; the limit is ${limit}`)
  return text.trim()
}

export function openLedger(file, { now = () => Date.now(), onEvent = () => {} } = {}) {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  const hasMeta = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'meta'").get() !== undefined
  if (!hasMeta) {
    db.exec(SCHEMA)
    db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run('version', String(VERSION))
  }
  const found = Number(db.prepare("SELECT value FROM meta WHERE key = 'version'").get().value)
  if (found !== VERSION) throw new Error(`ledger ${file} is version ${found}; this code reads version ${VERSION}`)

  const one = (sql, ...values) => decode(db.prepare(sql).get(...values))
  const all = (sql, ...values) => db.prepare(sql).all(...values).map(decode)
  const run = (sql, ...values) => db.prepare(sql).run(...values)
  const told = []
  const record = (project, kind, refs) => {
    run('INSERT INTO event (at, project, kind, refs) VALUES (?, ?, ?, ?)', now(), project, kind, JSON.stringify(refs))
    told.push([project, kind, refs])
  }
  const tell = () => { for (const event of told.splice(0)) onEvent(...event) }
  const atomic = (work) => {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      db.exec('COMMIT')
      tell()
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      told.length = 0
      throw error
    }
  }

  const project = (id) => one('SELECT * FROM project WHERE id = ?', id)
  const task = (id) => one('SELECT * FROM task WHERE id = ?', id)
  const attempt = (id) => one('SELECT * FROM attempt WHERE id = ?', id)
  const requireTask = (id) => task(id) ?? (() => { throw new Refused(`no task ${id}`) })()
  const requireAttempt = (id) => attempt(id) ?? (() => { throw new Refused(`no attempt ${id}`) })()
  const setTaskState = (row, state) => { run('UPDATE task SET state = ?, updated_at = ? WHERE id = ?', state, now(), row.id) }
  const running = (projectId) => all("SELECT * FROM task WHERE project = ? AND state = 'running' ORDER BY id", projectId)

  return {
    close: () => db.close(),
    project,
    task,
    attempt,
    projectByDir: (dir) => one('SELECT * FROM project WHERE dir = ?', dir),
    attemptOfSession: (session) => one('SELECT * FROM attempt WHERE session = ?', session),
    projects: () => all('SELECT * FROM project ORDER BY created_at'),
    tasks: (projectId) => all('SELECT * FROM task WHERE project = ? ORDER BY id', projectId),
    tasksOfSession: (session) => all('SELECT * FROM task WHERE session = ? ORDER BY id', session),
    attempts: (taskId) => all('SELECT * FROM attempt WHERE task = ? ORDER BY id', taskId),
    evidence: (attemptId) => all('SELECT * FROM evidence WHERE attempt = ? ORDER BY id', attemptId),
    sources: (ids) => ids.map((id) => one('SELECT * FROM source WHERE id = ?', id)),
    sourceOf: (session, message) => one('SELECT * FROM source WHERE session = ? AND message = ?', session, message),
    accepted: (taskId) => one("SELECT seq FROM event WHERE kind = 'accept' AND json_extract(refs, '$.task') = ?", taskId) !== undefined,
    projectSources(projectId) {
      const named = new Set(all('SELECT sources FROM task WHERE project = ?', projectId).flatMap((row) => row.sources))
      return all('SELECT * FROM source ORDER BY id').filter((row) => row.project === projectId || named.has(row.id))
    },
    events: (projectId, after = 0) => all('SELECT * FROM event WHERE project = ? AND seq > ? ORDER BY seq', projectId, after),

    addProject({ id, dir, width = LIMITS.width }) {
      return atomic(() => {
        run('INSERT INTO project (id, dir, width, created_at) VALUES (?, ?, ?, ?)', id, dir, width, now())
        record(id, 'project', { dir })
        return project(id)
      })
    },

    addSource({ project: projectId = null, person, session, message, text, at }) {
      return atomic(() => {
        const known = one('SELECT * FROM source WHERE session = ? AND message = ?', session, message)
        if (known !== undefined) return known
        const { lastInsertRowid } = run('INSERT INTO source (project, person, session, message, text, at) VALUES (?, ?, ?, ?, ?, ?)', projectId, person, session, message, text, at)
        return one('SELECT * FROM source WHERE id = ?', lastInsertRowid)
      })
    },

    dispatch({ project: projectId, session, title, goal, task: text = '', areas = [''], doneWhen = '', check = '', sources = [], continues = null, route }) {
      return atomic(() => {
        if (project(projectId) === undefined) throw new Refused(`no project ${projectId}`)
        if (typeof goal !== 'string' || goal.trim() === '') throw new Refused('a task opens with the goal it serves')
        for (const id of sources) {
          const source = one('SELECT project FROM source WHERE id = ?', id)
          if (source === undefined || (source.project !== null && source.project !== projectId)) throw new Refused(`source ${id} is not a message of a person that this project can quote`)
        }
        if (continues !== null && task(continues)?.project !== projectId) throw new Refused(`task ${continues} is not an earlier task of this project`)
        if (!Array.isArray(areas) || areas.length === 0) throw new Refused('the scope is a list of paths; leave it out for the whole project')
        const normalized = [...new Set(areas.map((area) => {
          try {
            return normalizeArea(area)
          } catch (error) {
            throw new Refused(error.message)
          }
        }))].sort()
        if (check.includes('\n')) throw new Refused('the check is one command')
        const at = now()
        const { lastInsertRowid } = run(
          'INSERT INTO task (project, session, title, goal, task, areas, done_when, check_command, sources, continues, route, state, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          projectId, session, capped('title', title), goal.trim(), text.trim(), JSON.stringify(normalized), doneWhen.trim(), check.trim(), JSON.stringify(sources), continues, route ?? null, 'queued', at, at,
        )
        record(projectId, 'dispatch', { task: Number(lastInsertRowid), sources, session, ...(continues === null ? {} : { continues }) })
        return task(lastInsertRowid)
      })
    },

    startable(projectId) {
      const room = project(projectId).width - running(projectId).length
      return room <= 0 ? [] : all("SELECT * FROM task WHERE project = ? AND state = 'queued' ORDER BY id LIMIT ?", projectId, room)
    },

    waitingOn(taskId) {
      const row = requireTask(taskId)
      if (row.state !== 'queued') return undefined
      const busy = running(row.project)
      return busy.length >= project(row.project).width ? { width: busy.length } : undefined
    },

    begin(taskId, { route, dir, brief, commits }) {
      return atomic(() => {
        const row = requireTask(taskId)
        if (row.state !== 'queued') throw new Refused(`task ${taskId} is ${row.state}, not queued`)
        const { lastInsertRowid } = run('INSERT INTO attempt (task, route, dir, brief, commits, state, started_at) VALUES (?, ?, ?, ?, ?, ?, ?)', taskId, route ?? null, dir, brief, JSON.stringify(commits), 'running', now())
        setTaskState(row, 'running')
        record(row.project, 'begin', { task: row.id, attempt: Number(lastInsertRowid), route: route ?? null })
        return attempt(lastInsertRowid)
      })
    },

    bind(attemptId, session) {
      run('UPDATE attempt SET session = ? WHERE id = ?', session, attemptId)
      return attempt(attemptId)
    },

    seal(attemptId, head) {
      run('UPDATE attempt SET head = ? WHERE id = ?', head, attemptId)
      return attempt(attemptId)
    },

    briefed: (attemptId) => one("SELECT seq FROM event WHERE kind = 'brief' AND json_extract(refs, '$.attempt') = ?", attemptId) !== undefined,
    unbound: () => all("SELECT * FROM attempt WHERE state = 'running' AND session IS NULL ORDER BY id"),
    live: () => all("SELECT * FROM attempt WHERE state = 'running' AND session IS NOT NULL ORDER BY id"),
    roles: () => [
      ...all('SELECT attempt.session AS session, task.project AS project, task.id AS task, task.state AS state, attempt.state AS attempt FROM attempt JOIN task ON task.id = attempt.task WHERE attempt.session IS NOT NULL ORDER BY attempt.id').map((row) => ({ ...row, role: 'worker' })),
    ],

    report(attemptId, { state, changed = '', checked = '', notChecked = '', open = '', setAside = '' }) {
      return atomic(() => {
        const row = requireAttempt(attemptId)
        if (!REPORT_STATES.includes(state)) throw new Refused(`a report is one of ${REPORT_STATES.join(', ')}`)
        if (!LIVE_ATTEMPTS.includes(row.state)) throw new Refused(`attempt ${attemptId} is ${row.state}`)
        run('UPDATE attempt SET report = ? WHERE id = ?', JSON.stringify({ state, changed, checked, notChecked, open, setAside }), attemptId)
        record(requireTask(row.task).project, 'report', { task: row.task, attempt: row.id, state })
        return attempt(attemptId)
      })
    },

    addEvidence(attemptId, { command, exitCode, outputFile }) {
      return atomic(() => {
        const row = requireAttempt(attemptId)
        run('INSERT INTO evidence (attempt, command, exit_code, output_file, at) VALUES (?, ?, ?, ?, ?)', attemptId, command, exitCode, outputFile, now())
        run('UPDATE attempt SET checks = checks + 1 WHERE id = ?', attemptId)
        record(requireTask(row.task).project, 'check', { task: row.task, attempt: row.id, exitCode })
        return attempt(attemptId)
      })
    },

    needsCheck(attemptId) {
      const row = requireAttempt(attemptId)
      return requireTask(row.task).check_command !== '' && row.report?.state !== 'blocked'
    },

    verdict(attemptId) {
      const row = requireAttempt(attemptId)
      const last = one('SELECT * FROM evidence WHERE attempt = ? ORDER BY id DESC LIMIT 1', attemptId)
      if (row.report?.state === 'blocked') return { state: 'blocked' }
      if (last !== undefined && last.exit_code !== 0) return row.checks <= LIMITS.checkRetries ? { retry: last } : { state: 'failed' }
      return { state: row.report?.state === 'pass' ? 'done' : 'review' }
    },

    settle(attemptId, { state, answerClip = '', answerFile = null }) {
      return atomic(() => {
        const row = requireAttempt(attemptId)
        const parent = requireTask(row.task)
        if (!TASK_STATES.includes(state) || state === 'queued' || state === 'running') throw new Refused(`an attempt settles as review, done, failed or blocked, not ${state}`)
        run("UPDATE attempt SET state = 'settled', answer_clip = ?, answer_file = ?, ended_at = ? WHERE id = ?", answerClip, answerFile, now(), attemptId)
        for (const open of all("SELECT id FROM ask WHERE attempt = ? AND state = 'open'", attemptId)) {
          run("UPDATE ask SET state = 'moot', answered_at = ? WHERE id = ?", now(), open.id)
          record(parent.project, 'moot', { ask: open.id, task: parent.id, attempt: row.id })
        }
        setTaskState(parent, state)
        record(parent.project, 'settle', { task: parent.id, attempt: row.id, state })
        return task(parent.id)
      })
    },

    accept(taskId, { by, landed = null }) {
      return atomic(() => {
        const row = requireTask(taskId)
        if (row.state !== 'review' && row.state !== 'done') throw new Refused(`task ${taskId} is ${row.state}, neither review nor done`)
        setTaskState(row, 'done')
        run('UPDATE task SET landed = ? WHERE id = ?', landed, taskId)
        record(row.project, 'accept', { task: row.id, by, ...(landed === null ? {} : { landed }) })
        return task(taskId)
      })
    },

    post({ project: projectId, task: taskId = null, author, kind, text, file = null, names = [] }) {
      return atomic(() => {
        if (!POST_KINDS.includes(kind)) throw new Refused(`a post is one of ${POST_KINDS.join(', ')}`)
        const { lastInsertRowid } = run('INSERT INTO post (project, task, author, kind, text, file, names, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', projectId, taskId, author, kind, text, file, JSON.stringify(names), now())
        record(projectId, 'post', { post: Number(lastInsertRowid), task: taskId, kind, names })
        return one('SELECT * FROM post WHERE id = ?', lastInsertRowid)
      })
    },

    board(projectId, after = 0) {
      return all('SELECT * FROM post WHERE project = ? AND id > ? ORDER BY id', projectId, after)
    },

    ask({ attempt: attemptId, kind = 'question', question, options = [] }) {
      return atomic(() => {
        const row = requireAttempt(attemptId)
        const parent = requireTask(row.task)
        const { lastInsertRowid } = run('INSERT INTO ask (project, task, attempt, kind, question, options, state, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', parent.project, parent.id, attemptId, kind, question, JSON.stringify(options), 'open', now())
        record(parent.project, 'ask', { ask: Number(lastInsertRowid), task: parent.id, attempt: attemptId })
        return one('SELECT * FROM ask WHERE id = ?', lastInsertRowid)
      })
    },

    answer(askId, { by, text }) {
      return atomic(() => {
        const row = one('SELECT * FROM ask WHERE id = ?', askId)
        if (row === undefined) throw new Refused(`no question ${askId}`)
        if (row.state !== 'open') throw new Refused(`question ${askId} is ${row.state}`)
        run("UPDATE ask SET state = 'answered', answer = ?, answered_by = ?, answered_at = ? WHERE id = ?", text, by, now(), askId)
        record(row.project, 'answer', { ask: row.id, task: row.task, attempt: row.attempt, by })
        return one('SELECT * FROM ask WHERE id = ?', askId)
      })
    },

    openAsks: () => all("SELECT ask.*, task.title AS title FROM ask JOIN task ON task.id = ask.task WHERE ask.state = 'open' ORDER BY ask.id"),
    askRow: (id) => one('SELECT * FROM ask WHERE id = ?', id),
    asks: (projectId, state = 'open') => all('SELECT * FROM ask WHERE project = ? AND state = ? ORDER BY id', projectId, state),

    note(projectId, kind, refs) {
      record(projectId, kind, refs)
      tell()
    },
  }
}
