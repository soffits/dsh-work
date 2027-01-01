import { readFileSync } from 'node:fs'
import { LIMITS } from './ledger.js'
import { clip } from './words.js'

export const WORKER_PAGE = readFileSync(new URL('./worker.md', import.meta.url), 'utf8').trim()
export const NOBODY_ASKED = 'No person asked for this piece. The agent that gave it to you started it on its own.'
const BY_AGENT = 'written by the agent that gave you this task'

function quote(text) {
  return text.split('\n').map((line) => `> ${line}`).join('\n')
}

function sourceBlock(source) {
  const whole = Array.from(source.text).length <= LIMITS.clip.source
  const head = `${source.person}, ${new Date(source.at).toISOString()} (source ${source.id})`
  const tail = whole ? '' : `\n(cut here; \`work_board\` with \`source: ${source.id}\` gives the whole message)`
  return `${head}:\n${quote(clip(source.text, LIMITS.clip.source))}${tail}`
}

function earlierBlock({ task, attempt, branch, landed }) {
  const report = attempt.report === null ? 'It ended without a report.' : Object.entries(attempt.report).filter(([, value]) => value !== '' && value !== undefined).map(([key, value]) => `${key}: ${value}`).join('\n')
  const place = landed !== null && landed !== undefined ? `Its work is in the project already, as ${landed}, and your folder starts from the project as it is now.` : branch === undefined ? `Its folder: ${attempt.dir}` : `Your folder starts from its branch ${branch}.`
  return `## Earlier work\n\nThis piece continues task ${task.id}, "${task.title}". ${place}\nIts last answer: ${attempt.answer_file ?? 'none was kept'}\n\n${report}`
}

export function buildBrief({ task, sources, posts, repos = [], project, earlier, others = [] }) {
  const apart = repos.filter((repo) => repo !== '')
  const scope = task.areas.every((area) => area === '') ? [] : [`Scope: ${task.areas.join(', ')}`]
  const where = repos.length === 0 ? [`This project has no git repository, so your folder is the project folder itself, and every other worker on it writes there too.`] : apart.length === 0 ? [] : [`Your folder holds your own working copy of: ${apart.join(', ')}. The rest of the project is in ${project}; read there, write in your folder.`]
  const bar = task.done_when === '' ? [] : [`Done when: ${task.done_when}`]
  const check = task.check_command === '' ? [] : [`The program runs \`${task.check_command}\` in your folder after your report.`]
  const piece = [task.task, ...scope, ...bar, ...check].filter((line) => line !== '')
  return [
    WORKER_PAGE,
    `# Task ${task.id}: ${task.title}`,
    `## Their words\n\n${sources.length === 0 ? NOBODY_ASKED : sources.map(sourceBlock).join('\n\n')}`,
    `## Goal (${BY_AGENT})\n\n${task.goal}`,
    ...(piece.length === 0 ? [] : [`## Task (${BY_AGENT})\n\n${piece.join('\n')}`]),
    ...(where.length === 0 ? [] : [`## Your folder\n\n${where[0]}`]),
    ...(earlier === undefined ? [] : [earlierBlock(earlier)]),
    `## The board\n\n${[posts === 0 ? 'Nothing is on the project\'s board yet.' : `The project's board holds ${posts} ${posts === 1 ? 'post' : 'posts'}; read them with \`work_board\`.`, ...(others.length === 0 ? [] : [`Working on this project now: ${others.map((other) => `task ${other.id}, "${other.title}"`).join('; ')}.`])].join('\n')}`,
  ].join('\n\n')
}
