import { runCommand } from './board.js'

const TTL_MS = 10000

export function createMainSession({ command = [], cwd, env, archived, run = runCommand, warn = () => {}, now = Date.now }) {
  const kept = new Map()
  const warned = new Map()

  async function ask(person) {
    try {
      const rows = JSON.parse(await run([...command, person], { cwd, env }))
      warned.delete(person)
      const gone = archived()
      return rows.map(row => row?.session).find(id => typeof id === 'string' && id !== '' && !gone.has(id)) ?? null
    } catch (error) {
      if (warned.get(person) !== error.message) {
        warned.set(person, error.message)
        warn(`the main session of ${person} is unknown: ${error.message}`)
      }
      return null
    }
  }

  function of(person) {
    if (command.length === 0 || !person) return Promise.resolve(null)
    const last = kept.get(person)
    if (last !== undefined && now() - last.at < TTL_MS) return last.answer
    const answer = ask(person)
    kept.set(person, { at: now(), answer })
    return answer
  }

  return { of }
}
