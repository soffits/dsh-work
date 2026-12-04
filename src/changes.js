import { stat } from 'node:fs/promises'
import { createNotices } from '@soffits/dsh-plugin-sdk/host'

export function createChanges({ boardSignature, marksPath, intervalMs = 2000, mergeMs = 150 }) {
  const notices = createNotices({ settleMs: mergeMs })
  const watched = new Map()
  let board
  let timer
  let running = false
  let stopped = false

  const marksSignature = person => stat(marksPath(person)).then(info => `${info.ino}:${info.size}:${info.mtimeMs}`, () => '-')

  async function tick() {
    try {
      const now = await boardSignature().catch(() => board)
      if (board !== undefined && now !== board) notices.notify('board')
      board = now
      for (const [person, entry] of watched) {
        const marks = await marksSignature(person)
        if (entry.marks !== undefined && marks !== entry.marks) notices.notify('marks', person)
        entry.marks = marks
      }
    } finally {
      if (!stopped && watched.size > 0) {
        timer = setTimeout(tick, intervalMs)
      } else {
        running = false
        board = undefined
      }
    }
  }

  function listen(person, send) {
    const entry = watched.get(person) ?? { count: 0, marks: undefined }
    entry.count += 1
    watched.set(person, entry)
    const unlisten = notices.listen(batch => { for (const what of batch) send(what) }, scope => scope === person)
    if (!running && !stopped) {
      running = true
      timer = setTimeout(tick, 0)
    }
    return () => {
      unlisten()
      entry.count -= 1
      if (entry.count === 0 && watched.get(person) === entry) watched.delete(person)
    }
  }

  function announce(what) {
    if (watched.size > 0) notices.notify(what)
  }

  function stop() {
    stopped = true
    clearTimeout(timer)
    watched.clear()
    notices.close()
  }

  return { listen, stop, announce }
}
