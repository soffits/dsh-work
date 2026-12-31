import { outside, overlap } from './areas.js'
import { buildBrief } from './brief.js'
import { LIMITS, Refused, capPost } from './ledger.js'
import { clip } from './words.js'

export const PROGRAM = 'work'
export const requestId = (...parts) => [PROGRAM, ...parts].join(':')
export const isProgramRequest = (id) => typeof id === 'string' && id.startsWith(`${PROGRAM}:`)

function reportLines(report) {
  if (report === null || report === undefined) return ['The worker ended its turn without a report.']
  const fields = [['Changed', report.changed], ['Checked', report.checked], ['Not checked', report.notChecked], ['Open', report.open]]
  return [`Report: ${report.state}`, ...fields.filter(([, value]) => value !== '').map(([label, value]) => `${label}: ${value}`)]
}

export function settleNotice({ task, attempt, evidence, held }) {
  const check = evidence === undefined ? [] : [`Check: \`${evidence.command}\` exited ${evidence.exit_code} (output: ${evidence.output_file})`]
  const answer = attempt.answer_clip === '' || attempt.answer_clip === null ? [] : [`Last answer: ${attempt.answer_clip}`, ...(attempt.answer_file === null ? [] : [`Whole answer: ${attempt.answer_file}`])]
  const landed = typeof task.landed === 'string'
  const waits = task.state === 'review' && attempt.head !== null && attempt.head !== undefined ? ['A person accepts and merges it on the project page; nobody merges it by hand.'] : []
  const landing = landed ? [`In the project as ${task.landed}.`] : [...(held === undefined ? [] : [`Not in the project yet: ${held.text}.`]), ...waits]
  return clip([`Task ${task.id} "${task.title}" is ${task.state}.`, ...landing, ...reportLines(attempt.report), ...check, ...(attempt.session === null ? [] : [landed ? `Worker session: ${attempt.session}` : `Worker session: ${attempt.session}, in ${attempt.dir}`]), ...answer].join('\n'), LIMITS.clip.settle)
}

export function createEngine({ ledger, host }) {
  const leadOf = (session) => ledger.projectOfLead(session) ?? (() => { throw new Refused('this session leads no project') })()
  const attemptOf = (session) => {
    const attempt = ledger.attemptOfSession(session)
    if (attempt === undefined) throw new Refused('this session holds no task')
    return { attempt, task: ledger.task(attempt.task) }
  }
  const projectOf = (session) => ledger.projectOfLead(session)?.id ?? ledger.task(ledger.attemptOfSession(session)?.task)?.project

  async function start(task) {
    const project = ledger.project(task.project)
    let place
    try {
      place = await host.prepare({ project, task })
    } catch (error) {
      const attempt = ledger.begin(task.id, { route: task.route, dir: project.dir, brief: '', commits: {} })
      return refuse(attempt, error)
    }
    const brief = buildBrief({ task, sources: ledger.sources(task.sources), posts: ledger.board(project.id).length, repos: Object.keys(place.commits), project: project.dir })
    return open(project, task, ledger.begin(task.id, { route: task.route, dir: place.dir, brief, commits: place.commits }))
  }

  function refuse(attempt, error) {
    ledger.settle(attempt.id, { state: 'failed', answerClip: clip(`The worker could not start: ${error.message}`, LIMITS.clip.post) })
    return ledger.attempt(attempt.id)
  }

  async function open(project, task, attempt) {
    let session
    try {
      session = await host.open({ project, task, attempt })
    } catch (error) {
      await host.discard({ project, attempt })
      return refuse(attempt, error)
    }
    ledger.bind(attempt.id, session)
    return brief(project, ledger.attempt(attempt.id))
  }

  async function brief(project, attempt) {
    await host.send(attempt.session, { id: requestId('brief', attempt.id), text: attempt.brief })
    ledger.note(project.id, 'brief', { attempt: attempt.id })
    return attempt
  }

  async function announce(attempt, { held, quiet = false } = {}) {
    const task = ledger.task(attempt.task)
    const project = ledger.project(task.project)
    const text = settleNotice({ task, attempt, evidence: ledger.evidence(attempt.id).at(-1), held })
    const post = ledger.post({ project: project.id, task: task.id, author: PROGRAM, kind: 'report', text, file: attempt.answer_file, names: ['lead'] })
    if (quiet) ledger.note(project.id, 'wake', { post: post.id, told: 'in the answer to its call' })
    else await wake(project, post)
  }

  async function pump(projectId, { quiet } = {}) {
    const started = []
    for (;;) {
      const [task] = ledger.startable(projectId)
      if (task === undefined) return started
      const attempt = await start(task)
      if (attempt.state === 'running') started.push(attempt)
      else await announce(attempt, { quiet: quiet === task.id })
    }
  }

  async function publish({ project, task, author, kind, text, names, from }) {
    for (const name of names) if (name !== 'lead' && ledger.task(Number(name))?.project !== project) throw new Refused(`${name} is neither "lead" nor a task of this project`)
    const post = ledger.post({ project, task, author, kind, text: capPost(text), names })
    for (const name of names) {
      if (name === 'lead') {
        const lead = ledger.project(project).lead
        if (lead !== from) await host.send(lead, { id: requestId('post', post.id), text: `On the board, from ${post.author}: ${post.text}` })
        continue
      }
      const target = ledger.attempts(Number(name)).at(-1)
      if (target?.state === 'running' && target.session !== from) await host.send(target.session, { id: requestId('post', post.id, target.id), text: `On the board, from ${post.author}: ${post.text}`, steer: true })
    }
    return { post: post.id }
  }

  async function wake(project, post) {
    await host.send(project.lead, { id: requestId('post', post.id), text: post.text })
    ledger.note(project.id, 'wake', { post: post.id })
  }

  async function settle(attempt, state, answer) {
    const file = answer === '' ? null : await host.keep(`attempt-${attempt.id}-answer.md`, answer)
    const before = ledger.task(attempt.task)
    const project = ledger.project(before.project)
    const sealed = await host.seal({ project, task: before, attempt })
    if (sealed !== undefined) ledger.seal(attempt.id, sealed.head)
    let held
    let landed = null
    if (sealed !== undefined && state === 'done') {
      const strayed = outside(sealed.changed, before.areas)
      const marked = strayed.length > 0 ? [] : await host.scan({ project, attempt })
      if (strayed.length > 0) held = { code: 'outside', paths: strayed, text: `it wrote outside its area (${clip(strayed.join(', '), 300)})` }
      else if (marked.length > 0) held = { code: 'private', paths: marked, text: `it adds text that matches a private pattern (${clip(marked.join(', '), 300)})` }
      else ({ held, landed = null } = await host.land({ project, task: before, attempt: ledger.attempt(attempt.id) }))
    }
    const task = ledger.settle(attempt.id, { state: held === undefined ? state : 'review', answerClip: clip(answer, LIMITS.clip.post), answerFile: file, landed, held: held ?? null })
    await host.release(attempt.session)
    if (task.state === 'done') await host.discard({ project, attempt })
    await announce(ledger.attempt(attempt.id), { held })
    await pump(project.id)
    return task
  }

  return {
    pump,

    adopt({ id, dir, lead, width }) {
      const known = ledger.project(id)
      if (known === undefined) return ledger.addProject({ id, dir, lead, width })
      if (known.lead !== lead) throw new Refused(`project ${id} already has a lead conversation`)
      return known
    },

    roles: () => ledger.roles(),
    questions: () => ledger.openAsks(),

    async land(taskId, { by }) {
      const task = ledger.task(taskId)
      if (task?.state !== 'review') throw new Refused(`task ${taskId} is not waiting for review`)
      const project = ledger.project(task.project)
      const attempt = ledger.attempts(taskId).at(-1)
      const { held, landed = null } = attempt.head === null ? {} : await host.land({ project, task, attempt })
      if (held !== undefined) throw new Refused(`task ${taskId} is not in the project: ${held.text}`)
      const done = ledger.accept(taskId, { by, landed })
      if (landed !== null) await host.discard({ project, attempt })
      ledger.post({ project: project.id, task: taskId, author: by, kind: 'notice', text: landed === null ? `${by} accepted task ${taskId}.` : `${by} accepted task ${taskId}; it is in the project as ${landed}.`, names: [] })
      return done
    },

    heard(session, { person, message, text, at }) {
      const project = projectOf(session)
      if (project === undefined) return undefined
      const source = ledger.addSource({ project, person, session, message, text, at })
      const attempt = ledger.attemptOfSession(session)
      if (attempt !== undefined) ledger.post({ project, task: attempt.task, author: person, kind: 'notice', text: `${person} wrote to the worker of task ${attempt.task} directly (source ${source.id}).`, names: ['lead'] })
      return source
    },

    async dispatch(session, fields) {
      const project = leadOf(session)
      const newest = ledger.recentSources(project.id, session, 1)[0]
      const task = ledger.dispatch({ ...fields, sources: fields.sources ?? (newest === undefined ? [] : [newest.id]), project: project.id })
      const started = await pump(project.id, { quiet: task.id })
      const attempt = started.find((row) => row.task === task.id)
      const failed = ledger.task(task.id).state === 'failed' ? ledger.attempts(task.id).at(-1) : undefined
      if (failed !== undefined) throw new Refused(`task ${task.id} is recorded and failed: ${failed.answer_clip}`)
      return attempt === undefined ? { task: task.id, state: 'queued', waiting: ledger.waitingOn(task.id) } : { task: task.id, state: 'running', session: attempt.session }
    },

    async forward(session, { source, task: taskId }) {
      const project = leadOf(session)
      const [found] = ledger.sources([source])
      if (found?.project !== project.id) throw new Refused(`source ${source} is not a message of a person in this project`)
      const attempt = ledger.attempts(taskId).at(-1)
      if (ledger.task(taskId)?.project !== project.id || attempt?.state !== 'running') throw new Refused(`task ${taskId} has no running worker in this project`)
      await host.send(attempt.session, { id: requestId('forward', found.id, attempt.id), text: `${found.person} wrote (source ${found.id}):\n${found.text}`, steer: true })
      ledger.note(project.id, 'deliver', { source: found.id, task: taskId, attempt: attempt.id })
      return { delivered: true, task: taskId }
    },

    async post(session, { text, kind = 'note', names = [] }) {
      const project = projectOf(session)
      if (project === undefined) throw new Refused('this session is in no project')
      const attempt = ledger.attemptOfSession(session)
      return publish({ project, task: attempt?.task ?? null, author: attempt === undefined ? 'lead' : `task ${attempt.task}`, kind, text, names, from: session })
    },

    async say(projectId, { by, text, names = [] }) {
      if (ledger.project(projectId) === undefined) throw new Refused(`no project ${projectId}`)
      return publish({ project: projectId, task: null, author: by, kind: 'note', text, names })
    },

    overview(projectId) {
      const project = ledger.project(projectId)
      if (project === undefined) return undefined
      const tasks = ledger.tasks(projectId)
      return {
        project,
        tasks: tasks.map((task) => ({
          ...task,
          waiting: ledger.waitingOn(task.id) ?? null,
          hold: task.held === null ? null : { code: task.held_code, paths: task.held_paths ?? [], text: task.held },
          attempts: ledger.attempts(task.id).map(({ brief, ...attempt }) => {
            const last = ledger.evidence(attempt.id).at(-1)
            return { ...attempt, check: last === undefined ? null : { command: last.command, exit_code: last.exit_code, output_file: last.output_file } }
          }),
        })),
        posts: ledger.board(projectId),
        questions: ledger.asks(projectId),
        sources: ledger.projectSources(projectId),
        overlaps: tasks.flatMap((first, at) => tasks.slice(at + 1).flatMap((second) => {
          const shared = overlap(first.areas, second.areas)
          return shared === undefined ? [] : [[first.id, second.id, shared]]
        })),
      }
    },

    events(projectId, after = 0) {
      return ledger.events(projectId, after)
    },

    summary() {
      return ledger.projects().map((project) => {
        const states = {}
        for (const task of ledger.tasks(project.id)) states[task.state] = (states[task.state] ?? 0) + 1
        return { ...project, states, questions: ledger.asks(project.id).length }
      })
    },

    board(session, { after = 0, source } = {}) {
      const project = projectOf(session)
      if (project === undefined) throw new Refused('this session is in no project')
      if (source !== undefined) {
        const [found] = ledger.sources([source])
        if (found?.project !== project) throw new Refused(`no source ${source} in this project`)
        return { source: found }
      }
      return {
        tasks: ledger.tasks(project).map((task) => ({ id: task.id, title: task.title, state: task.state, areas: task.areas })),
        posts: ledger.board(project, after).map((post) => ({ id: post.id, task: post.task, author: post.author, kind: post.kind, text: post.text, file: post.file })),
        questions: ledger.asks(project).map((ask) => ({ id: ask.id, task: ask.task, question: ask.question })),
        sources: ledger.recentSources(project, session).map((row) => ({ id: row.id, person: row.person, text: clip(row.text, 200) })),
      }
    },

    report(session, fields) {
      const { attempt } = attemptOf(session)
      ledger.report(attempt.id, fields)
      return { recorded: true }
    },

    async ask(session, { question, options = [], kind = 'question' }) {
      const { attempt, task } = attemptOf(session)
      const ask = ledger.ask({ attempt: attempt.id, kind, question, options })
      await host.notify({ project: ledger.project(task.project), task, ask })
      ledger.post({ project: task.project, task: task.id, author: `task ${task.id}`, kind: 'notice', text: `Question ${ask.id} for a person: ${clip(question, 300)}`, names: [] })
      return { question: ask.id, state: 'open' }
    },

    async answer(askId, { by, text }) {
      const ask = ledger.answer(askId, { by, text })
      const attempt = ledger.attempt(ask.attempt)
      if (attempt.state === 'running') await host.send(attempt.session, { id: requestId('answer', ask.id), text: `${by} answered question ${ask.id} ("${clip(ask.question, 200)}"):\n${text}`, steer: true })
      return ask
    },

    async turnEnded(session, { answer = '', program }) {
      const attempt = ledger.attemptOfSession(session)
      if (attempt === undefined || attempt.state !== 'running' || !program) return undefined
      const task = ledger.task(attempt.task)
      const waiting = ledger.asks(task.project).some((ask) => ask.attempt === attempt.id)
      if (waiting && attempt.report === null) return { waiting: true }
      if (ledger.needsCheck(attempt.id)) {
        const result = await host.check({ dir: attempt.dir, command: task.check_command, name: `attempt-${attempt.id}-check-${attempt.checks + 1}.txt` })
        ledger.addEvidence(attempt.id, { command: task.check_command, exitCode: result.exitCode, outputFile: result.outputFile })
      }
      const verdict = ledger.verdict(attempt.id)
      if (verdict.retry !== undefined) {
        const again = ledger.attempt(attempt.id)
        await host.send(session, { id: requestId('check', attempt.id, again.checks), text: `The check \`${verdict.retry.command}\` exited ${verdict.retry.exit_code}. Its output is in ${verdict.retry.output_file}. Fix what it shows and report again.` })
        return { retry: true }
      }
      return { settled: await settle(attempt, verdict.state, answer) }
    },

    async recover() {
      for (const attempt of ledger.unbound()) {
        const task = ledger.task(attempt.task)
        const reopened = await open(ledger.project(task.project), task, attempt)
        if (reopened.state !== 'running') await announce(reopened)
      }
      for (const attempt of ledger.live()) if (!ledger.briefed(attempt.id)) await brief(ledger.project(ledger.task(attempt.task).project), attempt)
      const sent = new Set()
      const pending = []
      for (const project of ledger.projects()) {
        for (const event of ledger.events(project.id)) {
          if (event.kind === 'wake') sent.add(event.refs.post)
          if (event.kind === 'post' && event.refs.kind === 'report') pending.push([project, event.refs.post])
        }
      }
      for (const [project, id] of pending) {
        if (sent.has(id)) continue
        const post = ledger.board(project.id, id - 1)[0]
        await wake(project, post)
      }
    },
  }
}
