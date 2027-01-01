import { buildBrief } from './brief.js'
import { LIMITS, Refused } from './ledger.js'
import { clip } from './words.js'

export const PROGRAM = 'work'
export const PARENT = 'parent'
export const requestId = (...parts) => [PROGRAM, ...parts].join(':')
export const isProgramRequest = (id) => typeof id === 'string' && id.startsWith(`${PROGRAM}:`)
export const PROGRAM_SENDER = { kind: 'external', channel: PROGRAM, id: PROGRAM, name: 'the work program' }
export const isPerson = (source) => source?.kind === 'user' && !isProgramRequest(source.rpcId) && !LIMITS.notPeople.includes(source.principal?.kind)

function reportLines(report) {
  if (report === null || report === undefined) return ['The worker ended its turn without a report.']
  const fields = [['Changed', report.changed], ['Checked', report.checked], ['Not checked', report.notChecked], ['Open', report.open], ['Set aside', report.setAside]]
  return [`Report: ${report.state}`, ...fields.filter(([, value]) => value !== '' && value !== undefined).map(([label, value]) => `${label}: ${value}`)]
}

export function settleNotice({ task, attempt, evidence, branch }) {
  const check = evidence === undefined ? [] : [`Check: \`${evidence.command}\` exited ${evidence.exit_code} (output: ${evidence.output_file})`]
  const answer = attempt.answer_clip === '' || attempt.answer_clip === null ? [] : [`Last answer: ${attempt.answer_clip}`, ...(attempt.answer_file === null ? [] : [`Whole answer: ${attempt.answer_file}`])]
  const where = attempt.session === null ? [] : [`Worker session: ${attempt.session}, in ${attempt.dir}${branch === undefined ? '' : `, on branch ${branch}`}`]
  return clip([`Task ${task.id} "${task.title}" is ${task.state}.`, ...reportLines(attempt.report), ...check, ...where, ...answer].join('\n'), LIMITS.clip.settle)
}

export function createEngine({ ledger, host }) {
  const workerOf = (session) => {
    const attempt = ledger.attemptOfSession(session)
    return attempt === undefined ? undefined : { attempt, task: ledger.task(attempt.task) }
  }
  const pumping = new Map()
  const reported = new Set()
  const readable = (source, session, projects) => source !== undefined && (source.session === session || (source.project !== null && projects.includes(source.project)))
  const requireWorker = (session) => workerOf(session) ?? (() => { throw new Refused('this session holds no task') })()

  async function projectAt(dir) {
    if (typeof dir !== 'string' || dir.trim() === '') throw new Refused('name the project: the path of its folder')
    const place = await host.locate(dir)
    return ledger.projectByDir(place.dir) ?? ledger.addProject(place)
  }

  async function quotable(session, limit) {
    return (await host.recent(session, limit)).map((message) => ledger.addSource({ ...message, session }))
  }

  async function start(task) {
    const project = ledger.project(task.project)
    const earlier = task.continues === null ? undefined : ledger.attempts(task.continues).at(-1)
    let place
    try {
      place = await host.prepare({ project, task, after: earlier })
    } catch (error) {
      const attempt = ledger.begin(task.id, { route: task.route, dir: project.dir, brief: '', commits: {} })
      return refuse(attempt, error)
    }
    const brief = buildBrief({
      task,
      sources: ledger.sources(task.sources),
      posts: ledger.board(project.id).length,
      repos: Object.keys(place.commits),
      project: project.dir,
      others: ledger.tasks(project.id).filter((other) => other.state === 'running' && other.id !== task.id),
      earlier: earlier === undefined ? undefined : { task: ledger.task(task.continues), attempt: earlier, branch: host.branch(earlier), landed: ledger.task(task.continues).landed },
    })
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

  async function announce(attempt, { quiet = false } = {}) {
    const task = ledger.task(attempt.task)
    const text = settleNotice({ task, attempt, evidence: ledger.evidence(attempt.id).at(-1), branch: host.branch(attempt) })
    const post = ledger.post({ project: task.project, task: task.id, author: PROGRAM, kind: 'report', text, file: attempt.answer_file, names: [PARENT] })
    if (quiet) ledger.note(task.project, 'wake', { post: post.id, told: 'in the answer to its call' })
    else await wake(task, post)
  }

  function pump(projectId, options) {
    const next = (pumping.get(projectId) ?? Promise.resolve()).then(() => pumpNow(projectId, options))
    pumping.set(projectId, next.catch(() => {}))
    return next
  }

  async function pumpNow(projectId, { quiet } = {}) {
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
    const targets = []
    const asleep = []
    for (const name of names) {
      if (name === PARENT) {
        if (task === null) throw new Refused(`"${PARENT}" is the session that gave a worker its task; only a worker can name it`)
        targets.push({ session: ledger.task(task).session, steer: false })
        continue
      }
      if (ledger.task(Number(name))?.project !== project) throw new Refused(`${name} is neither "${PARENT}" nor a task of this project`)
      if (Number(name) === task) throw new Refused(`task ${name} is your own; name the one you want an answer from`)
      const attempt = ledger.attempts(Number(name)).at(-1)
      if (attempt?.state === 'running') targets.push({ session: attempt.session, steer: true, attempt: attempt.id })
      else asleep.push(Number(name))
    }
    const post = ledger.post({ project, task, author, kind, text: text.trim(), names })
    for (const target of targets) {
      if (target.session === from) continue
      await host.send(target.session, { id: requestId('post', post.id, ...(target.attempt === undefined ? [] : [target.attempt])), text: `On the board, from ${post.author}: ${post.text}`, steer: target.steer })
    }
    return { post: post.id, ...(asleep.length === 0 ? {} : { noWorker: asleep, note: 'a task with no running worker reads the board only if it is continued' }) }
  }

  function awaited(attempt) {
    const task = ledger.task(attempt.task)
    const posts = ledger.board(task.project)
    const asked = posts.findLast((post) => post.task === task.id && post.author === `task ${task.id}` && post.names.length > 0 && post.at >= attempt.started_at)
    if (asked === undefined || posts.some((post) => post.id > asked.id && post.names.map(String).includes(String(task.id)))) return { asked, from: [] }
    return { asked, from: asked.names.filter((name) => name === PARENT || ledger.attempts(Number(name)).at(-1)?.state === 'running') }
  }

  async function tellWaiters(settled) {
    for (const other of ledger.live()) {
      const task = ledger.task(other.task)
      if (other.id === settled.id || task.project !== ledger.task(settled.task).project || other.report !== null) continue
      const { asked, from } = awaited(other)
      if (asked === undefined || from.length > 0 || !asked.names.map(String).includes(String(settled.task))) continue
      if (ledger.board(task.project).some((post) => post.id > asked.id && post.names.map(String).includes(String(task.id)))) continue
      await host.send(other.session, { id: requestId('unanswered', asked.id, settled.id), text: `Task ${settled.task} settled without answering your post on the board; its report is there (\`work_board\`). Go on with what you have.`, steer: true }).catch(() => {})
    }
  }

  async function wake(task, post) {
    try {
      await host.send(task.session, { id: requestId('post', post.id), text: post.text })
    } catch (error) {
      ledger.note(task.project, 'unsent', { post: post.id, why: clip(String(error?.message ?? error), 200) })
      return
    }
    ledger.note(task.project, 'wake', { post: post.id })
  }

  async function settle(attempt, state, answer) {
    const file = answer === '' ? null : await host.keep(`attempt-${attempt.id}-answer.md`, answer)
    const before = ledger.task(attempt.task)
    const project = ledger.project(before.project)
    let unsealed = ''
    try {
      const sealed = await host.seal({ project, task: before, attempt })
      if (sealed !== undefined) ledger.seal(attempt.id, sealed.head)
    } catch (error) {
      unsealed = `The program could not commit what the worker left in ${attempt.dir}: ${clip(String(error?.message ?? error), 300)}\n`
    }
    const task = ledger.settle(attempt.id, { state: unsealed !== '' && state === 'done' ? 'review' : state, answerClip: clip(unsealed + answer, LIMITS.clip.post), answerFile: file })
    await host.release(attempt.session)
    if (task.state === 'done') await host.tidy({ project, attempt })
    await announce(ledger.attempt(attempt.id))
    await tellWaiters(attempt)
    await pump(project.id)
    return task
  }

  function replyAwaited(task) {
    const attempt = ledger.attempts(task.id).at(-1)
    if (attempt?.state !== 'running' || attempt.report !== null) return null
    const { from } = awaited(attempt)
    return from.length === 0 ? null : { reply: from }
  }

  return {
    pump,
    projectAt,

    roles: () => ledger.roles(),
    questions: () => ledger.openAsks(),

    async land(taskId, { by }) {
      const task = ledger.task(taskId)
      if (task === undefined || (task.state !== 'review' && task.state !== 'done')) throw new Refused(`task ${taskId} has no finished work to merge`)
      if (task.landed !== null) throw new Refused(`task ${taskId} is in the project already, as ${task.landed}`)
      if (ledger.accepted(taskId)) throw new Refused(`task ${taskId} was accepted already; it left nothing to merge`)
      const project = ledger.project(task.project)
      const attempt = ledger.attempts(taskId).at(-1)
      const { refused, partly, landed = null } = attempt.head === null ? {} : await host.land({ project, task, attempt })
      if (refused !== undefined) throw new Refused(partly === undefined ? `task ${taskId} is not in the project: ${refused}` : `task ${taskId} is only partly in the project: ${refused}; already merged: ${partly}`)
      const done = ledger.accept(taskId, { by, landed })
      if (landed !== null) await host.discard({ project, attempt })
      ledger.post({ project: project.id, task: taskId, author: by, kind: 'notice', text: landed === null ? `${by} accepted task ${taskId}.` : `${by} accepted task ${taskId}; it is in the project as ${landed}.`, names: [] })
      return done
    },

    heard(session, { person, message, text, at }) {
      const worker = workerOf(session)
      if (worker === undefined) return undefined
      const known = ledger.sourceOf(session, message)
      if (known !== undefined) return known
      const source = ledger.addSource({ project: worker.task.project, person, session, message, text, at })
      ledger.post({ project: worker.task.project, task: worker.task.id, author: person, kind: 'notice', text: `${person} wrote to the worker of task ${worker.task.id} directly (source ${source.id}).`, names: [] })
      return source
    },

    async dispatch(session, { project: dir, sources, ...fields }) {
      if (workerOf(session) !== undefined) throw new Refused('a worker does not hand its task on')
      const project = await projectAt(dir)
      const named = sources ?? (await quotable(session, 1)).map((source) => source.id)
      for (const [at, found] of ledger.sources(named).entries()) if (!readable(found, session, [project.id])) throw new Refused(`source ${named[at]} is not a message a person wrote in this session or to a worker of this project`)
      const task = ledger.dispatch({ ...fields, sources: named, project: project.id, session })
      await pump(project.id, { quiet: task.id })
      const attempt = ledger.attempts(task.id).findLast((row) => row.state === 'running')
      const failed = ledger.task(task.id).state === 'failed' ? ledger.attempts(task.id).at(-1) : undefined
      if (failed !== undefined) throw new Refused(`task ${task.id} is recorded and failed: ${failed.answer_clip}`)
      const quoted = named.length === 0 ? { quoted: 'nobody: the brief says no person asked for this piece' } : { quoted: named }
      return attempt === undefined ? { task: task.id, state: 'queued', waiting: ledger.waitingOn(task.id), ...quoted } : { task: task.id, state: 'running', session: attempt.session, ...quoted }
    },

    async forward(session, { source, task: taskId }) {
      const [found] = ledger.sources([source])
      if (found === undefined || found.session !== session) throw new Refused(`source ${source} is not a message a person wrote in this session`)
      const attempt = ledger.attempts(taskId).at(-1)
      if (attempt?.state !== 'running') throw new Refused(`task ${taskId} has no running worker`)
      const task = ledger.task(taskId)
      await host.send(attempt.session, { id: requestId('forward', found.id, attempt.id), text: `${found.person} wrote (source ${found.id}):\n${found.text}`, steer: true })
      ledger.note(task.project, 'deliver', { source: found.id, task: taskId, attempt: attempt.id })
      return { delivered: true, task: taskId }
    },

    async post(session, { text, kind = 'note', names = [], project: dir }) {
      const length = Array.from(String(text).trim()).length
      if (length > LIMITS.chars.post) throw new Refused(`a post holds at most ${LIMITS.chars.post} characters and this one has ${length}; split it, or put the long part in a file and name the file`)
      const worker = workerOf(session)
      if (worker !== undefined) return publish({ project: worker.task.project, task: worker.task.id, author: `task ${worker.task.id}`, kind, text, names, from: session })
      const named = names.map((name) => ledger.task(Number(name))).find((task) => task !== undefined)
      const project = named?.project ?? (await projectAt(dir)).id
      return publish({ project, task: null, author: 'the dispatcher', kind, text, names, from: session })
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
        sessions: [...new Set(tasks.map((task) => task.session))],
        tasks: tasks.map((task) => ({
          ...task,
          accepted: ledger.accepted(task.id),
          waiting: ledger.waitingOn(task.id) ?? replyAwaited(task),
          attempts: ledger.attempts(task.id).map(({ brief, ...attempt }) => {
            const last = ledger.evidence(attempt.id).at(-1)
            return { ...attempt, branch: host.branch(attempt) ?? null, check: last === undefined ? null : { command: last.command, exit_code: last.exit_code, output_file: last.output_file } }
          }),
        })),
        posts: ledger.board(projectId),
        questions: ledger.asks(projectId),
        sources: ledger.projectSources(projectId),
      }
    },

    events(projectId, after = 0) {
      return ledger.events(projectId, after)
    },

    summary() {
      return ledger.projects().map((project) => {
        const states = {}
        const tasks = ledger.tasks(project.id)
        for (const task of tasks) states[task.state] = (states[task.state] ?? 0) + 1
        return { ...project, sessions: [...new Set(tasks.map((task) => task.session))], states, questions: ledger.asks(project.id).length }
      })
    },

    async board(session, { after = 0, source, project: dir } = {}) {
      if (source !== undefined) {
        const [found] = ledger.sources([source])
        const own = workerOf(session)?.task
        const projects = own === undefined ? ledger.tasksOfSession(session).map((task) => task.project) : [own.project]
        if (!readable(found, session, projects) && own?.sources.includes(found?.id) !== true) throw new Refused(`no source ${source} that this session can read`)
        return { source: found }
      }
      const worker = workerOf(session)
      const brief = (task) => ({ id: task.id, title: task.title, state: task.state, scope: task.areas })
      if (worker === undefined && dir === undefined) {
        return {
          tasks: ledger.tasksOfSession(session).map((task) => ({ ...brief(task), project: ledger.project(task.project).dir })),
          people: (await quotable(session, 10)).map((row) => ({ source: row.id, person: row.person, text: clip(row.text, 200) })),
        }
      }
      const project = worker === undefined ? (await projectAt(dir)).id : worker.task.project
      return {
        tasks: ledger.tasks(project).map(brief),
        posts: ledger.board(project, after).map((post) => ({ id: post.id, task: post.task, author: post.author, kind: post.kind, text: post.text, file: post.file })),
        questions: ledger.asks(project).map((ask) => ({ id: ask.id, task: ask.task, question: ask.question })),
        ...(worker === undefined ? { people: (await quotable(session, 10)).map((row) => ({ source: row.id, person: row.person, text: clip(row.text, 200) })) } : {}),
      }
    },

    report(session, fields) {
      const { attempt } = requireWorker(session)
      ledger.report(attempt.id, fields)
      reported.add(session)
      return { recorded: true }
    },

    async ask(session, { question, options = [], kind = 'question' }) {
      const { attempt, task } = requireWorker(session)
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

    async turnEnded(session, { answer = '', program, reason = 'completed' }) {
      const attempt = ledger.attemptOfSession(session)
      const fresh = reported.delete(session)
      if (attempt === undefined || attempt.state !== 'running') return undefined
      const task = ledger.task(attempt.task)
      if (reason !== 'completed') {
        const post = ledger.post({ project: task.project, task: task.id, author: PROGRAM, kind: 'notice', text: `The worker of task ${task.id} stopped before it finished (${clip(reason, 200)}). The task is still open, and a post that names it starts the worker again.`, names: [PARENT] })
        await wake(task, post)
        return { stopped: reason }
      }
      if (!program && !fresh) return undefined
      const waiting = ledger.asks(task.project).some((ask) => ask.attempt === attempt.id)
      const unreported = attempt.report === null || !fresh
      if (waiting && unreported) return { waiting: true }
      if (unreported && awaited(attempt).from.length > 0) return { waiting: true }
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
      const careful = async (what, work) => {
        try {
          await work()
        } catch (error) {
          host.warn?.(`work: recover: ${what}: ${error?.message ?? error}`)
        }
      }
      for (const attempt of ledger.unbound()) {
        await careful(`attempt ${attempt.id}`, async () => {
          const task = ledger.task(attempt.task)
          const reopened = await open(ledger.project(task.project), task, attempt)
          if (reopened.state !== 'running') await announce(reopened)
        })
      }
      for (const attempt of ledger.live()) if (!ledger.briefed(attempt.id)) await careful(`brief of attempt ${attempt.id}`, () => brief(ledger.project(ledger.task(attempt.task).project), attempt))
      const sent = new Set()
      const pending = []
      for (const project of ledger.projects()) {
        for (const event of ledger.events(project.id)) {
          if (event.kind === 'wake') sent.add(event.refs.post)
          if (event.kind === 'post' && event.refs.names?.includes(PARENT) && event.refs.task !== null && (event.refs.kind === 'report' || event.refs.kind === 'notice')) pending.push([project, event.refs])
        }
      }
      for (const [project, refs] of pending) {
        if (sent.has(refs.post)) continue
        const post = ledger.board(project.id, refs.post - 1)[0]
        if (post.author === PROGRAM) await wake(ledger.task(refs.task), post)
      }
      for (const project of ledger.projects()) await careful(`queue of ${project.dir}`, () => pump(project.id))
    },
  }
}
