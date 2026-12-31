import { readFileSync } from 'node:fs'
import { LIMITS } from './ledger.js'
import { clip } from './words.js'

export const WORKER_PAGE = readFileSync(new URL('./worker.md', import.meta.url), 'utf8').trim()

function quote(text) {
  return text.split('\n').map((line) => `> ${line}`).join('\n')
}

function sourceBlock(source) {
  const whole = Array.from(source.text).length <= LIMITS.clip.source
  const head = `${source.person}, ${new Date(source.at).toISOString()} (source ${source.id})`
  const tail = whole ? '' : `\n(cut here; \`work_board\` with \`source: ${source.id}\` gives the whole message)`
  return `${head}:\n${quote(clip(source.text, LIMITS.clip.source))}${tail}`
}

export function buildBrief({ task, sources, posts, repos = [], project }) {
  const check = task.check_command === ''
    ? 'No command checks this piece; say in your report how you checked it.'
    : `Checked with: \`${task.check_command}\`, run by the program in your folder after your report.`
  const apart = repos.filter((repo) => repo !== '')
  const where = apart.length === 0 ? [] : [`Your folder holds your own working copy of: ${apart.join(', ')}. The rest of the project is in ${project}; read there, write only in your folder.`]
  return [
    WORKER_PAGE,
    `# Task ${task.id}: ${task.title}`,
    `## Their words\n\n${sources.map(sourceBlock).join('\n\n')}`,
    ['## Your piece', '', `What: ${task.task === '' ? 'the whole request' : task.task}`, `Write area: ${task.areas.map((area) => (area === '' ? 'the whole project' : area)).join(', ')}`, ...where, `Done when: ${task.done_when}`, check, `Report: ${task.report_what}`].join('\n'),
    `## The board\n\n${posts === 0 ? 'Nothing is on the project\'s board yet.' : `The project's board holds ${posts} ${posts === 1 ? 'post' : 'posts'}; read them with \`work_board\`.`}`,
  ].join('\n\n')
}
