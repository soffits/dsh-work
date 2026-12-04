import { sameSession } from './rooms.js'

export function liveRows({ sessions, open, who }) {
  const rows = sessions.map(session => {
    const issues = open
      .filter(entry => entry.assignee && sameSession(entry.assignee, session.id))
      .map(entry => ({ number: Number(entry.number), title: String(entry.title ?? '') }))
      .sort((a, b) => a.number - b.number)
    const label = who(session.id).label
    const child = Boolean(session.parent)
    return { id: session.id, label, title: session.title || label, child, issues, orphan: child && issues.length === 0 }
  })
  return rows.sort((a, b) => Number(a.orphan) - Number(b.orphan) || a.title.localeCompare(b.title))
}
